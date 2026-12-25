package com.bipnota.atlas;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * BipNota ATLAS Fase 1 — contrato PWA -> nativo (SC). NÃO PROVADO no Samsung.
 *
 *  - webPrincipal: PWA local em assets. Pedido bipnota-atlas://sefaz?
 *    chave=<44 SC>&registro=<id> interceptado SÓ aqui. SEM
 *    addJavascriptInterface em nenhuma WebView (origem externa SEFAZ
 *    nunca enxerga ponte nativa).
 *  - webSefaz: WebView dedicada e VISÍVEL, só HTTPS *.sc.gov.br
 *    (ContratoAtlas.urlSefazPermitida), URL oficial derivada da chave44
 *    validada. Usuário resolve Turnstile/captcha MANUALMENTE.
 *  - Retorno ASSISTIDO: usuario valida, tira print da lista/total,
 *    toca "Já validei — voltar e enviar print" e anexa o print na
 *    PWA (OCR + soma) ou completa manualmente. Leitura automatica
 *    da pagina externa NAO e prometida (nao provada no aparelho).
 *    Erro/cancelamento/SSL: BipNotaAtlasReceberErro — registro segue
 *    PENDENTE, nada é inventado/totalizado.
 *  - SSL: onReceivedSslError SEMPRE cancela. UA padrão (nunca falsificar).
 *    Cookies normais do WebView, nunca extraídos. Sem bypass de CAPTCHA.
 *  - Câmera: inputFoto (capture=environment) via onShowFileChooser só na
 *    principal; a pendência já foi salva pela PWA antes de abrir a câmera.
 */
public class MainActivity extends Activity {
    private static final int REQ_ARQUIVO = 4101;
    private WebView webPrincipal;
    private WebView webSefaz;
    private LinearLayout barraSefaz;
    private TextView status;
    private String chavePendente = "";
    private String registroPendente = "";
    private ValueCallback<Uri[]> retornoArquivo;

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);

        status = new TextView(this);
        status.setText("BipNota v50.9-SC (versionCode 59) — APK de teste compilado/assinado; instalação/câmera NÃO PROVADAS no Samsung");
        status.setPadding(24, 16, 24, 16);
        root.addView(status);

        barraSefaz = new LinearLayout(this);
        barraSefaz.setOrientation(LinearLayout.HORIZONTAL);
        barraSefaz.setBackgroundColor(Color.rgb(255, 243, 205));
        Button btnLer = new Button(this);
        btnLer.setText("Já validei — voltar e enviar print");
        btnLer.setOnClickListener(v -> voltarParaEnviarPrint());
        Button btnVoltar = new Button(this);
        btnVoltar.setText("Voltar (manter pendente)");
        btnVoltar.setOnClickListener(v -> fecharSefaz("cancelado_usuario"));
        barraSefaz.addView(btnLer);
        barraSefaz.addView(btnVoltar);
        barraSefaz.setVisibility(View.GONE);
        root.addView(barraSefaz);

        webPrincipal = criarWebView(true);
        webSefaz = criarWebView(false);
        webSefaz.setVisibility(View.GONE);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f);
        root.addView(webPrincipal, lp);
        root.addView(webSefaz, lp);
        setContentView(root);

        if (checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED
            || checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{Manifest.permission.CAMERA,Manifest.permission.RECORD_AUDIO},4102);
        webPrincipal.loadUrl("file:///android_asset/bipnota/index.html");
    }

    private WebView criarWebView(boolean principal) {
        WebView w = new WebView(this);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(principal);       // SEFAZ: sem acesso a arquivos locais
        // v50.8 [HISTORICO]: principal PRECISA ler content:// devolvido pelo
        // onShowFileChooser/parseResult (galeria/print); SEFAZ nao.
        s.setAllowContentAccess(principal);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // NÃO setUserAgentString: UA padrão do WebView (a PWA detecta "; wv)").
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(w, !principal); // Turnstile pode exigir na SEFAZ

        w.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest request) {
                java.util.List<String> conceder = new java.util.ArrayList<>();
                for (String r : request.getResources()) {
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)
                        && checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED)
                        conceder.add(r);
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)
                        && checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED)
                        conceder.add(r);
                }
                if (principal && !conceder.isEmpty()) request.grant(conceder.toArray(new String[0]));
                else request.deny();
            }

            @Override public boolean onShowFileChooser(WebView view,
                    ValueCallback<Uri[]> callback, FileChooserParams params) {
                // Só a PWA local fotografa/escolhe print; SEFAZ nunca.
                if (!principal) return false;
                if (retornoArquivo != null) retornoArquivo.onReceiveValue(null);
                retornoArquivo = callback;
                try {
                    Intent intent = params.createIntent();
                    // capture=environment do inputFoto vira câmera no chooser.
                    startActivityForResult(intent, REQ_ARQUIVO);
                    return true;
                } catch (Exception e) {
                    retornoArquivo = null;
                    return false;
                }
            }
        });

        w.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri uri = req.getUrl();
                return principal ? interceptarPrincipal(uri) : interceptarSefaz(uri);
            }
            @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel(); // NUNCA proceed()
                Toast.makeText(MainActivity.this,
                        "Erro de certificado SSL — consulta cancelada por segurança.",
                        Toast.LENGTH_LONG).show();
                if (!principal) fecharSefaz("erro_ssl");
            }
        });
        return w;
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_ARQUIVO || retornoArquivo == null) return;
        // Cancelar a câmera devolve null: a PWA mantém a pendência salva.
        Uri[] resultado = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
        retornoArquivo.onReceiveValue(resultado);
        retornoArquivo = null;
    }

    /** Principal: só assets locais + esquema interno do contrato. */
    private boolean interceptarPrincipal(Uri uri) {
        if ("bipnota-atlas".equals(uri.getScheme()) && "sefaz".equals(uri.getHost())) {
            abrirSefaz(uri.getQueryParameter("chave"), uri.getQueryParameter("registro"));
            return true;
        }
        if ("file".equals(uri.getScheme())
                && uri.getPath() != null && uri.getPath().startsWith("/android_asset/")) {
            return false;
        }
        Toast.makeText(this, "Navegação externa bloqueada na tela principal.",
                Toast.LENGTH_SHORT).show();
        return true;
    }

    /** SEFAZ: só HTTPS + host oficial *.sc.gov.br. Todo o resto bloqueado. */
    private boolean interceptarSefaz(Uri uri) {
        if (ContratoAtlas.urlSefazPermitida(uri.toString())) return false;
        // Turnstile carrega sub-recursos (não navegação principal); se o
        // portal tentar NAVEGAR p/ fora de *.sc.gov.br, bloqueia.
        Toast.makeText(this, "Destino fora dos hosts oficiais *.sc.gov.br — bloqueado.",
                Toast.LENGTH_SHORT).show();
        return true;
    }

    private void abrirSefaz(String chave, String registro) {
        String erro = ContratoAtlas.validarPedido(chave, registro);
        String url = erro.isEmpty() ? SefazUrlBuilder.urlConsulta(chave) : null;
        if (url == null) {
            Toast.makeText(this,
                    "Chave inválida ou fora de SC (Fase 1). Registro segue pendente.",
                    Toast.LENGTH_LONG).show();
            // Avisa a PWA (se registro/chave têm formato) p/ manter pendente.
            if (ContratoAtlas.registroValido(registro) && ContratoAtlas.chaveScValida(chave))
                entregarErro(registro, chave, erro.isEmpty() ? "url_indisponivel" : erro);
            return;
        }
        chavePendente = chave;
        registroPendente = registro;
        status.setText("Consulta SEFAZ SC assistida — valide, tire print da lista/total e toque em 'Já validei — voltar e enviar print'.");
        webPrincipal.setVisibility(View.GONE);
        webSefaz.setVisibility(View.VISIBLE);
        barraSefaz.setVisibility(View.VISIBLE);
        webSefaz.loadUrl(url);
    }

    /** codigoErro null = concluído; senão avisa a PWA e mantém pendente. */
    private void fecharSefaz(String codigoErro) {
        String registro = registroPendente, chave = chavePendente;
        chavePendente = "";
        registroPendente = "";
        webSefaz.stopLoading();
        webSefaz.loadUrl("about:blank");
        webSefaz.setVisibility(View.GONE);
        barraSefaz.setVisibility(View.GONE);
        webPrincipal.setVisibility(View.VISIBLE);
        if (codigoErro != null) {
            status.setText("Consulta fechada. Registro continua PENDENTE.");
            if (!registro.isEmpty() && !chave.isEmpty())
                entregarErro(registro, chave, codigoErro);
        }
    }

    /** Retorno assistido comprovavel: volta a PWA p/ print/OCR/manual.
        Nao promete leitura automatica da pagina externa (nao provada
        em aparelho); registro/chave seguem pendentes na PWA. */
    private void voltarParaEnviarPrint() {
        String registro = registroPendente, chave = chavePendente;
        fecharSefaz(null);
        status.setText("De volta ao BipNota: toque em enviar print da lista de produtos (ou complete o total manualmente). Registro segue pendente ate conferir.");
        Toast.makeText(this,
                "Envie o print da lista/total no registro pendente. Se o OCR falhar, complete o total manualmente.",
                Toast.LENGTH_LONG).show();
    }

    /** HISTORICO/NAO USADO no fluxo assistido atual: extracao WebView
        nao provada em aparelho fisico; mantida sem promessa na UI. */
    private void lerItensAposValidacaoHumana() {
        if (chavePendente.isEmpty() || registroPendente.isEmpty()) return;
        final String chave = chavePendente;
        final String registro = registroPendente;
        // Só extrai se ainda estamos numa página oficial SC permitida.
        if (!ContratoAtlas.urlSefazPermitida(webSefaz.getUrl())) {
            Toast.makeText(this,
                    "Página atual não é a consulta oficial SC. Conclua a validação na página da Fazenda.",
                    Toast.LENGTH_LONG).show();
            return;
        }
        webSefaz.evaluateJavascript(DanfeParserJs.script(chave), valor -> {
            try {
                if (valor == null || "null".equals(valor)) throw new Exception("sem_retorno");
                String jsonTexto = new JSONArray("[" + valor + "]").getString(0);
                JSONObject r = new JSONObject(jsonTexto);
                validarEstrutura(r, chave);
                r.put("registro", registro); // vínculo registro+chave do contrato
                r.put("chave", chave);
                entregarResultado(r, registro, chave);
            } catch (Exception e) {
                // Falha = NÃO totaliza, NÃO inventa, SEFAZ continua aberta
                // p/ o usuário concluir a validação e ler de novo.
                Toast.makeText(this,
                        "Não consegui ler os itens desta página (" + e.getMessage()
                        + "). Registro segue pendente; conclua a validação e toque em ler de novo.",
                        Toast.LENGTH_LONG).show();
            }
        });
    }

    private void validarEstrutura(JSONObject r, String chave) throws Exception {
        if (!r.optBoolean("ok", false))
            throw new Exception("parser:" + r.optJSONArray("erros"));
        if (!chave.equals(r.optString("chave"))) throw new Exception("chave_divergente");
        double total = r.optDouble("total", 0);
        if (!r.has("total") || r.isNull("total") || total <= 0 || total > 10000000)
            throw new Exception("total_invalido");
        JSONArray itens = r.optJSONArray("itens");
        if (itens == null || itens.length() == 0 || itens.length() > 500)
            throw new Exception("sem_itens");
        for (int i = 0; i < itens.length(); i++) {
            JSONObject it = itens.getJSONObject(i);
            if (it.optString("descricao").trim().length() < 2)
                throw new Exception("item_sem_descricao");
            double v = it.optDouble("valorTotal", 0);
            if (v <= 0 || v > 10000000) throw new Exception("item_sem_valor");
        }
    }

    /** Callback seguro: só na PWA local, JSON como string citada. */
    private void entregarResultado(JSONObject resultado, String registro, String chave) {
        String js = "window.BipNotaAtlasReceberResultado && "
                + "window.BipNotaAtlasReceberResultado("
                + JSONObject.quote(resultado.toString()) + ");";
        webPrincipal.evaluateJavascript(js, valor -> {
            if ("true".equals(valor)) {
                fecharSefaz(null);
                status.setText("Itens lidos e totalizados no registro do cupom.");
            } else {
                // PWA recusou (registro/chave não conferem): não totaliza.
                fecharSefaz("retorno_recusado_pela_pwa");
                Toast.makeText(this,
                        "O retorno não conferiu com o registro pendente. Nada foi totalizado.",
                        Toast.LENGTH_LONG).show();
            }
        });
    }

    private void entregarErro(String registro, String chave, String codigo) {
        try {
            JSONObject e = new JSONObject();
            e.put("registro", registro);
            e.put("chave", chave);
            e.put("codigo", codigo);
            String js = "window.BipNotaAtlasReceberErro && "
                    + "window.BipNotaAtlasReceberErro("
                    + JSONObject.quote(e.toString()) + ");";
            webPrincipal.evaluateJavascript(js, null);
        } catch (Exception ignorado) { }
    }

    @Override public void onBackPressed() {
        if (webSefaz.getVisibility() == View.VISIBLE) {
            if (webSefaz.canGoBack()) webSefaz.goBack();
            else fecharSefaz("cancelado_usuario");
        } else if (webPrincipal.canGoBack()) {
            webPrincipal.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override protected void onDestroy() {
        if (retornoArquivo != null) retornoArquivo.onReceiveValue(null);
        webPrincipal.destroy();
        webSefaz.destroy();
        super.onDestroy();
    }
}
