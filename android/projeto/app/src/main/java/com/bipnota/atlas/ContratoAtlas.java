package com.bipnota.atlas;

import java.net.URI;

/**
 * Contrato PWA -> nativo, Fase 1 (SC). Funções puras, testáveis sem Android.
 *
 * Pedido (navegação interceptada SÓ na WebView principal local):
 *   bipnota-atlas://sefaz?chave=<44 dígitos SC>&registro=<id do pendente>
 * Retorno (evaluateJavascript SÓ na WebView principal local):
 *   window.BipNotaAtlasReceberResultado(jsonString)  // {ok,registro,chave,...}
 *   window.BipNotaAtlasReceberErro(jsonString)       // {registro,chave,codigo}
 * Sem addJavascriptInterface em nenhuma WebView: a origem externa SEFAZ
 * nunca enxerga ponte nativa. Captcha/Turnstile: validação MANUAL do
 * usuário na página oficial; nunca bypass, nunca extrair cookies.
 */
public final class ContratoAtlas {
    private ContratoAtlas() {}

    /** Id de registro gerado pela PWA (ex.: c173...). Sem espaços/HTML/URL extra. */
    public static boolean registroValido(String registro) {
        return registro != null && registro.matches("[A-Za-z0-9_-]{1,64}");
    }

    /** Fase 1: somente chave44 válida (DV+modelo 55/65) de SC (UF 42). */
    public static boolean chaveScValida(String chave) {
        return Chave44.valida(chave) && "SC".equals(Chave44.uf(chave));
    }

    /** "" se o pedido é válido; senão código de erro estável p/ a PWA. */
    public static String validarPedido(String chave, String registro) {
        if (!registroValido(registro)) return "registro_invalido";
        if (chave == null || !chave.matches("\\d{44}")) return "chave_invalida";
        if (!Chave44.valida(chave)) return "chave_invalida";
        if (!chaveScValida(chave)) return "uf_fora_da_fase1_sc";
        return "";
    }

    /**
     * Navegação na WebView SEFAZ: só HTTPS, só host oficial SC *.sc.gov.br
     * (subconjunto de *.gov.br), sem userinfo, porta padrão/443.
     * Qualquer outro destino (http, outro estado, domínio parecido) bloqueia.
     */
    public static boolean urlSefazPermitida(String url) {
        if (url == null) return false;
        try {
            // URL NFC-e usa "|" no parametro p= (URI estrito recusa): normaliza.
            URI u = new URI(url.replace("|", "%7C"));
            if (!"https".equalsIgnoreCase(u.getScheme())) return false;
            if (u.getUserInfo() != null) return false;
            int porta = u.getPort();
            if (porta != -1 && porta != 443) return false;
            return SefazUrlBuilder.hostPermitido(u.getHost());
        } catch (Exception e) {
            return false;
        }
    }
}
