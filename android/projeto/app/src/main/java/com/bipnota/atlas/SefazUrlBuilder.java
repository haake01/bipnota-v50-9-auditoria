package com.bipnota.atlas;

/**
 * URL oficial de consulta pública NFC-e de SC a partir da chave44 validada.
 * Fase 1 = SC somente: UF diferente BLOQUEIA (nunca adivinhar host).
 * Host oficial SC: sat.sef.sc.gov.br (mesmo host dos QR Codes NFC-e SC e
 * da urlConsultaDaChave da PWA). NÃO PROVADO em aparelho/SEFAZ real.
 */
public final class SefazUrlBuilder {
    private SefazUrlBuilder() {}

    private static final String TEMPLATE_SC =
            "https://sat.sef.sc.gov.br/nfce/consulta?p={chave}|2|1";

    /** Allowlist de navegação SEFAZ: só hosts oficiais SC *.sc.gov.br. */
    public static boolean hostPermitido(String host) {
        if (host == null) return false;
        String h = host.toLowerCase(java.util.Locale.ROOT);
        // Exige rótulo antes de .sc.gov.br (rejeita "sc.gov.br" puro e
        // domínios parecidos tipo sat.sef.sc.gov.br.evil.com).
        return h.endsWith(".sc.gov.br") && h.length() > ".sc.gov.br".length();
    }

    /** Retorna URL oficial SC ou null se chave inválida / UF fora da Fase 1. */
    public static String urlConsulta(String chave) {
        if (!ContratoAtlas.chaveScValida(chave)) return null;
        return TEMPLATE_SC.replace("{chave}", chave);
    }
}
