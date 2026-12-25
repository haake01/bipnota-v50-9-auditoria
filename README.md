V50.9-SC (24/12/2026) — v50.9-SC | versionCode 59 | com.bipnota.atlas
APK: BipNota-v50.9-SC-debug.apk | ZIP: BIPNOTA_MVP_V50_9_SC_CORRIGIDO.zip | tag: v50.9-sc
Correcoes: cache fallback nunca apagado no activate (allowlist), URL/metadados
integrais no fallback, fonte OCR preservada historico/CSV, 27 UFs por tabela
assistida (SC 42 homologada; demais nao validadas em aparelho real).
Fluxo SEFAZ ASSISTIDO print/OCR/manual. Comercial NO-GO sem Samsung/camera/
NFC-e real/Cakto PJ/auth/rotacao. Base v50.8-SC/58 HISTORICO preservada.
--- abaixo: HISTORICO ---
V50.8-SC (24/12/2026) — v50.8-SC | versionCode 58 | com.bipnota.atlas [HISTORICO]
APK: BipNota-v50.8-SC-debug.apk | ZIP: BIPNOTA_MVP_V50_8_SC_CORRIGIDO.zip | tag: v50.8-sc [HISTORICO]
Fluxo SEFAZ ASSISTIDO por print/OCR ou manual (validar caixinhas, print lista/total,
voltar, enviar print, OCR confere soma, pendente ate confirmar; OCR falhou -> total
manual preservando chave/data). Compartilhamento anti-perda: id unico, estados
RECEBIDO/EM_PROCESSAMENTO/CONCLUIDO/ERRO_RECUPERAVEL, exclusao so apos confirmar,
fallback Cache API e erro recuperavel com retentativa/importacao manual.
Categorias: A unitario/sintetico | B OCR bytes PNG/JPEG | C navegador real |
D Android compilado/assinado | E Android instalado/camera BLOCKED_EXTERNAL |
F NFC-e real SC/SEF-SC oficial FLUXO ASSISTIDO (BLOCKED_EXTERNAL sem nota real).
QR vetorial PDF = subconjunto suportado, nao renderizador universal.
Dados so neste aparelho, sem sincronizacao; titular+4 mesmo aparelho, backup JSON.
Comercial NO-GO sem Samsung/camera/NFC-e real/Cakto PJ/auth/rotacao.
--- abaixo: HISTORICO (versoes anteriores, nao usar) ---
# BipNota v50.7-SC — auditoria [HISTORICO]
versionName: v50.7-SC | versionCode: 57 | applicationId: com.bipnota.atlas [HISTORICO]
Nao publicado em producao. MVP Controlado: GO (teste). Comercial Completo: NO-GO.
APK: BipNota-v50.7-SC-debug.apk (debug, nao comercial). [HISTORICO]
ZIP: BIPNOTA_MVP_V50_7_SC_CORRIGIDO.zip [HISTORICO]
Release/tag: v50.7-sc [HISTORICO]
Base HISTORICO: v50.6-SC/56 definitivo ZIP 0458da43...f397 preservado.

Testes: node testes-v507/run-t30-jornada.js
Build: bash build-manual.sh

V50.7-SC (24/12/2026) — v50.7-SC | versionCode 57 | com.bipnota.atlas [HISTORICO]
Regra de versionamento aplicada: proibido reutilizar v50.6-SC/56;
esta rodada incrementa sincronizado gradle/AndroidManifest, app.js
APP_VERSAO/NOVIDADES_VERSAO, service worker/cache, manifest,
nome do APK (BipNota-v50.7-SC-debug.apk), nome do ZIP [HISTORICO]
(BIPNOTA_MVP_V50_7_SC_CORRIGIDO.zip), tag de release [HISTORICO]
(v50.7-sc), LEIA_PRIMEIRO/README/manuais/matrizes/T30 e manifesto [HISTORICO]
SHA-256 recalculado. T30 FALHA se qualquer ponto divergir ou
apontar para APK/ZIP da versao anterior. v50.6-SC/56 e anteriores:
somente HISTORICO.
Release de auditoria publicado != APK instalado != produto comercial.
Consulta Secretaria da Fazenda: fluxo ASSISTIDO POR PRINT/MANUAL.
Sem endpoint oficial validado, consultarSefaz() nao chama rede, nao
simula sucesso e nao promete consulta automatica; compra PENDENTE
fora do saldo ate validacao humana + print/lista e soma conferida.
Origem separada: QR | DOCUMENTO | OCR | CONSUMIDOR | OFICIAL
(somente comprovado) | PENDENTE | teste sintetico (nunca oficial).
QR vetorial em PDF: subconjunto suportado (nao renderizador
universal) — streams plain/FlateDecode, operadores q/Q/cm/g/rg/k/
re/m/l/c/h/f/f*/B/B*/b/b*/n/S/s, preenchimento escuro poligonal
exato, primeiro MediaBox; nao suportado: outros filtros, object
streams, Form XObject Do recursivo, pattern/shading/clipping,
cs/sc/scn, ExtGState, stroke, glifo, MediaBox por pagina — motivo
especifico + entrada manual, sem inventar.
T30: testes-v507/run-t30-jornada.js (consistencia codigo-docs-APK-
assets-manifesto + ausencia promessa SEFAZ + ler ausente FAIL +
anti-anterior). Categorias sem misturar:
A) Unitario/sintetico (Node/DOM simulado; localStorage simulado nao
   prova persistencia Android real; sintetico nunca oficial);
B) PWA em navegador real: NAO_EXECUTADO aqui (0 PASS);
C) Android instalado: BLOCKED_EXTERNAL;
D) Camera fisica/PDF JPEG no aparelho: BLOCKED_EXTERNAL;
E) NFC-e real SC: BLOCKED_EXTERNAL;
F) Consulta fiscal oficial SEF-SC: BLOCKED_EXTERNAL.
Outros BLOCKED_EXTERNAL: PHP/auth servidor, Cakto PJ, rotacao do
codigo proprietario. Nucleo Operacional: GO (teste) |
MVP Controlado: GO | Comercial Completo: NO-GO.
