'use strict';
/* V50.8-SC/58: A unitario, B OCR bytes reais PNG/JPEG, T30 consistencia.
   C navegador: run-navegador.js. D Android: build-manual+apksigner.
   E/F BLOCKED_EXTERNAL sem aparelho/NFC-e real. */
const fs=require('fs'),path=require('path'),zlib=require('zlib'),crypto=require('crypto');
const {criarAmbiente,criarLocalStorage}=require('../testes-v47/lib/env');
const F=require('../testes-v47/fixtures');
const raiz=path.join(__dirname,'..'),pwa=path.join(raiz,'pwa/app');
const R=[];const t=(id,cat,n,ok,ev)=>R.push({id,categoria:cat,nome:n,status:ok?'PASS':'FAIL',ev:String(ev||'')});
const AUSENTES=[];const ler=rel=>{try{return fs.readFileSync(path.join(raiz,rel),'utf8')}catch(e){AUSENTES.push(rel);return null}};
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
(async()=>{
 const ls=criarLocalStorage();const a=criarAmbiente(pwa,{localStorage:ls});
 Object.assign(a.sandbox,{DecompressionStream,Blob,Response,TextEncoder,TextDecoder});
 const api=a.sandbox.BipNotaPuro;
 // A anti-perda maquina de estados
 t('A01','A','Share: exclusao SO apos CONCLUIDO',
   api.sharePodeExcluir('CONCLUIDO')&&!api.sharePodeExcluir('RECEBIDO')&&!api.sharePodeExcluir('EM_PROCESSAMENTO')&&!api.sharePodeExcluir('ERRO_RECUPERAVEL'),'sharePodeExcluir');
 t('A02','A','Share: transicoes RECEBIDO->EM_PROCESSAMENTO->CONCLUIDO|ERRO->reprocessar',
   api.shareTransicaoValida('RECEBIDO','EM_PROCESSAMENTO')&&api.shareTransicaoValida('EM_PROCESSAMENTO','ERRO_RECUPERAVEL')&&api.shareTransicaoValida('ERRO_RECUPERAVEL','EM_PROCESSAMENTO')&&!api.shareTransicaoValida('RECEBIDO','CONCLUIDO')&&!api.shareTransicaoValida('CONCLUIDO','EM_PROCESSAMENTO'),'transicoes');
 const sw=ler('pwa/app/sw.js')||'',app=ler('pwa/app/app.js')||'';
 t('A03','A','SW: id unico, sem ultimo, fallback Cache API, erro explicito (sem fingir sucesso)',
   sw.includes("estado: 'RECEBIDO'")&&!sw.includes("put(dados, 'ultimo')")&&sw.includes('bipnota-share-fallback')&&sw.includes('compartilhado=erro'),'sw.js');
 t('A04','A','App: lerCompartilhado nao exclui; concluir exclui; falhar preserva+reprocessar',
   app.includes("rec.estado='EM_PROCESSAMENTO'")&&app.includes('shareExcluir')&&app.includes("rec.estado='ERRO_RECUPERAVEL'")&&app.includes('btnReprocessarShare'),'app.js');
 // A desconto + divergencia
 let c1=api.normalizarCompra({id:'v508a',loja:'Aguardando',data:'2026-12-24',total:0,itens:[],pendente:true,fonteDados:'pendente',chaveNfce:F.CHAVE_FISCAL});
 const txtDesc='MERCADO TESTE SC\nARROZ (Codigo: 1) Total Vl. 24,90\nFEIJAO (Codigo: 2) Total Vl. 8,49\nCAFE (Codigo: 3) Total Vl. 5,49\nDESCONTO 3,88\nVALOR TOTAL 35,00';
 const okDesc=api.aplicarOcrNaCompra(c1,txtDesc);
 t('A05','A','OCR texto com desconto: soma 38,88-3,88=35,00 fonte=ocr',okDesc&&c1.total===35&&c1.fonteDados==='ocr','total='+c1.total+' itens='+JSON.stringify(c1.itens));
 let c2=api.normalizarCompra({id:'v508b',loja:'Aguardando',data:'2026-12-24',total:0,itens:[],pendente:true,fonteDados:'pendente',chaveNfce:F.CHAVE_FISCAL});
 const okDiv=api.aplicarOcrNaCompra(c2,txtDesc.replace('35,00','99,99'));
 t('A06','A','OCR divergente: nao confirma, PENDENTE fora saldo, fonte=ocr',!okDiv&&c2.pendente&&!api.compraConfirmada(c2)&&c2.fonteDados==='ocr','pendente='+c2.pendente);
 // regressao jornada OU essencial
 const qr=api.processarEntradaQr('https://sat.sef.sc.gov.br/nfce/consulta?p='+F.CHAVE_FISCAL+'|2|1|1|HASH','camera-simulada');
 const sefaz=await api.consultarSefaz(qr.url,1000);
 t('A07','A','Regressao QR pendente + consultarSefaz assistida sem sucesso simulado',!!qr&&qr.oficial===false&&sefaz.codigo==='consulta-assistida','codigo='+sefaz.codigo);
 // B OCR bytes reais
 let Tess=null,erroTess='';
 for(const p of [process.env.BIPNOTA_TESSERACT_PATH,'/tmp/bipnota-v508-tools/node_modules/tesseract.js','tesseract.js']){
   if(!p)continue; try{Tess=require(p);break}catch(e){erroTess=e.message}}
 if(!Tess){ R.push({id:'B00',categoria:'B',nome:'OCR bytes',status:'BLOCKED',ev:'tesseract.js ausente: '+erroTess}); }
 else for(const ext of ['png','jpg']){
   const arq=path.join(__dirname,'fixture-danfe-sintetico.'+ext);
   const bytes=fs.readFileSync(arq);
   const t0=Date.now();
   const {data}=await Tess.recognize(bytes,'por',{langPath:'/tmp/tessdata',cacheMethod:'none',tessedit_pageseg_mode:'6',preserve_interword_spaces:'1'});
   fs.writeFileSync(path.join(__dirname,'ocr-extraido-'+ext+'.txt'),data.text);
   let c=api.normalizarCompra({id:'v508-'+ext,loja:'Aguardando',data:'2026-12-24',total:0,itens:[],pendente:true,fonteDados:'pendente',chaveNfce:F.CHAVE_FISCAL});
   const ok=api.aplicarOcrNaCompra(c,data.text);
   const valores=(c.itens||[]).map(i=>i.valor);
   t('B-'+ext.toUpperCase(),'B','OCR bytes '+ext.toUpperCase()+' reais -> gabarito 24,90/8,49/5,49/-3,88 total 35,00',
     ok&&c.total===35&&c.fonteDados==='ocr'&&JSON.stringify(valores)===JSON.stringify([24.9,8.49,5.49,-3.88]),
     'bytes='+bytes.length+' ms='+(Date.now()-t0)+' conf='+Math.round(data.confidence)+' total='+c.total+' itens='+valores.join('/')+' fonte='+c.fonteDados);
 }
 // T30
 const erros=[];const exige=(c,m)=>{if(!c)erros.push(m)};
 exige(api.APP_VERSAO==='v50.8-SC','APP_VERSAO');
 const correntes=['LEIA_PRIMEIRO.md','README.md','MANUAL-INSTALACAO.txt','MANUAL-USUARIO.txt','MATRIZ-FUNCIONALIDADES.txt','MATRIZ-PASS-FAIL-BLOCKED.txt','INSTRUCOES-TESTE.txt','RESULTADOS-TESTES.txt','RELATORIO-V50-8-SC.txt','CHANGELOG-V50-8.txt','pwa/app/README.md','pwa/app/app.js','pwa/app/sw.js','pwa/app/manifest.webmanifest','pwa/app/build-config.js','pwa/app/index.html','android/projeto/app/build.gradle','android/projeto/app/src/main/java/com/bipnota/atlas/MainActivity.java','build-manual.sh'];
 for(const rel of correntes){const c=ler(rel);if(c===null)continue;
   for(const linha of c.split('\n')){ if(/v50\.7|V50_7|BipNota-v50\.7|versionCode[: ]+57\b|--version-code 57/.test(linha)&&!/HISTORICO/.test(linha)) exige(false,rel+' referencia ativa v50.7/57: '+linha.trim().slice(0,80)); }
}
 for(const rel of ['LEIA_PRIMEIRO.md','README.md','RELATORIO-V50-8-SC.txt']){const c=ler(rel)||'';
   exige(c.includes('v50.8-SC')&&/versionCode[: ]+58/.test(c)&&c.includes('com.bipnota.atlas'),rel+' bloco v50.8/58');}
 exige(/versionCode 58/.test(ler('android/projeto/app/build.gradle')||'')&&/versionName 'v50\.8-SC'/.test(ler('android/projeto/app/build.gradle')||''),'gradle 58');
 exige(/--version-code 58 --version-name v50\.8-SC/.test(ler('build-manual.sh')||''),'build-manual 58');
 exige((ler('pwa/app/sw.js')||'').includes("bipnota-v50.8-SC"),'SW cache 58');
 const mainAct=ler('android/projeto/app/src/main/java/com/bipnota/atlas/MainActivity.java')||'';
 exige(mainAct.includes('setAllowContentAccess(principal)'),'Android content access principal');
 exige(mainAct.includes('RECORD_AUDIO'),'Android voz RECORD_AUDIO mantido (gasto por voz)');
 const promessa='consulta a Secretaria da Fazenda '+'sozinho';
 exige(!app.includes(promessa)&&!app.includes('totaliza sozinho'),'promessa SEFAZ automatica');
 // assets PWA = Android (todos)
 const lista=(dir,pre='')=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(en=>en.isDirectory()?lista(path.join(dir,en.name),pre+en.name+'/'):[pre+en.name]);
 const arq=lista(pwa).sort(),assetsDir=path.join(raiz,'android/projeto/app/src/main/assets/bipnota');
 exige(JSON.stringify(arq)===JSON.stringify(lista(assetsDir).sort()),'lista assets');
 for(const rel of arq) exige(hash(fs.readFileSync(path.join(pwa,rel)))===hash(fs.readFileSync(path.join(assetsDir,rel))),'asset difere '+rel);
 // APK: todos assets internos = PWA
 const apkPath=path.join(raiz,'BipNota-v50.8-SC-debug.apk');exige(fs.existsSync(apkPath),'APK v50.8 ausente');
 exige(!fs.existsSync(path.join(raiz,'BipNota-v50.7-SC-debug.apk')),'APK anterior na entrega');
 if(fs.existsSync(apkPath)){const apk=fs.readFileSync(apkPath),ent={};
   for(let i=0;i+30<=apk.length;){if(apk.readUInt32LE(i)!==0x04034b50)break;const met=apk.readUInt16LE(i+8),tc=apk.readUInt32LE(i+18),tn=apk.readUInt16LE(i+26),te=apk.readUInt16LE(i+28);const nome=apk.slice(i+30,i+30+tn).toString('utf8');const ini=i+30+tn+te,dados=apk.slice(ini,ini+tc);try{ent[nome]=met===8?zlib.inflateRawSync(dados):dados}catch(e){}i=ini+tc;}
   exige((ent['AndroidManifest.xml']||Buffer.alloc(0)).includes(Buffer.from('v50.8-SC','utf16le')),'APK versionName');
   for(const rel of arq){const e=ent['assets/bipnota/'+rel];exige(!!e&&hash(e)===hash(fs.readFileSync(path.join(pwa,rel))),'APK asset difere '+rel);}}
 const man=ler('MANIFEST_SHA256.txt')||'';
 exige(man.includes('BipNota-v50.8-SC-debug.apk'),'manifesto sem APK v50.8');
 exige(!/BipNota-v50\.7/.test(man),'manifesto aponta APK anterior');
 exige(AUSENTES.length===0,'ausentes: '+AUSENTES.join(','));
 t('T30','T30','Consistencia v50.8/58 + anti-anterior + assets/APK todos + anti-perda',erros.length===0,erros.length?erros.join('; '):'v50.8-SC/58/com.bipnota.atlas; sem ativa v50.7/57');
 console.log(R.map(x=>x.id+' ['+x.categoria+'] '+x.status+' '+x.nome+' — '+x.ev).join('\n'));
 const res={pass:R.filter(x=>x.status==='PASS').length,fail:R.filter(x=>x.status==='FAIL').length,blocked:R.filter(x=>x.status==='BLOCKED').length};
 console.log('TOTAL',JSON.stringify(res));
 fs.writeFileSync(path.join(__dirname,'resultado-v508.json'),JSON.stringify({versao:'v50.8-SC',versionCode:58,applicationId:'com.bipnota.atlas',resumo:res,testes:R,
  categorias:{A:'unitario/sintetico',B:'OCR bytes PNG/JPEG reais',C:'navegador real: run-navegador.js/resultado-navegador.json',D:'Android compilado/assinado apksigner',E:'BLOCKED_EXTERNAL instalado/camera',F:'BLOCKED_EXTERNAL NFC-e real/SEF-SC assistido'}},null,2));
 if(res.fail)process.exit(1);
})().catch(e=>{console.error(e);process.exit(2)});
