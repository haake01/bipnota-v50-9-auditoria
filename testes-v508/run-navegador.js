'use strict';
/* C) Navegador real Chromium (playwright-core headless-shell):
   abrir PWA local -> share anti-perda (erro preserva, sucesso exclui)
   -> importar PNG OCR -> reload -> historico/CSV/backup. Console registrado. */
const fs=require('fs'),path=require('path'),http=require('http');
const raiz=path.join(__dirname,'..'),pwa=path.join(raiz,'pwa/app');
let chromium;try{chromium=require(process.env.BIPNOTA_PLAYWRIGHT_PATH||'/tmp/bipnota-v508-tools/node_modules/playwright-core').chromium}
catch(e){console.log('BLOCKED_EXTERNAL playwright-core ausente: '+e.message);process.exit(3)}
const tipos={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.txt':'text/plain'};
const server=http.createServer((req,res)=>{let p=decodeURIComponent(new URL(req.url,'http://x').pathname);if(p.endsWith('/'))p+='index.html';
 const f=path.join(pwa,p);if(!f.startsWith(pwa)||!fs.existsSync(f)){res.writeHead(404);return res.end('404')}
 res.writeHead(200,{'Content-Type':tipos[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res)});
const R=[];const t=(id,n,ok,ev)=>R.push({id,nome:n,status:ok?'PASS':'FAIL',ev:String(ev||'')});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const porta=server.address().port,base='http://127.0.0.1:'+porta+'/';
 const proxy=process.env.https_proxy||process.env.HTTPS_PROXY;
 const browser=await chromium.launch({args:['--no-sandbox'],...(proxy?{proxy:{server:proxy,bypass:'127.0.0.1,localhost'}}:{})});
 const page=await browser.newPage();
 const locais={'tesseract.min.js':'/tmp/bipnota-v508-tools/node_modules/tesseract.js/dist/tesseract.min.js',
  'worker.min.js':'/tmp/bipnota-v508-tools/node_modules/tesseract.js/dist/worker.min.js',
  'por.traineddata.gz':'/tmp/tessdata/por.traineddata.gz'};
 await page.route('**cdn.jsdelivr.net**',async(route)=>{
   const nome=route.request().url().split('/').pop().split('?')[0];
   let arquivo=locais[nome];
   if(!arquivo&&nome.startsWith('tesseract-core'))arquivo='/tmp/bipnota-v508-tools/node_modules/tesseract.js-core/'+nome;
   if(arquivo&&fs.existsSync(arquivo))return route.fulfill({path:arquivo});
   return route.abort();});
 const consoleErros=[];page.on('console',m=>{if(m.type()==='error')consoleErros.push(m.text().slice(0,160))});
 page.on('pageerror',e=>consoleErros.push('pageerror: '+String(e.message||e).slice(0,160)));
 await page.goto(base,{waitUntil:'load',timeout:30000});
 await page.waitForTimeout(1500);
 const versao=await page.evaluate(()=>window.BipNotaPuro&&window.BipNotaPuro.APP_VERSAO);
 t('C01','Abrir PWA local v50.8-SC',versao==='v50.8-SC','APP_VERSAO='+versao);
 // semear compra pendente unica via estado do app (localStorage CHAVE)
 const chaveLS=await page.evaluate(()=>{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);try{const v=JSON.parse(localStorage.getItem(k));if(v&&v.compras&&v.perfil)return k}catch(e){}}return null});
 t('C02','Estado localStorage localizado',!!chaveLS,'chave='+(chaveLS||'ausente'));
 await page.evaluate((k)=>{const v=JSON.parse(localStorage.getItem(k));
   v.compras=[{id:'nav1',usuario:(v.perfil&&v.perfil.titular)||'Titular',loja:'Aguardando produtos',data:'2026-12-24',total:0,itens:[],pendente:true,fonteDados:'pendente',origem:'qr',chaveNfce:'',pagamento:'Outro'}];
   localStorage.setItem(k,JSON.stringify(v));},chaveLS);
 // share com documento ilegivel -> ERRO_RECUPERAVEL preservado
 await page.evaluate(async()=>{const db=await new Promise((res,rej)=>{const r=indexedDB.open('bipnota-share',1);
   r.onupgradeneeded=()=>r.result.createObjectStore('inbox');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
   await new Promise((res,rej)=>{const tx=db.transaction('inbox','readwrite');
     tx.objectStore('inbox').put({id:'share-nav-erro',estado:'RECEBIDO',title:'',text:'NFC-e DANFE Secretaria da Fazenda',url:'https://exemplo.invalid/',file:new Blob(['nao-e-imagem'],{type:'image/png'}),nome:'print.png',mime:'image/png',em:Date.now(),tentativas:0,erro:''},'share-nav-erro');
     tx.oncomplete=res;tx.onerror=()=>rej(tx.error)});});
 await page.goto(base+'index.html?compartilhado=1',{waitUntil:'load'});
 await page.waitForTimeout(6000); // OCR tenta e falha (blob invalido)
 const aposErro=await page.evaluate(async()=>{const db=await new Promise((res,rej)=>{const r=indexedDB.open('bipnota-share',1);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
   return await new Promise((res,rej)=>{const rq=db.transaction('inbox').objectStore('inbox').get('share-nav-erro');rq.onsuccess=()=>res(rq.result?{estado:rq.result.estado,erro:rq.result.erro,nome:rq.result.nome,temFile:!!rq.result.file}:null);rq.onerror=()=>rej(rq.error)});});
 t('C03','ANTI-PERDA navegador: erro OCR preserva documento ERRO_RECUPERAVEL',
   !!aposErro&&aposErro.estado==='ERRO_RECUPERAVEL'&&aposErro.temFile,JSON.stringify(aposErro));
 // corrigir o mesmo registro com texto DANFE -> reprocessar -> conclui e exclui, sem duplicar compra
 await page.evaluate(async()=>{const db=await new Promise((res,rej)=>{const r=indexedDB.open('bipnota-share',1);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
   const rec=await new Promise((res,rej)=>{const rq=db.transaction('inbox').objectStore('inbox').get('share-nav-erro');rq.onsuccess=()=>res(rq.result);rq.onerror=()=>rej(rq.error)});
   rec.text='DANFE NFC-e\nMERCADO TESTE SC\nARROZ (Codigo: 1) Total Vl. 24,90\nFEIJAO (Codigo: 2) Total Vl. 8,49\nCAFE (Codigo: 3) Total Vl. 5,49\nDESCONTO 3,88\nVALOR TOTAL 35,00';rec.file=null;
   await new Promise((res,rej)=>{const tx=db.transaction('inbox','readwrite');tx.objectStore('inbox').put(rec,rec.id);tx.oncomplete=res;tx.onerror=()=>rej(tx.error)});});
 await page.goto(base+'index.html?compartilhado=1',{waitUntil:'load'});
 await page.waitForTimeout(2500);
 const aposOk=await page.evaluate(async(k)=>{const db=await new Promise((res,rej)=>{const r=indexedDB.open('bipnota-share',1);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
   const rec=await new Promise((res,rej)=>{const rq=db.transaction('inbox').objectStore('inbox').get('share-nav-erro');rq.onsuccess=()=>res(rq.result||null);rq.onerror=()=>rej(rq.error)});
   const v=JSON.parse(localStorage.getItem(k));return{rec,compras:v.compras.length,total:v.compras[0]&&v.compras[0].total,pendente:v.compras[0]&&v.compras[0].pendente,fonte:v.compras[0]&&v.compras[0].fonteDados}},chaveLS);
 t('C04','Reprocessar mesmo id: conclui, exclui inbox, 1 compra total 35,00',
   aposOk.rec===null&&aposOk.compras===1&&aposOk.total===35&&aposOk.pendente===false,JSON.stringify(aposOk));
 // importar PNG real pelo input de print (OCR CDN no navegador)
 await page.evaluate((k)=>{const v=JSON.parse(localStorage.getItem(k));
   v.compras.push({id:'nav2',usuario:'Titular',loja:'Aguardando produtos',data:'2026-12-24',total:0,itens:[],pendente:true,fonteDados:'pendente',origem:'qr',chaveNfce:'',pagamento:'Outro'});
   localStorage.setItem(k,JSON.stringify(v));},chaveLS);
 await page.reload({waitUntil:'load'});await page.waitForTimeout(1200);
 let ocrNav='nao tentado';
 try{ await page.setInputFiles('#inputPrintSefaz',path.join(__dirname,'fixture-danfe-sintetico.png'));
   await page.waitForFunction((k)=>{const v=JSON.parse(localStorage.getItem(k));const c=v.compras.find(x=>x.id==='nav2');return c&&c.total===35},chaveLS,{timeout:90000});
   ocrNav='total 35,00 via OCR navegador';
 }catch(e){ ocrNav='OCR navegador nao totalizou em 90s: '+String(e.message||e).slice(0,120); }
 const nav2=await page.evaluate((k)=>{const v=JSON.parse(localStorage.getItem(k));const c=v.compras.find(x=>x.id==='nav2');return c&&{total:c.total,fonte:c.fonteDados,pendente:c.pendente,itens:(c.itens||[]).length}},chaveLS);
 t('C05','Importar PNG real -> OCR navegador -> total 35,00 fonte ocr/documento',
   !!nav2&&nav2.total===35,ocrNav+' '+JSON.stringify(nav2));
 // reload + historico/CSV/backup via API pura no navegador
 await page.reload({waitUntil:'load'});await page.waitForTimeout(1200);
 const pos=await page.evaluate((k)=>{const v=JSON.parse(localStorage.getItem(k));const api=window.BipNotaPuro;
   const csv=api.gerarCsvCompras(v.compras);const backup=api.montarBackupExportavel(v,[]);
   return{compras:v.compras.length,csv35:csv.includes('35,00'),backupOk:api.validarBackup(JSON.parse(JSON.stringify(backup))).ok,
     hist:api.filtrarHistorico(v.compras,'arroz').length}},chaveLS);
 t('C06','Reload persiste + historico + CSV + backup validar',pos.compras>=2&&pos.csv35&&pos.backupOk&&pos.hist>=1,JSON.stringify(pos));
 t('C07','Console sem erros',consoleErros.length===0,consoleErros.length?consoleErros.join(' | '):'0 erros');
 console.log(R.map(x=>x.id+' [C] '+x.status+' '+x.nome+' — '+x.ev).join('\n'));
 const res={pass:R.filter(x=>x.status==='PASS').length,fail:R.filter(x=>x.status==='FAIL').length};
 console.log('TOTAL',JSON.stringify(res),'consoleErros='+consoleErros.length);
 fs.writeFileSync(path.join(__dirname,'resultado-navegador.json'),JSON.stringify({versao:'v50.8-SC',categoria:'C navegador real Chromium headless-shell',resumo:res,consoleErros,testes:R},null,2));
 await browser.close();server.close();
 if(res.fail)process.exit(1);
})().catch(e=>{console.error('ERRO NAVEGADOR',e);try{server.close()}catch(_){}process.exit(2)});
