package com.bipnota.atlas;

import java.util.HashMap;
import java.util.Map;

/** Validação defensiva da chave de acesso 44 dígitos (NF-e mod.55 / NFC-e mod.65). */
public final class Chave44 {
    private Chave44() {}

    public static String somenteDigitos(String s) {
        return s == null ? "" : s.replaceAll("\\D", "");
    }

    /** Extrai chave44 de texto/URL do QR (p=CHAVE|... ou chave solta). Retorna "" se não achar. */
    public static String extrair(String textoQr) {
        if (textoQr == null) return "";
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("(\\d{44})").matcher(textoQr);
        return m.find() ? m.group(1) : "";
    }

    public static boolean valida(String chave) {
        if (chave == null || !chave.matches("\\d{44}")) return false;
        String modelo = chave.substring(20, 22);
        if (!modelo.equals("55") && !modelo.equals("65")) return false;
        if (!UF_POR_CODIGO.containsKey(chave.substring(0, 2))) return false;
        // DV módulo 11 (pesos 2..9 da direita p/ esquerda sobre os 43 primeiros)
        int soma = 0, peso = 2;
        for (int i = 42; i >= 0; i--) {
            soma += (chave.charAt(i) - '0') * peso;
            peso = (peso == 9) ? 2 : peso + 1;
        }
        int dv = 11 - (soma % 11);
        if (dv >= 10) dv = 0;
        return dv == (chave.charAt(43) - '0');
    }

    public static String uf(String chave) {
        return valida(chave) ? UF_POR_CODIGO.get(chave.substring(0, 2)) : "";
    }

    private static final Map<String, String> UF_POR_CODIGO = new HashMap<>();
    static {
        String[][] ufs = {{"11","RO"},{"12","AC"},{"13","AM"},{"14","RR"},{"15","PA"},{"16","AP"},
        {"17","TO"},{"21","MA"},{"22","PI"},{"23","CE"},{"24","RN"},{"25","PB"},{"26","PE"},{"27","AL"},
        {"28","SE"},{"29","BA"},{"31","MG"},{"32","ES"},{"33","RJ"},{"35","SP"},{"41","PR"},{"42","SC"},
        {"43","RS"},{"50","MS"},{"51","MT"},{"52","GO"},{"53","DF"}};
        for (String[] u : ufs) UF_POR_CODIGO.put(u[0], u[1]);
    }
}
