<?php
// v35 AUTOMATICA (Kleber 2026-12-22 22:29): o usuario so fotografa o
// QR Code da Secretaria da Fazenda. Quem valida, extrai itens/total,
// registra e totaliza e o BipNota — sem colar texto, sem enviar print.
//
// Este servidor faz a consulta oficial com sessao/cookies de verdade:
//   1) GET na URL exata do QR (dominio oficial .gov.br), guardando
//      cookies da sessao e seguindo redirecionamentos um a um (cada
//      destino revalidado: so https em .gov.br de SEFAZ/fazenda/NFC-e);
//   2) se a SEFAZ devolver formulario intermediario SEM captcha
//      (campos ocultos + botao consultar/validar), envia o formulario
//      com os mesmos cookies, como o navegador faria;
//   3) se a pagina final for a DANFE NFC-e, extrai loja, CNPJ,
//      endereco, data, forma de pagamento, itens (nome, quantidade,
//      unidade, valor unitario, valor do item) e total, e devolve
//      tudo em JSON para o app registrar/totalizar sozinho.
//
// LIMITE HONESTO: captcha/Cloudflare Turnstile/reCAPTCHA NAO e
// burlado, resolvido por servico terceiro nem contornado. Quando a
// SEFAZ exige validacao humana (caso SC sat.sef.sc.gov.br nos prints
// de 22:20-22:21), a resposta e um diagnostico nomeado
// (codigo=captcha-cloudflare) e o app cai automaticamente para a
// leitura OCR da foto que o usuario ja tirou. Nada e gravado aqui:
// cookie jar temporario apagado ao fim de cada consulta.
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
// v50 seguranca: somente POST JSON pequeno; sem sessao/cookie proprio.
if(getenv('BIPNOTA_PHP_TEST')==='1') return; // testes unitarios: so funcoes
if(($_SERVER['REQUEST_METHOD']??'GET')!=='POST') responder(['ok'=>false,'codigo'=>'metodo-nao-permitido','erro'=>'use POST'],405);
if((int)($_SERVER['CONTENT_LENGTH']??0)>2097152) responder(['ok'=>false,'codigo'=>'corpo-muito-grande','erro'=>'corpo acima de 2 MB'],413);

function responder($dados, $http = 200) {
  http_response_code($http);
  echo json_encode($dados, JSON_UNESCAPED_UNICODE);
  exit;
}
function urlOficial($url) {
  $host = parse_url($url, PHP_URL_HOST);
  $scheme = parse_url($url, PHP_URL_SCHEME);
  $porta = parse_url($url, PHP_URL_PORT);
  if (!$host || $scheme !== 'https') return false;
  if ($porta !== null && $porta !== 443) return false;
  if (!preg_match('/(^|\.)sc\.gov\.br$/i', $host)) return false; // v50.1 allowlist SC
  if (!preg_match('/sefaz|fazenda|nfce|nfe|sef\.|sat\./i', $host . $url)) return false;
  return true;
}
function valorBR($s) {
  $s = trim(str_replace(['R$', ' '], '', (string)$s));
  if ($s === '') return 0.0;
  if (strpos($s, ',') !== false) $s = str_replace(',', '.', str_replace('.', '', $s));
  $v = (float)$s;
  return ($v > 0 && $v <= 1000000) ? round($v, 2) : 0.0;
}
function textoDaPagina($html) {
  $h = preg_replace('/<script.*?<\/script>/is', ' ', $html);
  $h = preg_replace('/<style.*?<\/style>/is', ' ', $h);
  $h = preg_replace('/<\/(tr|div|li|p|h[1-6]|td|th)>/i', "\n", $h);
  $h = preg_replace('/<br\s*\/?>/i', "\n", $h);
  $txt = html_entity_decode(strip_tags($h), ENT_QUOTES, 'UTF-8');
  $txt = str_replace("\xc2\xa0", ' ', $txt);
  $linhas = [];
  foreach (preg_split('/\r\n|\r|\n/', $txt) as $l) {
    $l = trim(preg_replace('/[ \t]+/', ' ', $l));
    if ($l !== '') $linhas[] = $l;
  }
  return $linhas;
}

// Parser DANFE NFC-e completo (formato SC do print 22:21 e variantes).
function parseDanfe($html) {
  $linhas = textoDaPagina($html);
  $bruto = implode("\n", $linhas);
  $cnpj = '';
  if (preg_match('/CNPJ:?\s*([\d.\/-]{14,18})/i', $bruto, $m)) $cnpj = $m[1];
  $loja = ''; $endereco = '';
  foreach ($linhas as $i => $l) {
    if (preg_match('/CNPJ/i', $l)) {
      if ($i > 0) $loja = mb_substr($linhas[$i - 1], 0, 70);
      $resto = trim(preg_replace('/.*CNPJ:?\s*[\d.\/-]{14,18}/i', '', $l));
      if (mb_strlen($resto) > 8) $endereco = mb_substr($resto, 0, 90);
      elseif (isset($linhas[$i + 1]) && !preg_match('/filtrar|qtde|total/i', $linhas[$i + 1]))
        $endereco = mb_substr($linhas[$i + 1], 0, 90);
      break;
    }
  }
  if ($loja === '' || preg_match('/documento auxiliar|nota fiscal|danfe|sefaz/i', $loja)) {
    foreach ($linhas as $l) {
      if (mb_strlen($l) > 2 && !preg_match('/^\d/', $l)
          && !preg_match('/cnpj|cpf|documento auxiliar|nota fiscal|danfe|sefaz|chave de acesso|consumidor|filtrar/i', $l)) {
        $loja = mb_substr($l, 0, 70); break;
      }
    }
  }
  $itens = [];
  $n = count($linhas);
  for ($i = 0; $i < $n; $i++) {
    if (!preg_match('/^(.*?)\s*\(C[oó]digo:\s*[\w.-]+\s*\)\s*(?:Total\s*(?:Vl\.?)?\s*[:.]?\s*([\d.]+,\d{2}))?\s*$/iu', $linhas[$i], $m)) continue;
    $nome = trim($m[1]);
    if ($nome === '' || preg_match('/^total/i', $nome)) continue;
    $valor = isset($m[2]) ? valorBR($m[2]) : 0.0;
    $qtd = 0.0; $unidade = ''; $vUnit = 0.0;
    for ($j = $i; $j < min($i + 5, $n); $j++) {
      $lj = $linhas[$j];
      if (preg_match('/Qtde\.?:?\s*([\d.]+,\d+|\d+)/i', $lj, $q)) $qtd = valorBR($q[1]);
      if (preg_match('/Qtde\.?:?\s*[\d.]+(?:,\d+)?\s*(UN|KG|G|L|ML|CX|PC|PCT|DZ|MT|M)\b/i', $lj, $u))
        $unidade = strtoupper($u[1]);
      if (preg_match('/Unidade\s*Vl\.?:?\s*([\d.]+,\d{2})/i', $lj, $vu)) $vUnit = valorBR($vu[1]);
      if (!($valor > 0) && preg_match('/Total\s*(?:Vl\.?)?\s*[:.]?\s*([\d.]+,\d{2})/i', $lj, $t)) $valor = valorBR($t[1]);
      if (!($valor > 0) && $j > $i && preg_match('/^([\d.]+,\d{2})$/', $lj, $so)) $valor = valorBR($so[1]);
    }
    if ($valor > 0) $itens[] = ['nome' => mb_substr($nome, 0, 80),
      'quantidade' => $qtd, 'unidade' => $unidade,
      'valorUnitario' => $vUnit, 'valor' => $valor];
  }
  if (!$itens) {
    foreach ($linhas as $l) {
      if (preg_match('/^(.{3,80}?)\s+Total\s*(?:Vl\.?)?\s*[:.]?\s*([\d.]+,\d{2})\s*$/iu', $l, $m)
          && !preg_match('/valor total|total a pagar/i', $m[1]))
        $itens[] = ['nome' => trim($m[1]), 'quantidade' => 0, 'unidade' => '',
          'valorUnitario' => 0, 'valor' => valorBR($m[2])];
    }
  }
  $total = 0.0;
  if (preg_match('/"(?:vNF|vTot|valorTotal)"\s*:\s*"?([\d]+[.,]\d{2})"?/i', $html, $m)) $total = valorBR($m[1]);
  if (!($total > 0)) {
    foreach (['/valor\s*total\s*(?:da\s*nota|do\s*cupom)?\s*[:.]?\s*(?:R\$\s*)?([\d.]+,\d{2})/i',
              '/total\s*a\s*pagar\s*[:.]?\s*(?:R\$\s*)?([\d.]+,\d{2})/i',
              '/valor\s*a\s*pagar\s*[:.]?\s*(?:R\$\s*)?([\d.]+,\d{2})/i',
              '/vl\.?\s*total\s*[:.]?\s*(?:R\$\s*)?([\d.]+,\d{2})/i'] as $re) {
      if (preg_match($re, $bruto, $m)) { $total = valorBR($m[1]); if ($total > 0) break; }
    }
  }
  $somaItens = round(array_sum(array_column($itens, 'valor')), 2);
  if (!($total > 0) && $somaItens > 0) $total = $somaItens;
  $data = '';
  if (preg_match('/(?:emiss[aã]o|data)[^0-9]{0,30}(\d{2})\/(\d{2})\/(\d{4})/iu', $bruto, $m)
      || preg_match('/(\d{2})\/(\d{2})\/(\d{4})/', $bruto, $m))
    $data = "$m[3]-$m[2]-$m[1]";
  $pagamento = 'Outro';
  if (preg_match('/\bpix\b/i', $bruto)) $pagamento = 'Pix';
  elseif (preg_match('/cr[eé]dito/iu', $bruto)) $pagamento = 'Cartão de crédito';
  elseif (preg_match('/d[eé]bito/iu', $bruto)) $pagamento = 'Cartão de débito';
  elseif (preg_match('/dinheiro|esp[eé]cie/iu', $bruto)) $pagamento = 'Dinheiro';
  $chave = '';
  if (preg_match('/(?:\d{4}[\s.]+){10}\d{4}/', $bruto, $m)) $chave = preg_replace('/\D/', '', $m[0]);
  elseif (preg_match('/\b\d{44}\b/', $bruto, $m)) $chave = $m[0];
  return ['loja' => $loja, 'cnpj' => $cnpj, 'endereco' => $endereco,
    'data' => $data, 'pagamento' => $pagamento, 'itens' => $itens,
    'somaItens' => $somaItens, 'total' => $total, 'chave' => $chave];
}

function temCaptcha($html) {
  return (bool)preg_match('/cf-turnstile|challenges\.cloudflare\.com|turnstile|'
    . 'valida[cç][aã]o de seguran[cç]a|efetue a valida[cç][aã]o|'
    . 'n[aã]o foi poss[ií]vel validar o captcha|recaptcha|hcaptcha|'
    . 'caracteres da imagem|n[aã]o sou um rob[oô]|g-recaptcha/iu', $html);
}

function formularioSeguinte($html, $urlAtual) {
  if (temCaptcha($html)) return null;
  if (!preg_match_all('/<form\b([^>]*)>(.*?)<\/form>/is', $html, $forms, PREG_SET_ORDER)) return null;
  foreach ($forms as $f) {
    $attrs = $f[1]; $corpo = $f[2];
    if (preg_match('/captcha|turnstile|recaptcha/i', $corpo)) continue;
    $action = $urlAtual;
    if (preg_match('/action\s*=\s*["\']([^"\']*)["\']/i', $attrs, $a) && trim($a[1]) !== '') {
      $action = html_entity_decode(trim($a[1]), ENT_QUOTES, 'UTF-8');
      if (strpos($action, 'http') !== 0) {
        $p = parse_url($urlAtual);
        $base = $p['scheme'] . '://' . $p['host'] . (isset($p['port']) ? ':' . $p['port'] : '');
        $action = ($action[0] === '/') ? $base . $action
          : $base . preg_replace('#/[^/]*$#', '/', $p['path'] ?? '/') . $action;
      }
    }
    if (!urlOficial($action)) continue;
    $method = preg_match('/method\s*=\s*["\']post["\']/i', $attrs) ? 'POST' : 'GET';
    $campos = [];
    if (preg_match_all('/<input\b([^>]*)>/i', $corpo, $inputs)) {
      foreach ($inputs[1] as $ia) {
        if (!preg_match('/name\s*=\s*["\']([^"\']+)["\']/i', $ia, $nm)) continue;
        $tipo = preg_match('/type\s*=\s*["\']([^"\']+)["\']/i', $ia, $tp) ? strtolower($tp[1]) : 'text';
        if (in_array($tipo, ['checkbox', 'radio', 'file', 'image', 'reset'])) continue;
        $val = preg_match('/value\s*=\s*["\']([^"\']*)["\']/i', $ia, $vv)
          ? html_entity_decode($vv[1], ENT_QUOTES, 'UTF-8') : '';
        $campos[$nm[1]] = $val;
      }
    }
    if (preg_match('/consultar|validar|continuar|pesquisar|buscar/i', $corpo) || count($campos) > 0)
      return [$action, $method, $campos];
  }
  return null;
}


// v50-SC: chave SC UF42 mod65/55 DV mod11; XML autorizado; integridade.
function chaveScValida($c){ if(!preg_match('/^\d{44}$/',(string)$c)) return false;
 if(substr($c,0,2)!=='42') return false; $mod=substr($c,20,2);
 if($mod!=='65'&&$mod!=='55') return false; $soma=0;$peso=2;
 for($i=42;$i>=0;$i--){$soma+=intval($c[$i])*$peso;$peso=$peso===9?2:$peso+1;}
 $dv=11-($soma%11); if($dv>=10)$dv=0; return $dv===intval($c[43]); }
function parseXmlNfce($xml,$chaveEsperada){
 if(!function_exists('simplexml_load_string')) return null;
 if(preg_match('/<!DOCTYPE|<!ENTITY/i',$xml)) return null; // v50: DTD/entidade recusados (XXE)
 $sx=@simplexml_load_string($xml,'SimpleXMLElement',LIBXML_NONET|LIBXML_NOERROR|LIBXML_NOWARNING); if($sx===false) return null;
 $sx->registerXPathNamespace('n','http://www.portalfiscal.inf.br/nfe');
 $inf=$sx->xpath('//n:infNFe')[0]??null; if(!$inf) return null;
 $chave=preg_replace('/\D/','',(string)$inf['Id']);
 if(!chaveScValida($chave)||($chaveEsperada&&$chave!==$chaveEsperada)) return ['erro'=>'chave-divergente'];
 $g=function($q)use($sx){$r=$sx->xpath($q);return $r?trim((string)$r[0]):'';};
 $itens=[]; foreach($sx->xpath('//n:det')?:[] as $d){$d->registerXPathNamespace('n','http://www.portalfiscal.inf.br/nfe');
  $q=function($x)use($d){$r=$d->xpath($x);return $r?trim((string)$r[0]):'';};
  $itens[]=['nome'=>$q('.//n:xProd'),'quantidade'=>(float)$q('.//n:qCom'),'unidade'=>$q('.//n:uCom'),
   'valorUnitario'=>(float)$q('.//n:vUnCom'),'valor'=>round((float)$q('.//n:vProd'),2)];}
 $total=round((float)$g('//n:ICMSTot/n:vNF'),2); $desconto=round((float)$g('//n:ICMSTot/n:vDesc'),2); $acrescimo=round((float)$g('//n:ICMSTot/n:vOutro'),2);
 $soma=round(array_sum(array_column($itens,'valor')),2);
 return ['loja'=>$g('//n:emit/n:xNome'),'cnpj'=>$g('//n:emit/n:CNPJ'),'endereco'=>'',
  'data'=>substr($g('//n:ide/n:dhEmi'),0,10),'pagamento'=>'Outro','itens'=>$itens,
  'somaItens'=>$soma,'desconto'=>$desconto,'acrescimo'=>$acrescimo,'total'=>$total,'chave'=>$chave]; }

if(!function_exists('simplexml_load_string')) responder(['ok'=>false,'codigo'=>'php-sem-simplexml','erro'=>'PHP sem extensao SimpleXML'],500);
if(!function_exists('curl_init')) responder(['ok'=>false,'codigo'=>'php-sem-curl','erro'=>'PHP sem extensao cURL'],500);
$in = json_decode(file_get_contents('php://input'), true);
$url = isset($in['url']) ? trim($in['url']) : '';
$chave = isset($in['chave']) ? preg_replace('/\D/','',$in['chave']) : '';
if($chave==='' && preg_match('/\d{44}/',$url,$mm)) $chave=$mm[0];
if($chave!=='' && !chaveScValida($chave)) responder(['ok'=>false,'codigo'=>'chave-nao-sc','erro'=>'chave nao e NFC-e valida de SC (UF 42)'],400);
// Distribuicao/download XML SEF-SC (BT 2026-003): exige certificado digital
// de contabilista vinculado ao CNPJ/CPF emitente/destinatario. Sem esse
// vinculo nao ha acesso autorizado ao XML; nunca simular sucesso.
if(($in['modo']??'')==='distribuicao-xml' && empty($in['xmlAutorizado']))
  responder(['ok'=>false,'codigo'=>'requer-certificado-contabilista-vinculado',
   'erro'=>'Download XML SEF-SC exige certificado digital de contabilista vinculado ao CNPJ/CPF (BT 2026-003); requisito indisponivel']);
if(!empty($in['xmlAutorizado'])){ $d=parseXmlNfce($in['xmlAutorizado'],$chave);
  if(!$d) responder(['ok'=>false,'codigo'=>'xml-invalido','erro'=>'XML nao reconhecido'],400);
  if(isset($d['erro'])) responder(['ok'=>false,'codigo'=>$d['erro'],'erro'=>'chave do XML diverge'],400);
  if(!($d['total']>0)||!$d['itens']||abs(($d['somaItens']-($d['desconto']??0)+($d['acrescimo']??0))-$d['total'])>max(0.02,count($d['itens'])*0.01))
    responder(['ok'=>false,'codigo'=>'integridade-falhou','erro'=>'soma/total nao conferem; nao totalizado','dados'=>$d]);
  responder(['ok'=>true,'origem'=>'xml-autorizado-sef-sc']+$d); }
if (!urlOficial($url))
  responder(['ok' => false, 'codigo' => 'url-nao-oficial',
    'erro' => 'URL do QR Code não é de um domínio oficial da Secretaria da Fazenda'], 400);

$jar = tempnam(sys_get_temp_dir(), 'bipnota-sefaz');
$etapas = [];
$prazo = time() + 20;
$atual = $url; $metodo = 'GET'; $campos = null;
$html = ''; $code = 0; $erroRede = '';

for ($passo = 0; $passo < 6; $passo++) {
  if (time() > $prazo) { $erroRede = 'tempo esgotado na consulta oficial'; break; }
  $ch = curl_init($atual);
  $opts = [CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true, CURLOPT_MAXFILESIZE => 2097152,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_TIMEOUT => max(3, min(9, $prazo - time())),
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_COOKIEJAR => $jar, CURLOPT_COOKIEFILE => $jar,
    CURLOPT_ENCODING => '',
    CURLOPT_HTTPHEADER => ['Accept: text/html,application/xhtml+xml',
      'Accept-Language: pt-BR,pt;q=0.9,es;q=0.5',
      'Upgrade-Insecure-Requests: 1'],
    CURLOPT_USERAGENT => 'BipNota/v50.2-SC (+consulta oficial NFC-e)'];
  if ($metodo === 'POST') {
    $opts[CURLOPT_POST] = true;
    $opts[CURLOPT_POSTFIELDS] = http_build_query($campos ?: []);
    $opts[CURLOPT_HTTPHEADER][] = 'Content-Type: application/x-www-form-urlencoded';
    $opts[CURLOPT_HTTPHEADER][] = 'Referer: ' . $atual;
  }
  curl_setopt_array($ch, $opts);
  $resp = curl_exec($ch);
  $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
  $tamCab = (int)curl_getinfo($ch, CURLINFO_HEADER_SIZE);
  $erroRede = curl_error($ch);
  curl_close($ch);
  if ($resp === false) break;
  $cab = substr($resp, 0, $tamCab);
  $html = substr($resp, $tamCab);
  $etapas[] = $metodo . ' ' . parse_url($atual, PHP_URL_HOST) . ' -> HTTP ' . $code;

  if ($code >= 300 && $code < 400 && preg_match('/^Location:\s*(\S+)/mi', $cab, $loc)) {
    $destino = trim($loc[1]);
    if (strpos($destino, 'http') !== 0) {
      $p = parse_url($atual);
      $destino = $p['scheme'] . '://' . $p['host']
        . ($destino[0] === '/' ? $destino : '/' . $destino);
    }
    if (!urlOficial($destino)) { $erroRede = 'redirecionamento para fora do domínio oficial'; break; }
    $atual = $destino; $metodo = 'GET'; $campos = null;
    continue;
  }
  $dados = parseDanfe($html);
  if ($dados['total'] > 0 && $dados['itens'] && (!$dados['chave'] || chaveScValida($dados['chave']))
    && (!$chave || !$dados['chave'] || $dados['chave']===$chave)
    && abs($dados['somaItens']-$dados['total']) <= max(0.02, count($dados['itens'])*0.01)) { // v49 integridade
    @unlink($jar);
    responder(['ok' => true, 'origem' => 'sefaz-automatica',
      'total' => $dados['total'], 'loja' => $dados['loja'],
      'cnpj' => $dados['cnpj'], 'endereco' => $dados['endereco'],
      'data' => $dados['data'], 'pagamento' => $dados['pagamento'],
      'itens' => $dados['itens'], 'somaItens' => $dados['somaItens'],
      'chave' => $dados['chave'], 'etapas' => $etapas]);
  }
  if (temCaptcha($html)) break;
  $form = formularioSeguinte($html, $atual);
  if (!$form) break;
  [$atual, $metodo, $campos] = $form;
  $etapas[] = 'formulário intermediário da SEFAZ enviado com a mesma sessão';
}
@unlink($jar);

if ($html !== '' && temCaptcha($html))
  responder(['ok' => false, 'codigo' => 'captcha-cloudflare',
    'erro' => 'a Secretaria da Fazenda exige validação de segurança humana (Cloudflare) nesta consulta; o BipNota não burla captcha',
    'etapas' => $etapas]);
if ($code === 403 || $code === 429 || $code === 503)
  responder(['ok' => false, 'codigo' => 'sefaz-bloqueou',
    'erro' => 'a Secretaria da Fazenda bloqueou a consulta automática agora (HTTP ' . $code . ')',
    'etapas' => $etapas]);
if ($erroRede !== '' && $html === '')
  responder(['ok' => false, 'codigo' => 'sefaz-indisponivel',
    'erro' => 'não consegui falar com a Secretaria da Fazenda agora',
    'etapas' => $etapas]);
responder(['ok' => false, 'codigo' => 'sefaz-sem-total',
  'erro' => 'a consulta oficial respondeu, mas sem itens/total reconhecíveis',
  'etapas' => $etapas]);
