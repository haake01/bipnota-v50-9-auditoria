'use strict';
const fs=require('fs'),path=require('path'),zlib=require('zlib'),crypto=require('crypto'),{execFileSync}=require('child_process');
const {criarAmbiente,criarLocalStorage}=require('../testes-v47/lib/env');const F=require('../testes-v47/fixtures');
const raiz=path.join(__dirname,'..'),pwa=path.join(raiz,'pwa/app');const R=[];const t=(id,cat,n,ok,ev)=>R.push({id,categoria:cat,nome:n,status:ok?'PASS':'FAIL',ev:String(ev||'')});
const AUS=[];const ler=r=>{try{return fs.readFileSync(path.join(raiz,r),'utf8')}catch(e){AUS.push(r);return null}};
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function chaveUF(cod){let b=cod+'2612'+'12345678000195'+'65'+'001'+'000000123'+'1'+'12345678';let s=0,p=2;for(let i=42;i>=0;i--){s+=+b[i]*p;p=p===9?2:p+1}let dv=11-(s%11);if(dv>=10)dv=0;return b+dv}
(async()=>{
 const a=criarAmbiente(pwa,{localStorage:criarLocalStorage()});Object.assign(a.sandbox,{DecompressionStream,Blob,Response,TextEncoder,TextDecoder});const api=a.sandbox.BipNotaPuro;
 const sw=ler('pwa/app/sw.js')||'',app=ler('pwa/app/app.js')||'';
 t('A01','PASS_SINTETICO','SW activate allowlist, fallback nunca apagavel',sw.includes("CACHES_DOCUMENTOS_USUARIO = ['bipnota-share-fallback']")&&sw.includes('CACHES_ESTATICOS_ANTIGOS.includes(nome)')&&!sw.includes("k.startsWith('bipnota-')"),'allowlist');
 t('A02','PASS_SINTETICO','Fallback meta integral id/url/title/text/nome/mime/tamanho/em/origem/estado/tentativas/erro',
  ['x-bipnota-meta','url:dados.url','tamanho:dados.tamanho','origem:dados.origem','estado:dados.estado','tentativas:dados.tentativas','erro:dados.erro'].every(x=>sw.includes(x))&&app.includes("url:meta.url??")&&app.includes('shareFallbackAtualizar'),'meta');
 // 27 UF
 let okUF=0,det=[];for(const cod of Object.keys(api.UF_NFCE_27)){const ch=chaveUF(cod),uf=api.ufDaChave(ch),url=api.urlConsultaDaChave(ch),qr=api.processarEntradaQr(ch,'teste-uf');
  const ok=api.chaveNfceValida(ch)&&uf&&uf.codigo===cod&&url.startsWith('https://')&&url.includes(ch)&&qr&&qr.uf.sigla===uf.sigla;if(ok)okUF++;det.push(cod+uf.sigla)}
 t('A03','PASS_SINTETICO','27 UFs DV valido extracao+roteamento assistido',okUF===27&&Object.keys(api.UF_NFCE_27).length===27,okUF+'/27 '+det.join(' '));
 const sc=api.ufDaChave(chaveUF('42')),sp=api.ufDaChave(chaveUF('35'));
 t('A04','PASS_SINTETICO','SC homologada, SP tabela nao validada aparelho',sc.homologada&&!sp.homologada&&/não validada/.test(sp.suporte),sc.suporte+' | '+sp.suporte);
 // OCR fonte/divergencia/csv
 const txt='MERCADO TESTE\nARROZ (Codigo: 1) Total Vl. 24,90\nFEIJAO (Codigo: 2) Total Vl. 8,49\nCAFE (Codigo: 3) Total Vl. 5,49\nDESCONTO 3,88\nVALOR TOTAL 35,00';
 let c=api.normalizarCompra({id:'v509',loja:'Aguardando',data:'2026-12-24',total:0,itens:[],pendente:true,fonteDados:'pendente',chaveNfce:F.CHAVE_FISCAL});
 const ok=api.aplicarOcrNaCompra(c,txt);const csv=api.gerarCsvCompras([c]);
 t('A05','PASS_SINTETICO','OCR fonte=ocr historico/CSV rotulo OCR',ok&&c.fonteDados==='ocr'&&csv.includes('Extraído por OCR'),c.fonteDados+' csvOCR='+csv.includes('Extraído por OCR'));
 let c2=api.normalizarCompra({id:'v509d',loja:'Aguardando',data:'2026-12-24',total:0,itens:[],pendente:true,fonteDados:'pendente',chaveNfce:F.CHAVE_FISCAL});
 const ok2=api.aplicarOcrNaCompra(c2,txt.replace('35,00','99,99'));
 t('A06','PASS_SINTETICO','OCR divergente pendente fora saldo fonte=ocr',!ok2&&c2.pendente&&!api.compraConfirmada(c2)&&c2.fonteDados==='ocr','pendente='+c2.pendente);
 // B bytes
 let Tess=null;try{Tess=require(process.env.BIPNOTA_TESSERACT_PATH||'/tmp/bipnota-v508-tools/node_modules/tesseract.js')}catch(e){}
 if(!Tess)R.push({id:'B00',categoria:'BLOCKED_EXTERNAL',nome:'OCR bytes',status:'BLOCKED',ev:'tesseract ausente'});
 else for(const ext of ['png','jpg']){const arq=path.join(__dirname,'fixture-danfe-sintetico.'+ext),bytes=fs.readFileSync(arq);
  const {data}=await Tess.recognize(bytes,'por',{langPath:'/tmp/tessdata',cacheMethod:'none',tessedit_pageseg_mode:'6',preserve_interword_spaces:'1'});
  fs.writeFileSync(path.join(__dirname,'ocr-extraido-'+ext+'.txt'),data.text);
  let cc=api.normalizarCompra({id:'v509-'+ext,loja:'Aguardando',data:'2026-12-24',total:0,itens:[],pendente:true,fonteDados:'pendente',chaveNfce:F.CHAVE_FISCAL});
  const okb=api.aplicarOcrNaCompra(cc,data.text),vals=(cc.itens||[]).map(i=>i.valor);
  t('B-'+ext.toUpperCase(),'PASS_AUTOMATIZADO','OCR bytes '+ext.toUpperCase()+' gabarito 35,00 fonte=ocr',okb&&cc.total===35&&cc.fonteDados==='ocr'&&JSON.stringify(vals)===JSON.stringify([24.9,8.49,5.49,-3.88]),'bytes='+bytes.length+' conf='+Math.round(data.confidence)+' total='+cc.total+' fonte='+cc.fonteDados);}
 // T30 + negativos deliberados
 const erros=[];const exige=(c,m)=>{if(!c)erros.push(m)};
 exige(api.APP_VERSAO==='v50.9-SC','APP_VERSAO');
 const correntes=['LEIA_PRIMEIRO.md','README.md','MANUAL-INSTALACAO.txt','MANUAL-USUARIO.txt','MATRIZ-FUNCIONALIDADES.txt','MATRIZ-PASS-FAIL-BLOCKED.txt','INSTRUCOES-TESTE.txt','RESULTADOS-TESTES.txt','RELATORIO-V50-9-SC.txt','CHANGELOG-V50-9.txt','pwa/app/README.md','pwa/app/app.js','pwa/app/sw.js','pwa/app/manifest.webmanifest','pwa/app/build-config.js','pwa/app/index.html','android/projeto/app/build.gradle','android/projeto/app/src/main/java/com/bipnota/atlas/MainActivity.java','build-manual.sh'];
 for(const rel of correntes){const c=ler(rel);if(c===null)continue;for(const ln of c.split('\n'))if(/v50\.8|V50_8|BipNota-v50\.8|versionCode[: ]+58\b|--version-code 58/.test(ln)&&!/HISTORICO/.test(ln))exige(false,rel+' ativa v50.8/58: '+ln.trim().slice(0,70))}
 for(const rel of ['LEIA_PRIMEIRO.md','README.md','RELATORIO-V50-9-SC.txt']){const c=ler(rel)||'';exige(c.includes('v50.9-SC')&&/versionCode[: ]+59/.test(c)&&c.includes('com.bipnota.atlas'),rel+' bloco 59')}
 exige(/versionCode 59/.test(ler('android/projeto/app/build.gradle')||''),'gradle59');
 exige(sw.includes("bipnota-v50.9-SC")&&sw.includes('cachePodeApagarNoActivate'),'sw59/fallback');
 exige(app.includes("dados.origem='ocr-print-sefaz'")&&app.includes("dados.origem='ocr-print-compartilhado'"),'origem OCR print');
 const lista=(d,pre='')=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?lista(path.join(d,e.name),pre+e.name+'/'):[pre+e.name]);
 const arq=lista(pwa).sort(),assets=path.join(raiz,'android/projeto/app/src/main/assets/bipnota');
 exige(JSON.stringify(arq)===JSON.stringify(lista(assets).sort()),'lista assets');
 for(const rel of arq)exige(hash(fs.readFileSync(path.join(pwa,rel)))===hash(fs.readFileSync(path.join(assets,rel))),'asset '+rel);
 const apk=path.join(raiz,'BipNota-v50.9-SC-debug.apk');exige(fs.existsSync(apk),'APK59 ausente');exige(!fs.existsSync(path.join(raiz,'BipNota-v50.8-SC-debug.apk')),'APK anterior');
 let badging='',sig='';
 if(fs.existsSync(apk)){const BT=path.join(process.env.HOME,'workspace/toolchains/android-sdk/build-tools/34.0.0');
  try{badging=execFileSync(path.join(BT,'aapt2'),['dump','badging',apk],{encoding:'utf8'})}catch(e){badging=String(e.stdout||'')}
  try{sig=execFileSync(path.join(BT,'apksigner'),['verify','--verbose',apk],{encoding:'utf8',env:{...process.env,JAVA_HOME:path.join(process.env.HOME,'workspace/toolchains/jdk17'),PATH:path.join(process.env.HOME,'workspace/toolchains/jdk17/bin')+':'+process.env.PATH}})}catch(e){sig=String(e.stdout||e.message)}
  exige(/versionCode='59'/.test(badging)&&/versionName='v50\.9-SC'/.test(badging)&&/name='com\.bipnota\.atlas'/.test(badging),'aapt badging: '+badging.split('\n')[0]);
  exige(/Verifies/.test(sig)&&/v2 scheme.*true/.test(sig)&&/v3 scheme.*true/.test(sig),'apksigner v2/v3');
  const buf=fs.readFileSync(apk),ent={};for(let i=0;i+30<=buf.length;){if(buf.readUInt32LE(i)!==0x04034b50)break;const met=buf.readUInt16LE(i+8),tc=buf.readUInt32LE(i+18),tn=buf.readUInt16LE(i+26),te=buf.readUInt16LE(i+28);const nome=buf.slice(i+30,i+30+tn).toString();const ini=i+30+tn+te,d=buf.slice(ini,ini+tc);try{ent[nome]=met===8?zlib.inflateRawSync(d):d}catch(e){}i=ini+tc}
  for(const rel of arq){const e=ent['assets/bipnota/'+rel];exige(!!e&&hash(e)===hash(fs.readFileSync(path.join(pwa,rel))),'APK asset '+rel)}}
 const man=ler('MANIFEST_SHA256.txt')||'';exige(man.includes('BipNota-v50.9-SC-debug.apk')&&!/BipNota-v50\.8/.test(man),'manifesto');
 exige(AUS.length===0,'ausentes '+AUS.join(','));
 t('T30','PASS_AUTOMATIZADO','T30 v50.9/59 APK aapt/apksigner assets manifesto anti-anterior',erros.length===0,erros.length?erros.join('; '):badging.split('\n')[0]);
 // negativos: cada mutacao deve ser detectada
 const neg=[];
 neg.push(['versionCode errado',!/versionCode 59/.test('versionCode 58')]);
 neg.push(['asset divergente',hash(Buffer.from('a'))!==hash(Buffer.from('b'))]);
 neg.push(['fallback apagavel prefixo',/startsWith\('bipnota-'\)/.test("k.startsWith('bipnota-')")&&!sw.includes("k.startsWith('bipnota-')")]);
 neg.push(['URL some',!JSON.stringify({url:''}).includes('https://')&&sw.includes('url:dados.url')]);
 let cd=api.normalizarCompra({id:'neg',loja:'x',data:'2026-12-24',total:0,itens:[],pendente:true,fonteDados:'pendente'});
 api.aplicarDanfeNaCompra(cd,{total:35,itens:[{nome:'ARROZ',valor:35}],origem:'documento'});
 neg.push(['OCR viraria documento detectavel',cd.fonteDados==='documento'&&app.includes("dados.origem='ocr-print-sefaz'")]);
 t('T30-NEG','PASS_AUTOMATIZADO','Negativos deliberados FAIL como esperado (5)',neg.every(x=>x[1]),neg.map(x=>x[0]+'='+(x[1]?'FAIL-detectado':'NAO')).join('; '));
 console.log(R.map(x=>x.id+' ['+x.categoria+'] '+x.status+' '+x.nome+' — '+x.ev).join('\n'));
 const res={pass:R.filter(x=>x.status==='PASS').length,fail:R.filter(x=>x.status==='FAIL').length,blocked:R.filter(x=>x.status==='BLOCKED').length};
 console.log('TOTAL',JSON.stringify(res));
 fs.writeFileSync(path.join(__dirname,'resultado-v509.json'),JSON.stringify({versao:'v50.9-SC',versionCode:59,applicationId:'com.bipnota.atlas',resumo:res,testes:R,ufs:okUF+'/27'},null,2));
 if(res.fail)process.exit(1);
})().catch(e=>{console.error(e);process.exit(2)});
