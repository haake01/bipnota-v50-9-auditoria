'use strict';
/* Complemento pontual V50.6-SC: PDF vetorial com transformacoes,
   PDF sem QR, operadores/filtros nao suportados. Somente o que nao
   foi feito na rodada anterior; T01-T18 aprovados nao sao repetidos.
   Dados sinteticos identificados. Categorias A-F separadas. */
const fs=require('fs'),path=require('path');
const {criarAmbiente}=require('../testes-v47/lib/env');
const F=require('../testes-v47/fixtures');
const pwa=path.join(__dirname,'../pwa/app');
const jsQR=require('../pwa/app/jsQR.min.js');
const CLASS='A) Unitario/sintetico (Node/DOM simulado)';
const R=[];const t=(id,n,ok,ev)=>R.push({id,nome:n,categoria:CLASS,status:ok?'PASS':'FAIL',ev:String(ev||'')});
Object.defineProperty(global,'navigator',{value:{userAgent:'node'},configurable:true});global.window=global;global.CanvasRenderingContext2D=function(){};
const ctx={fillRect(){},strokeRect(){},clearRect(){}};
global.document={documentElement:{tagName:'html'},createElement:()=>({style:{},width:0,height:0,getContext:()=>ctx,toDataURL:()=>'data:'})};
(0,eval)(fs.readFileSync(path.join(pwa,'qrcode.min.js'),'utf8'));
function matrizQr(texto){const el={style:{},appendChild(){},title:'',innerHTML:''};
  return new QRCode(el,{text:texto,correctLevel:QRCode.CorrectLevel.M,width:256,height:256})._oQRCode;}
const url='https://sat.sef.sc.gov.br/nfce/consulta?p='+F.CHAVE_FISCAL+'|2|1|1|HASH';
function pdf(content,box){const dados=Buffer.from(content);
  const s=Buffer.concat([Buffer.from('4 0 obj\n<</Length '+dados.length+'>>\nstream\n'),dados,Buffer.from('\nendstream\nendobj\n')]);
  return Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj<</Type /Page /MediaBox ['+box+'] /Contents 4 0 R>>endobj\n'),s,Buffer.from('%%EOF')]);}
function conteudoQR(opts={}){const m=matrizQr(url),n=m.getModuleCount(),mod=6,margem=4,lado=(n+2*margem)*mod;
  let c=(opts.cor||'0 g')+'\n';
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(m.isDark(y,x)){const X=(x+margem)*mod,Y=lado-(y+margem+1)*mod;
    if(opts.poligono) c+=X+' '+Y+' m '+(X+mod)+' '+Y+' l '+(X+mod)+' '+(Y+mod)+' l '+X+' '+(Y+mod)+' l h f\n';
    else if(opts.stroke) c+=X+' '+Y+' '+mod+' '+mod+' re S\n';
    else c+=X+' '+Y+' '+mod+' '+mod+' re f\n';}
  return {c,lado};}
(async()=>{
  const a=criarAmbiente(pwa,{});Object.assign(a.sandbox,{DecompressionStream,Blob,Response,TextEncoder,TextDecoder});
  const api=a.sandbox.BipNotaPuro;
  const {c,lado}=conteudoQR();
  const ler=async(bytes)=>api.extrairQrsDePdfBytes(new Uint8Array(bytes),jsQR);
  const okQr=(r)=>r.qrs.length===1&&r.qrs[0].chave===F.CHAVE_FISCAL&&r.qrs[0].oficial===false;
  let r=await ler(pdf('q 1 0 0 1 100 50 cm\n'+c+'Q\n','0 0 '+(lado+200)+' '+(lado+100)));
  t('C01','PDF vetorial translacao cm',okQr(r),'origem='+(r.qrs[0]||{}).origemEntrada);
  const r05=await ler(pdf('q 0.5 0 0 0.5 20 20 cm\n'+c+'Q\n','0 0 '+lado+' '+lado));
  const r2=await ler(pdf('q 2 0 0 2 0 0 cm\n'+c+'Q\n','0 0 '+(lado*2)+' '+(lado*2)));
  t('C02','PDF vetorial escala cm 0.5 e 2',okQr(r05)&&okQr(r2),'0.5/2');
  const r90=await ler(pdf('q 0 1 -1 0 '+lado+' 0 cm\n'+c+'Q\n','0 0 '+lado+' '+lado));
  const r180=await ler(pdf('q -1 0 0 -1 '+lado+' '+lado+' cm\n'+c+'Q\n','0 0 '+lado+' '+lado));
  const r270=await ler(pdf('q 0 -1 1 0 0 '+lado+' cm\n'+c+'Q\n','0 0 '+lado+' '+lado));
  t('C03','PDF vetorial rotacao cm 90/180/270',okQr(r90)&&okQr(r180)&&okQr(r270),'90/180/270');
  r=await ler(pdf('q 1 0 0 1 50 50 cm q 0.8 0 0 0.8 0 0 cm\n'+c+'Q Q\n','0 0 '+(lado+100)+' '+(lado+100)));
  t('C04','PDF vetorial cm aninhado q/Q',okQr(r),'aninhado');
  const pol=conteudoQR({poligono:true,cor:'0 0 0 rg'});
  r=await ler(pdf(pol.c,'0 0 '+lado+' '+lado));
  t('C05','PDF vetorial poligono m/l/h + cor rg',okQr(r),'m/l/h rg');
  r=await ler(pdf('q 1 0 0.3 1 0 0 cm\n'+c+'Q\n','0 0 '+Math.round(lado*1.4)+' '+lado));
  t('C06','PDF vetorial inclinacao (skew) cm',okQr(r),'skew 0.3');
  const fixture45=pdf('q 0.7071 0.7071 -0.7071 0.7071 '+(lado*0.7071).toFixed(2)+' 0 cm\n'+c+'Q\n','0 0 '+Math.round(lado*1.5)+' '+Math.round(lado*1.5));
  fs.writeFileSync(path.join(__dirname,'fixture-pdf-qr-vetorial-rot45-sintetico.pdf'),fixture45);
  r=await ler(fixture45);
  t('C07','PDF vetorial rotacao 45 cm (preenchimento poligonal exato)',okQr(r),'rot45');
  r=await ler(pdf('0.9 g 10 10 100 100 re f BT (sem qr aqui) Tj ET','0 0 300 300'));
  t('C08','PDF sem QR nao inventa + motivo',r.qrs.length===0&&(r.motivos||[]).includes('qr_vetorial_nao_legivel_ou_ausente'),'motivos='+(r.motivos||[]).join(','));
  const lixo=Buffer.from('lixo nao lzw');
  const pdfLzw=Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj<</Type /Page /MediaBox [0 0 300 300]>>endobj\n4 0 obj\n<</Length '+lixo.length+' /Filter /LZWDecode>>\nstream\n'),lixo,Buffer.from('\nendstream\nendobj\n%%EOF')]);
  r=await ler(pdfLzw);
  t('C09','PDF filtro nao suportado LZWDecode: motivo especifico, sem inventar',
    r.qrs.length===0&&(r.motivos||[]).includes('filtro_nao_suportado_LZWDecode'),'motivos='+(r.motivos||[]).join(','));
  r=await ler(pdf('q /Fm1 Do Q','0 0 '+lado+' '+lado));
  t('C10','PDF Form XObject Do nao suportado: motivo especifico, sem inventar',
    r.qrs.length===0&&(r.motivos||[]).includes('operador_nao_suportado_Do_form_xobject'),'motivos='+(r.motivos||[]).join(','));
  r=await ler(pdf('q 0 0 200 200 re W n /Pattern cs /P1 scn 10 10 100 100 re f Q','0 0 300 300'));
  t('C11','PDF clipping/pattern/cor cs-scn nao suportado: motivo, sem inventar',
    r.qrs.length===0&&(r.motivos||[]).includes('operador_nao_suportado_clipping_shading_cor'),'motivos='+(r.motivos||[]).join(','));
  const st=conteudoQR({stroke:true});
  const rv=await api.extrairQrsVetoriaisPdfBytes(new Uint8Array(pdf('0 G 2 w\n'+st.c,'0 0 '+lado+' '+lado)),jsQR);
  t('C12','PDF QR so contorno (stroke): vetorial nao inventa',rv.qrs.length===0,'motivos='+(rv.motivos||[]).join(','));
  r=await ler(Buffer.from('nao pdf'));
  t('C13','PDF invalido nao inventa',r.qrs.length===0&&r.motivo==='pdf_invalido','motivo='+r.motivo);
  const leia=fs.readFileSync(path.join(__dirname,'../LEIA_PRIMEIRO.md'),'utf8');
  const cats=['A) Unitario/sintetico','B) PWA em navegador real','C) Android instalado','D) Camera fisica','E) NFC-e real','F) Consulta fiscal oficial'];
  t('C14','Categorias A-F separadas no LEIA_PRIMEIRO',cats.every(x=>leia.includes(x)),cats.join(' | '));
  console.log(R.map(x=>x.id+' '+x.status+' '+x.nome+' — '+x.ev).join('\n'));
  const pass=R.filter(x=>x.status==='PASS').length,fail=R.filter(x=>x.status==='FAIL').length;
  console.log('TOTAL',JSON.stringify({pass,fail}));
  const categorias={
    'A_unitario_sintetico':{status:fail?'FAIL':'PASS',pass,fail,nota:'Node/DOM simulado; sintetico nunca oficial; localStorage simulado nao prova Android real'},
    'B_pwa_navegador_real':{status:'NAO_EXECUTADO',pass:0,nota:'sem navegador real neste ambiente; parser vetorial resolveu transformacoes incl. rot45/skew, renderizador maduro alternativo nao foi necessario nem instalado'},
    'C_android_instalado':{status:'BLOCKED_EXTERNAL',itens:['APK instalado/executado no Samsung','JPEG/DCTDecode no aparelho']},
    'D_camera_fisica':{status:'BLOCKED_EXTERNAL',itens:['camera fisica Samsung']},
    'E_nfce_real':{status:'BLOCKED_EXTERNAL',itens:['NFC-e real de SC ausente']},
    'F_consulta_fiscal_oficial':{status:'BLOCKED_EXTERNAL',itens:['consulta oficial SEF-SC; fluxo e assistido, sem burlar Cloudflare/certificado']}};
  fs.writeFileSync(path.join(__dirname,'resultado-complemento.json'),
    JSON.stringify({versao:'v50.6-SC',versionCode:56,applicationId:'com.bipnota.atlas',resumo:{pass,fail},categorias,testes:R},null,2));
  if(fail)process.exit(1);
})().catch(e=>{console.error(e);process.exit(2);});
