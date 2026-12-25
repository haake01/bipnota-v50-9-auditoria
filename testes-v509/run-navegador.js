'use strict';
const fs=require('fs'),path=require('path'),http=require('http');
const raiz=path.join(__dirname,'..'),pwa=path.join(raiz,'pwa/app');
let chromium;try{chromium=require(process.env.BIPNOTA_PLAYWRIGHT_PATH||'/tmp/bipnota-v508-tools/node_modules/playwright-core').chromium}catch(e){console.log('BLOCKED_EXTERNAL playwright '+e.message);process.exit(3)}
const tipos={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.txt':'text/plain'};
const server=http.createServer((req,res)=>{let p=decodeURIComponent(new URL(req.url,'http://x').pathname);
 if(p==='/sw-fail.js'||p==='/fail/sw.js'){res.writeHead(200,{'Content-Type':'text/javascript','Service-Worker-Allowed':'/'});
  return res.end("const indexedDB={open(){throw new Error('idb_falha_forcada')}};\n"+fs.readFileSync(path.join(pwa,'sw.js'),'utf8'))}
 if(p.startsWith('/fail/'))p=p.slice(5);
 if(p.endsWith('/'))p+='index.html';const f=path.join(pwa,p);
 if(!f.startsWith(pwa)||!fs.existsSync(f)){res.writeHead(404);return res.end('404')}
 res.writeHead(200,{'Content-Type':tipos[path.extname(f)]||'application/octet-stream','Service-Worker-Allowed':'/'});fs.createReadStream(f).pipe(res)});
const R=[];const t=(id,n,ok,ev)=>R.push({id,nome:n,status:ok?'PASS':'FAIL',ev:String(ev||'')});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/';
 const proxy=process.env.https_proxy||process.env.HTTPS_PROXY;
 const browser=await chromium.launch({args:['--no-sandbox'],...(proxy?{proxy:{server:proxy,bypass:'127.0.0.1,localhost'}}:{})});
 const ctx=await browser.newContext();const page=await ctx.newPage();
 const locais={'tesseract.min.js':'/tmp/bipnota-v508-tools/node_modules/tesseract.js/dist/tesseract.min.js','worker.min.js':'/tmp/bipnota-v508-tools/node_modules/tesseract.js/dist/worker.min.js','por.traineddata.gz':'/tmp/tessdata/por.traineddata.gz'};
 await page.route('**cdn.jsdelivr.net**',async(route)=>{const nome=route.request().url().split('/').pop().split('?')[0];let arq=locais[nome];
  if(!arq&&nome.startsWith('tesseract-core'))arq='/tmp/bipnota-v508-tools/node_modules/tesseract.js-core/'+nome;
  if(arq&&fs.existsSync(arq))return route.fulfill({path:arq});return route.abort()});
 const erros=[];page.on('console',m=>{if(m.type()==='error')erros.push(m.text().slice(0,140))});page.on('pageerror',e=>erros.push('pageerror '+String(e.message).slice(0,140)));
 await page.goto(base,{waitUntil:'load'});await page.waitForTimeout(1500);
 const versao=await page.evaluate(()=>window.BipNotaPuro.APP_VERSAO);
 const chaveLS=await page.evaluate(()=>{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);try{const v=JSON.parse(localStorage.getItem(k));if(v&&v.compras&&v.perfil)return k}catch(e){}}return null});
 await page.evaluate(k=>{const v=JSON.parse(localStorage.getItem(k));v.compras=[{id:'nav1',usuario:'Titular',loja:'Aguardando',data:'2026-12-24',total:0,itens:[],pendente:true,fonteDados:'pendente',origem:'qr',chaveNfce:'',pagamento:'Outro'}];localStorage.setItem(k,JSON.stringify(v))},chaveLS);
 // C08 SW com IDB forcado a falhar + POST share URL+texto+imagem
 await page.goto(base+'fail/',{waitUntil:'load'});await page.waitForTimeout(800);
 const c08=await page.evaluate(async()=>{
   const reg=await navigator.serviceWorker.register('/fail/sw.js',{scope:'/fail/'});
   await new Promise(r=>setTimeout(r,800)); return {registrado:true,controller:!!navigator.serviceWorker.controller};});
 await page.reload({waitUntil:'load'});await page.waitForTimeout(1000);
 const c08b=await page.evaluate(async()=>{
   const fd=new FormData();fd.append('title','DANFE NFC-e');fd.append('text','MERCADO TESTE\nARROZ (Codigo: 1) Total Vl. 24,90\nFEIJAO (Codigo: 2) Total Vl. 8,49\nCAFE (Codigo: 3) Total Vl. 5,49\nDESCONTO 3,88\nVALOR TOTAL 35,00');
   fd.append('url','https://sat.sef.sc.gov.br/nfce/consulta?p=TESTE_URL_PRESERVAR');
   fd.append('file',new File([new Uint8Array([137,80,78,71,1,2,3])],'print-url.png',{type:'image/png'}));
   const resp=await fetch('/fail/compartilhar',{method:'POST',body:fd,redirect:'manual'}).catch(e=>({status:'fetch-erro '+e.message,headers:new Headers()}));
   await new Promise(r=>setTimeout(r,500));
   const cache=await caches.open('bipnota-share-fallback');const keys=await cache.keys();
   let meta=null,bytes=0;if(keys.length){const r=await cache.match(keys[0]);meta=JSON.parse(decodeURIComponent(r.headers.get('x-bipnota-meta')));bytes=(await r.blob()).size}
   // cache estatico antigo p/ provar limpeza seletiva
   const old=await caches.open('bipnota-v50.8-SC');await old.put('/velho',new Response('x'));
   const regs=await navigator.serviceWorker.getRegistrations();return {status:resp.status,keys:keys.length,meta,bytes,scope:location.href,controller:navigator.serviceWorker.controller&&navigator.serviceWorker.controller.scriptURL,regs:regs.map(r=>r.scope+'|'+(r.active&&r.active.scriptURL))};
 });
 t('C08','Falha real IDB no SW -> fallback Cache API com URL/metadados/bytes',c08b.keys>=1&&c08b.meta&&c08b.meta.url.includes('TESTE_URL_PRESERVAR')&&c08b.meta.nome==='print-url.png'&&c08b.bytes===7,JSON.stringify(c08b));
 // C09 ativar SW normal mesmo escopo: fallback sobrevive, estatico antigo some
 const c09=await page.evaluate(async()=>{
   const reg=await navigator.serviceWorker.register('/sw.js',{scope:'/fail/'});
   await new Promise(r=>setTimeout(r,1500));
   const nomes=await caches.keys();const cache=await caches.open('bipnota-share-fallback');const keys=await cache.keys();
   let meta=null;if(keys.length){const r=await cache.match(keys[0]);meta=JSON.parse(decodeURIComponent(r.headers.get('x-bipnota-meta')))}
   return {nomes,keys:keys.length,url:meta&&meta.url};
 });
 t('C09','Atualizacao/activate SW: fallback sobrevive, cache estatico antigo removido',c09.keys>=1&&c09.url.includes('TESTE_URL_PRESERVAR')&&!c09.nomes.includes('bipnota-v50.8-SC'),JSON.stringify(c09));
 // C10 processar fallback (URL+texto) -> conclui, exclui so apos persistir, 1 compra
 await page.goto(base+'index.html?compartilhado=1',{waitUntil:'load'});await page.waitForTimeout(3000);
 const c10=await page.evaluate(async k=>{const cache=await caches.open('bipnota-share-fallback');const keys=await cache.keys();
   const v=JSON.parse(localStorage.getItem(k));return{keys:keys.length,compras:v.compras.length,total:v.compras[0].total,pendente:v.compras[0].pendente,fonte:v.compras[0].fonteDados}},chaveLS);
 t('C10','Processar fallback URL+texto: total 35, exclui apos persistir, sem duplicar',c10.keys===0&&c10.compras===1&&c10.total===35&&!c10.pendente,JSON.stringify(c10));
 // C11 multiplos simultaneos sem sobrescrita: 2 fallback, processa 1, outro fica; erro preserva
 const c11=await page.evaluate(async()=>{
   const cache=await caches.open('bipnota-share-fallback');
   for(const [id,url] of [['share-multi-1','https://exemplo.invalid/um'],['share-multi-2','https://exemplo.invalid/dois']]){
     const meta={id,url,title:'',text:'sem produtos',nome:id+'.png',mime:'image/png',tamanho:3,em:Date.now()+(id.endsWith('2')?1000:0),origem:'teste',estado:'RECEBIDO',tentativas:0,erro:''};
     await cache.put(new Request('/share-fallback/'+id),new Response(new Blob(['abc'],{type:'image/png'}),{headers:{'x-bipnota-meta':encodeURIComponent(JSON.stringify(meta))}}));}
   return (await cache.keys()).length;});
 await page.goto(base+'index.html?compartilhado=1',{waitUntil:'load'});await page.waitForTimeout(5000);
 const c11b=await page.evaluate(async()=>{const cache=await caches.open('bipnota-share-fallback');const keys=await cache.keys();const metas=[];
   for(const k of keys){const r=await cache.match(k);metas.push(JSON.parse(decodeURIComponent(r.headers.get('x-bipnota-meta'))))}return metas});
 t('C11','Multiplos documentos: sem sobrescrita, erro preserva com URL/estado',c11===2&&c11b.length===2&&c11b.some(m=>m.url.endsWith('/um'))&&c11b.some(m=>m.url.endsWith('/dois')),JSON.stringify(c11b));
 // limpar multi p/ OCR
 await page.evaluate(async()=>{await caches.delete('bipnota-share-fallback')});
 // C12 OCR PNG bytes fonte=ocr
 await page.evaluate(k=>{const v=JSON.parse(localStorage.getItem(k));v.compras.push({id:'nav2',usuario:'Titular',loja:'Aguardando',data:'2026-12-24',total:0,itens:[],pendente:true,fonteDados:'pendente',origem:'qr',chaveNfce:'',pagamento:'Outro'});localStorage.setItem(k,JSON.stringify(v))},chaveLS);
 await page.reload({waitUntil:'load'});await page.waitForTimeout(1000);
 let ocr='';try{await page.setInputFiles('#inputPrintSefaz',path.join(__dirname,'fixture-danfe-sintetico.png'));
  await page.waitForFunction(k=>{const v=JSON.parse(localStorage.getItem(k));const c=v.compras.find(x=>x.id==='nav2');return c&&c.total===35},chaveLS,{timeout:90000});ocr='ok'}catch(e){ocr=String(e.message).slice(0,100)}
 const c12=await page.evaluate(k=>{const v=JSON.parse(localStorage.getItem(k));const c=v.compras.find(x=>x.id==='nav2');const csv=window.BipNotaPuro.gerarCsvCompras(v.compras);return{total:c.total,fonte:c.fonteDados,pendente:c.pendente,csvOcr:csv.includes('Extraído por OCR')}},chaveLS);
 t('C12','OCR PNG navegador fonte=ocr historico/CSV (nao documento)',c12.total===35&&c12.fonte==='ocr'&&c12.csvOcr,ocr+' '+JSON.stringify(c12));
 // C13 reload/backup
 await page.reload({waitUntil:'load'});await page.waitForTimeout(1000);
 const c13=await page.evaluate(k=>{const v=JSON.parse(localStorage.getItem(k));const api=window.BipNotaPuro;const b=api.montarBackupExportavel(v,[]);
  return{compras:v.compras.length,backup:api.validarBackup(JSON.parse(JSON.stringify(b))).ok,hist:api.filtrarHistorico(v.compras,'arroz').length,versao:api.APP_VERSAO}},chaveLS);
 t('C13','Reload persiste v50.9 + historico + backup',c13.versao==='v50.9-SC'&&c13.compras>=2&&c13.backup&&c13.hist>=1,JSON.stringify(c13));
 // C14 so URL / URL+texto via fallback meta (recuperacao)
 const c14=await page.evaluate(async()=>{
   const cache=await caches.open('bipnota-share-fallback');
   for(const [id,url,text] of [['share-so-url','https://exemplo.invalid/so-url',''],['share-url-texto','https://exemplo.invalid/com-texto','ola']]){
     const meta={id,url,title:'',text,nome:'',mime:'',tamanho:0,em:Date.now(),origem:'teste',estado:'RECEBIDO',tentativas:0,erro:''};
     await cache.put(new Request('/share-fallback/'+id),new Response(new Blob(['']),{headers:{'x-bipnota-meta':encodeURIComponent(JSON.stringify(meta))}}));}
   const lista=await window.BipNotaPuro.shareFallbackListar();
   return lista.map(r=>({id:r.id,url:r.url,text:r.text,file:!!r.file}))});
 t('C14','Recuperacao so-URL e URL+texto sem perder metadados',c14.length===2&&c14[0].url.endsWith('so-url')&&c14[1].text==='ola',JSON.stringify(c14));
 t('C15','Console sem erros',erros.length===0,erros.length?erros.join(' | '):'0 erros');
 console.log(R.map(x=>x.id+' [C] '+x.status+' '+x.nome+' — '+x.ev).join('\n'));
 const res={pass:R.filter(x=>x.status==='PASS').length,fail:R.filter(x=>x.status==='FAIL').length};
 console.log('TOTAL',JSON.stringify(res),'console='+erros.length);
 fs.writeFileSync(path.join(__dirname,'resultado-navegador.json'),JSON.stringify({versao:'v50.9-SC',categoria:'PASS_AUTOMATIZADO navegador Chromium',resumo:res,consoleErros:erros,testes:R},null,2));
 await browser.close();server.close();if(res.fail)process.exit(1);
})().catch(e=>{console.error('ERRO',e);try{server.close()}catch(_){}process.exit(2)});
