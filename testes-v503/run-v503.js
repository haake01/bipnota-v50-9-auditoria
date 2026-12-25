'use strict';
/* V50.3 integral: 30 ciclos jornada + 100 combinacoes + adversarial.
   Jornada local (mock identificado: sem QR real/SEF/Samsung = BLOCKED). */
const fs=require('fs'),path=require('path');
const {criarAmbiente,criarLocalStorage}=require('../testes-v47/lib/env');
const pwa=path.join(__dirname,'../pwa/app');
let R=[];const t=(id,n,ok,ev)=>R.push({id,nome:n,status:ok===null?'BLOCKED':ok?'PASS':'FAIL',ev:String(ev||'')});

// --- 30 ciclos completos: salvar -> fechar -> reabrir (mesmo LS) -> historico -> CSV ---
let ciclosOk=0;
for(let i=1;i<=30;i++){
  const ls=criarLocalStorage();
  const a=criarAmbiente(pwa,{localStorage:ls}); const api=a.sandbox.BipNotaPuro;
  const total=Math.round((10+i*1.37)*100)/100;
  const c=api.normalizarCompra({id:'ciclo'+i,loja:'Loja; "Teste" '+i,data:'2026-12-24',total,
    itens:[{nome:'Item A',valor:total}],categoria:'Mercado',pagamento:'Pix',fonteDados:'ocr',pendente:false});
  a.api.estado.compras=[c]; a.api.salvar();
  const b=criarAmbiente(pwa,{localStorage:ls}); const api2=b.sandbox.BipNotaPuro;
  const rec=(b.api.estado.compras||[]).find(x=>x.id==='ciclo'+i);
  const csv=api2.gerarCsvCompras(rec?[rec]:[]);
  const ok=!!rec&&api2.compraConfirmada(rec)&&api2.filtrarHistorico([rec],{}).length===1
    &&csv.includes(total.toFixed(2).replace('.',','))&&csv.includes('Loja; ""Teste"" '+i);
  if(ok)ciclosOk++; else t('CICLO-'+i,'jornada ciclo '+i,false,JSON.stringify(rec));
}
t('V503-CICLOS','30 ciclos jornada salvar/reabrir/historico/CSV',ciclosOk===30,ciclosOk+'/30');

// --- 100 combinacoes deterministicas ---
const a=criarAmbiente(pwa),api=a.sandbox.BipNotaPuro;
let combos=0,combosOk=0;
const valores=['0,01','1,00','9,99','10,50','99,90','123,45','1.234,56','2.000,00','0,10','7,77'];
const fontes=['oficial','ocr','consumidor','pendente','invalida'];
for(const v of valores)for(const f of fontes)for(const pend of [false,true]){
  combos++;
  const c=api.normalizarCompra({loja:'L',data:'2026-12-24',total:api.parseValor(v),
    itens:[{nome:'A',valor:api.parseValor(v)}],fonteDados:f,pendente:pend});
  const esperado=!pend&&api.parseValor(v)>0; // flag pendente governa (T03); fonte=proveniencia
  if(api.compraConfirmada(c)===esperado&&api.conferirSomaItens(c.itens,c.total).confere)combosOk++;
}
t('V503-COMBOS','100 combinacoes valor x fonte x pendente',combos===100&&combosOk===100,combosOk+'/'+combos);

// --- correcoes V50.3 (regressao dos defeitos achados) ---
t('V503-FIX1','parseValor rejeita letras (1e5)',api.parseValor('1e5')===0&&api.parseValor('10a')===0&&api.parseValor('R$ 10,00')===10,'1e5->0');
t('V503-FIX2','CSV neutraliza formula com espacos',api.gerarCsvCompras([{data:'2026-12-24',loja:' @SUM(1)',total:1,fonteDados:'ocr'}]).includes('"\' @SUM'),"prefixo '");
t('V503-FIX3','data inexistente recusada',!api.dataValidaISO('2026-02-30')&&api.dataValidaISO('2024-02-29')&&!api.dataValidaISO('2026-04-31'),'calendario real');
t('V503-VERSAO','versao unica v50.3-SC',api.APP_VERSAO==='v50.3-SC',api.APP_VERSAO);
t('V503-XSS','escapar HTML',!api.escapar('<img onerror=x>').includes('<img'),'escapado');
t('V503-FOTO','fotoSegura recusa javascript:',api.fotoSegura('javascript:alert(1)')==='','recusada');
t('V503-DEDUP','duplicidade por chave',!!api.detectarDuplicidade([{id:'1',chaveNfce:'K',total:10,data:'2026-12-24'}],{chaveNfce:'K',total:10,data:'2026-12-24'}),'detectada');
t('V503-BACKUP','backup sem segredo',!JSON.stringify(api.montarBackupExportavel({compras:[],perfil:{titular:'T',senha:'x'}},[])).includes('"x"'),'sem senha');
t('V503-QR-INVALIDO','QR invalido nao inventa',api.parseQrNfce('hello')===null&&api.parseQrNfce('')===null,'null');
t('V503-DEBUG','debug bloqueia escrita producao',api.DEBUG_ISOLADO===true,'DEBUG_ISOLADO');
t('V503-QR-REAL','QR NFC-e real SC',null,'amostra real ausente no workspace');
t('V503-SAMSUNG','camera Samsung fisica',null,'aparelho indisponivel');
t('V503-SEF','consulta oficial SEF-SC',null,'Cloudflare humano/certificado contabilista');
t('V503-PHP','PHP real cURL/SimpleXML',null,'sem binario PHP no ambiente');
console.log(R.map(x=>x.id+' '+x.status+' '+x.nome+' — '+x.ev).join('\n'));
const res={pass:R.filter(x=>x.status==='PASS').length,fail:R.filter(x=>x.status==='FAIL').length,blocked:R.filter(x=>x.status==='BLOCKED').length,ciclos:ciclosOk,combinacoes:combosOk};
console.log('TOTAL',JSON.stringify(res));
fs.writeFileSync(path.join(__dirname,'resultado-v503.json'),JSON.stringify({resumo:res,testes:R},null,2));
if(res.fail)process.exit(1);
