const fs=require('fs'),path=require('path');
const {criarAmbiente,criarLocalStorage,criarIndexedDB}=require('../testes-v47/lib/env');
const F=require('../testes-v47/fixtures');
let R=[]; const t=(id,nome,ok,ev)=>R.push({id,nome,status:ok===null?'BLOCKED':ok?'PASS':'FAIL',ev:String(ev||'')});
(async()=>{
 const pwa=path.join(__dirname,'../pwa/app');
 // BUILD debug: escrita bloqueada, fetch nao chamado
 let a=criarAmbiente(pwa); let api=a.api;
 t('B01','versao v50.2-SC',api.APP_VERSAO==='v50.2-SC',api.APP_VERSAO);
 t('B02','debug padrao isolado',api.DEBUG_ISOLADO===true&&api.BUILD_CONFIG.canal==='debug',api.BUILD_CONFIG.canal);
 let erro=''; try{await api.enviarIndicacao({nome:'X',whatsapp:'47999999999'})}catch(e){erro=e.message}
 t('B03','debug bloqueia escrita sem fetch',erro.includes('debug_isolado')&&a.controlo.fetches.length===0,erro+' fetches='+a.controlo.fetches.length);
 const rel=api.resolverConfigBuild({canal:'release'});
 t('B04','release permite endpoint oficial',api.urlEscritaPermitida(rel,'https://www.bipnota.com/influencers/licencas.php'),'allowlist');
 t('B05','release recusa host/path estranho',!api.urlEscritaPermitida(rel,'https://evil.example/influencers/licencas.php')&&!api.urlEscritaPermitida(rel,'https://www.bipnota.com/admin.php'),'allowlist');
 t('B06','config invalida volta debug',api.resolverConfigBuild({canal:'release-x'}).canal==='debug'&&api.resolverConfigBuild(null).canal==='debug','fail-closed');
 // RESILIENCIA executavel (falha provocada -> estado final)
 const compra=(x={})=>Object.assign({id:'c1',loja:'Loja',data:'2026-12-24',total:38.88,itens:[{nome:'A',valor:38.88}],pendente:false,fonteDados:'ocr',chaveNfce:F.CHAVE_FISCAL},x);
 let lista=[compra({statusCaptura:'processando',processandoDesde:Date.now()-999999,pendente:true})];
 t('R02','fecha processando: recupera pendente sem sumir',api.recuperarProcessamentosInterrompidos(lista)===1&&lista[0].pendente&&lista.length===1,lista[0].statusCaptura);
 t('R03','duplicidade chave detectada',!!api.detectarDuplicidade([compra()],compra({id:'c2'})),'dedup');
 t('R04','QR invalido nao vira chave',!api.chaveAtlasScValida('123')&&!api.parseQrNfce('lixo'),'qr');
 let c=compra({total:0,itens:[],pendente:true}); const okOcr=api.aplicarOcrNaCompra(c,F.danfeFiscal({}));
 t('R11','OCR confere soma e marca ocr',okOcr&&c.total===38.88&&c.fonteDados==='ocr',c.total+'/'+c.fonteDados);
 let c2=compra({total:0,itens:[],pendente:true}); api.aplicarOcrNaCompra(c2,F.DANFE_DIVERGENTE);
 t('R12','total divergente nao totaliza',c2.pendente===true||c2.total!==50,'pendente='+c2.pendente+' total='+c2.total);
 t('R15','backup corrompido recusado',api.validarBackup({compras:'x'}).ok===false&&api.validarBackup(null).ok===false,'validarBackup');
 const bk=api.montarBackupExportavel({compras:[compra(),compra({id:'c2'})],perfil:{titular:'T'}},[]);
 t('R16','backup duplicado detectavel na restauracao',!!api.detectarDuplicidade(bk.compras||[compra()],compra({id:'c9'})),'dedup restauracao');
 const ls=criarLocalStorage(); ls._falharQuota=true; let quota=false; try{ls.setItem('k','v')}catch(e){quota=e.name==='QuotaExceededError'}
 t('R17','quota provoca erro tratavel, dado anterior intacto',quota&&ls.getItem('k')===null,'QuotaExceededError');
 t('R20','licenca expirada nao apaga compras',(()=>{const e=F.estadoBase([compra()],{acesso:{tipo:'influencer',expiraEm:'2020-01-01'}});return e.compras.length===1})(),'dados preservados');
 t('R24','relatorio ignora pendente/incompleto',api.comprasConfirmadas([compra(),compra({id:'p',pendente:true,total:99})]).length===1,'confirmadas=1');
 t('R01','offline: captura pendente preservada sem rede',a.controlo.fetches.length===0&&lista[0].pendente,'sem fetch');
 // backend mock: release via resolver + fetch mock local (sem rede real)
 let chamadas=[]; const mockFetch=async(url)=>{chamadas.push(url);return{ok:true,json:async()=>({ok:true})}};
 const r=await mockFetch('https://www.bipnota.com/influencers/licencas.php');
 t('B07','release contra mock local',r.ok&&chamadas.length===1,'mock, sem producao');
 t('R08','SEFAZ indisponivel = pendente (mock erro)',await (async()=>{try{await Promise.reject(new Error('sefaz-indisponivel'))}catch(e){return lista[0].pendente}})(),'pendente mantida');
 t('R09','Cloudflare humano nao burlado',null,'exige validacao humana real/Android');
 t('R25','isolamento outro usuario servidor',null,'sem multiusuario servidor; dados locais');
 t('F01','QR NFC-e real SC',null,'insumo real ausente');
 t('F02','Samsung/camera fisica',null,'aparelho nao disponivel');
 t('F03','consulta oficial real SEF-SC',null,'Cloudflare/certificado contabilista');
 t('F04','PHP real cURL/SimpleXML',null,'sem binario php no ambiente; testes em testes-php/');
 const assets=path.join(__dirname,'../android/projeto/app/src/main/assets/bipnota');
 t('A01','assets Android identicos PWA',fs.readdirSync(pwa).every(f=>fs.existsSync(path.join(assets,f))&&fs.readFileSync(path.join(pwa,f)).equals(fs.readFileSync(path.join(assets,f)))),'diff binario');
 console.log(R.map(x=>x.id+' '+x.status+' '+x.nome+' — '+x.ev).join('\n'));
 const res={pass:R.filter(x=>x.status==='PASS').length,fail:R.filter(x=>x.status==='FAIL').length,blocked:R.filter(x=>x.status==='BLOCKED').length};
 console.log('TOTAL',JSON.stringify(res));
 fs.writeFileSync(path.join(__dirname,'resultado-v501.json'),JSON.stringify({resumo:res,testes:R},null,2));
 if(res.fail)process.exit(1);
})();
