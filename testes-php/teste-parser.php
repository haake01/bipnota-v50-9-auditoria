<?php
putenv('BIPNOTA_PHP_TEST=1'); include __DIR__.'/../pwa/app/consulta-sefaz.php';
$falhas=0; function t($n,$ok){global $falhas; echo ($ok?'PASS':'FAIL')." $n\n"; if(!$ok)$falhas++;}
function chave($b){$s=0;$p=2;for($i=42;$i>=0;$i--){$s+=intval($b[$i])*$p;$p=$p===9?2:$p+1;}$d=11-($s%11);return $b.($d>=10?0:$d);}
$ch=chave('4226121234567800019565001000001234100001234');
$xml=function($chave,$total,$desc='0.00',$outro='0.00'){return "<nfeProc xmlns=\"http://www.portalfiscal.inf.br/nfe\"><NFe><infNFe Id=\"NFe$chave\"><ide><dhEmi>2026-12-24T10:00:00-03:00</dhEmi></ide><emit><CNPJ>12345678000195</CNPJ><xNome>LOJA TESTE</xNome></emit><det><prod><xProd>A</xProd><qCom>1</qCom><uCom>UN</uCom><vUnCom>24.90</vUnCom><vProd>24.90</vProd></prod></det><det><prod><xProd>B</xProd><qCom>1</qCom><uCom>UN</uCom><vUnCom>13.98</vUnCom><vProd>13.98</vProd></prod></det><total><ICMSTot><vDesc>$desc</vDesc><vOutro>$outro</vOutro><vNF>$total</vNF></ICMSTot></total></infNFe></NFe></nfeProc>";};
$d=parseXmlNfce($xml($ch,'38.88'),$ch); t('xml valido itens/total', $d&&count($d['itens'])===2&&$d['total']==38.88);
$d=parseXmlNfce($xml($ch,'36.88','2.00'),$ch); t('desconto', $d&&abs($d['somaItens']-$d['desconto']-$d['total'])<0.01);
$d=parseXmlNfce($xml($ch,'39.88','0.00','1.00'),$ch); t('acrescimo', $d&&abs($d['somaItens']+$d['acrescimo']-$d['total'])<0.01);
$outra=chave('4226129876543200011065001000009876100009876');
$d=parseXmlNfce($xml($outra,'38.88'),$ch); t('chave divergente', isset($d['erro']));
t('XXE/DTD recusado', parseXmlNfce('<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>'.$xml($ch,'38.88'),$ch)===null);
$d=parseXmlNfce($xml($ch,'50.00'),$ch); t('total divergente detectavel', $d&&abs($d['somaItens']-$d['total'])>0.02);
t('allowlist sc.gov.br', urlOficial('https://sat.sef.sc.gov.br/nfce/consulta')&&!urlOficial('https://sefaz.gov.br/x')&&!urlOficial('http://sat.sef.sc.gov.br/x'));
echo $falhas?"FALHAS $falhas\n":"TODOS PASS\n"; exit($falhas?1:0);
