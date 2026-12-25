import com.bipnota.atlas.*;

public class TesteContratoAtlas {
  static int n = 0;
  static void ok(boolean c, String nome) {
    System.out.println((c ? "PASS " : "FAIL ") + nome);
    if (!c) System.exit(1);
    n++;
  }
  static String chaveComDv(String base43) {
    int soma = 0, peso = 2;
    for (int i = 42; i >= 0; i--) {
      soma += (base43.charAt(i) - '0') * peso;
      peso = (peso == 9) ? 2 : peso + 1;
    }
    int dv = 11 - (soma % 11);
    if (dv >= 10) dv = 0;
    return base43 + dv;
  }
  public static void main(String[] a) {
    String sc = chaveComDv("42" + "2612" + "12345678000195" + "65" + "001" + "000000123" + "1" + "12345678");
    String sp = chaveComDv("35" + "2612" + "12345678000195" + "65" + "001" + "000000123" + "1" + "12345678");
    String modeloErrado = chaveComDv("42" + "2612" + "12345678000195" + "99" + "001" + "000000123" + "1" + "12345678");

    ok(Chave44.valida(sc) && "SC".equals(Chave44.uf(sc)), "chave44 SC sintetica valida");
    ok(ContratoAtlas.chaveScValida(sc), "Fase1 aceita SC");
    ok(!ContratoAtlas.chaveScValida(sp), "Fase1 bloqueia SP");
    ok(!ContratoAtlas.chaveScValida(modeloErrado), "modelo 99 bloqueado");
    ok(!ContratoAtlas.chaveScValida(sc.substring(0, 43) + ((sc.charAt(43) - '0' + 1) % 10)), "DV errado bloqueado");
    ok("".equals(ContratoAtlas.validarPedido(sc, "c123_abc-1")), "pedido valido chave+registro");
    ok("registro_invalido".equals(ContratoAtlas.validarPedido(sc, "c1&chave=x")), "registro com injecao bloqueado");
    ok("registro_invalido".equals(ContratoAtlas.validarPedido(sc, "")), "registro vazio bloqueado");
    ok("uf_fora_da_fase1_sc".equals(ContratoAtlas.validarPedido(sp, "c1")), "pedido SP bloqueado Fase1");
    ok("chave_invalida".equals(ContratoAtlas.validarPedido("123", "c1")), "chave curta bloqueada");
    ok("chave_invalida".equals(ContratoAtlas.validarPedido(null, "c1")), "chave nula bloqueada");

    String url = SefazUrlBuilder.urlConsulta(sc);
    ok(("https://sat.sef.sc.gov.br/nfce/consulta?p=" + sc + "|2|1").equals(url),
        "URL oficial SC derivada da chave: " + url);
    ok(SefazUrlBuilder.urlConsulta(sp) == null, "sem URL p/ SP na Fase1");

    ok(SefazUrlBuilder.hostPermitido("sat.sef.sc.gov.br"), "host oficial SC permitido");
    ok(SefazUrlBuilder.hostPermitido("www.sef.sc.gov.br"), "subdominio sc.gov.br permitido");
    ok(!SefazUrlBuilder.hostPermitido("sat.sef.sc.gov.br.evil.com"), "dominio parecido bloqueado");
    ok(!SefazUrlBuilder.hostPermitido("www.nfce.fazenda.sp.gov.br"), "host SP bloqueado Fase1");
    ok(!SefazUrlBuilder.hostPermitido("sc.gov.br"), "sc.gov.br puro bloqueado");
    ok(!SefazUrlBuilder.hostPermitido(null), "host nulo bloqueado");

    ok(ContratoAtlas.urlSefazPermitida(url), "navegacao https oficial permitida");
    ok(!ContratoAtlas.urlSefazPermitida("http://sat.sef.sc.gov.br/nfce/consulta"), "http bloqueado");
    ok(!ContratoAtlas.urlSefazPermitida("https://evil.com/"), "externo bloqueado");
    ok(!ContratoAtlas.urlSefazPermitida("https://sat.sef.sc.gov.br@evil.com/"), "userinfo enganoso bloqueado");
    ok(!ContratoAtlas.urlSefazPermitida("https://sat.sef.sc.gov.br:8443/"), "porta nao padrao bloqueada");
    ok(!ContratoAtlas.urlSefazPermitida("javascript:alert(1)"), "javascript: bloqueado");
    ok(!ContratoAtlas.urlSefazPermitida(null), "url nula bloqueada");

    System.out.println("TOTAL PASS " + n);
  }
}
