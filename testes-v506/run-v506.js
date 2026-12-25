'use strict';
/* V50.6: PDF com QR em IMAGEM (sintetico identificado), consulta
   assistida (texto), armazenamento local declarado, jornada+CSV. */
const fs=require('fs'),path=require('path'),zlib=require('zlib');
const {criarAmbiente,criarLocalStorage}=require('../testes-v47/lib/env');
const F=require('../testes-v47/fixtures');
const pwa=path.join(__dirname,'../pwa/app');
const jsQR=require('../pwa/app/jsQR.min.js');
let R=[];const t=(id,n,ok,ev)=>R.push({id,nome:n,status:ok===null?'BLOCKED':ok?'PASS':'FAIL',ev:String(ev||'')});
// --- gerar matriz QR com a lib do proprio app (qrcode.min.js) ---
Object.defineProperty(global,'navigator',{value:{userAgent:'node'},configurable:true});global.window=global;global.CanvasRenderingContext2D=function(){};
const ctx={fillRect(){},strokeRect(){},clearRect(){}};
global.document={documentElement:{tagName:'html'},createElement:()=>({style:{},width:0,height:0,getContext:()=>ctx,toDataURL:()=>'data:'})};
(0,eval)(fs.readFileSync(path.join(pwa,'qrcode.min.js'),'utf8'));
function matrizQr(texto){
  const el={style:{},appendChild(){},title:'',innerHTML:''};
  const q=new QRCode(el,{text:texto,correctLevel:QRCode.CorrectLevel.M,width:256,height:256});
  return q._oQRCode;
}
function pixelsQr(texto,escala,margem){
  const m=matrizQr(texto),n=m.getModuleCount(),lado=(n+2*margem)*escala;
  const gray=new Uint8Array(lado*lado).fill(255);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(m.isDark(y,x))
    for(let dy=0;dy<escala;dy++)for(let dx=0;dx<escala;dx++)
      gray[((y+margem)*escala+dy)*lado+(x+margem)*escala+dx]=0;
  return {gray,lado};
}
function objImagem(id,w,h,cs,bpc,filtro,extra,dados){
  const cab=Buffer.from(id+' 0 obj\n<</Type /XObject /Subtype /Image /Width '+w+' /Height '+h+
    ' /ColorSpace /'+cs+' /BitsPerComponent '+bpc+(filtro?' /Filter /'+filtro:'')+extra+
    ' /Length '+dados.length+'>>\nstream\n');
  return Buffer.concat([cab,Buffer.from(dados),Buffer.from('\nendstream\nendobj\n')]);
}
function pdfCom(objs){ return Buffer.concat([Buffer.from('%PDF-1.4\n'),...objs,Buffer.from('%%EOF')]); }
const url='https://sat.sef.sc.gov.br/nfce/consulta?p='+F.CHAVE_FISCAL+'|2|1|1|HASH';
(async()=>{
  const ls=criarLocalStorage();const a=criarAmbiente(pwa,{localStorage:ls});
  Object.assign(a.sandbox,{DecompressionStream,Blob,Response,TextEncoder,TextDecoder});
  const api=a.sandbox.BipNotaPuro;
  // 1) QR imagem cinza 8bpc FlateDecode
  const p1=pixelsQr(url,6,4);
  const pdf1=pdfCom([objImagem(5,p1.lado,p1.lado,'DeviceGray',8,'FlateDecode','',zlib.deflateSync(Buffer.from(p1.gray)))]);
  fs.writeFileSync(path.join(__dirname,'fixture-pdf-qr-imagem-sintetico.pdf'),pdf1);
  let r=await api.extrairQrsDePdfBytes(new Uint8Array(pdf1),jsQR);
  t('V506-PDF-IMG-FLATE','PDF QR imagem cinza Flate -> chave',r.qrs.length===1&&r.qrs[0].chave===F.CHAVE_FISCAL&&r.qrs[0].oficial===false,'imagens='+r.imagens+' origem='+(r.qrs[0]||{}).origemEntrada);
  // 2) RGB sem filtro, baixa resolucao (escala 2)
  const p2=pixelsQr(url,2,4);const rgb=new Uint8Array(p2.lado*p2.lado*3);
  for(let i=0;i<p2.gray.length;i++){rgb[i*3]=rgb[i*3+1]=rgb[i*3+2]=p2.gray[i];}
  const pdf2=pdfCom([objImagem(5,p2.lado,p2.lado,'DeviceRGB',8,'','',rgb)]);
  r=await api.extrairQrsDePdfBytes(new Uint8Array(pdf2),jsQR);
  t('V506-PDF-IMG-RGB-BAIXA','PDF QR imagem RGB baixa resolucao sem filtro',r.qrs.length===1&&r.qrs[0].chave===F.CHAVE_FISCAL,'lado='+p2.lado);
  // 3) 1-bit packed
  const p3=pixelsQr(url,6,4);const bytesLinha3=Math.ceil(p3.lado/8);
  const bits=new Uint8Array(bytesLinha3*p3.lado);
  for(let y=0;y<p3.lado;y++)for(let x=0;x<p3.lado;x++)
    if(p3.gray[y*p3.lado+x]===255) bits[y*bytesLinha3+Math.floor(x/8)]|=1<<(7-(x%8));
  // largura multipla de 8 para nao desalinhar linhas no fixture
  const pdf3=pdfCom([objImagem(5,p3.lado,p3.lado,'DeviceGray',1,'FlateDecode','',zlib.deflateSync(Buffer.from(bits)))]);
  r=await api.extrairQrsDePdfBytes(new Uint8Array(pdf3),jsQR);
  t('V506-PDF-IMG-1BIT','PDF QR imagem 1-bit (linha alinhada)',r.qrs.length===1,'lado='+p3.lado+' qrs='+r.qrs.length);
  // 4) Predictor PNG (Paeth nao; usa filtro 1 Sub por linha)
  const p4=pixelsQr(url,6,4);const linhas=[];
  for(let y=0;y<p4.lado;y++){const linha=Buffer.alloc(1+p4.lado);linha[0]=1;
    for(let x=0;x<p4.lado;x++){const v=p4.gray[y*p4.lado+x],ant=x?p4.gray[y*p4.lado+x-1]:0;linha[1+x]=(v-ant)&255;}
    linhas.push(linha);}
  const pdf4=pdfCom([objImagem(5,p4.lado,p4.lado,'DeviceGray',8,'FlateDecode',
    ' /DecodeParms <</Predictor 12 /Colors 1 /Columns '+p4.lado+'>>',zlib.deflateSync(Buffer.concat(linhas)))]);
  r=await api.extrairQrsDePdfBytes(new Uint8Array(pdf4),jsQR);
  t('V506-PDF-PREDICTOR','PDF imagem Flate+Predictor PNG',r.qrs.length===1&&r.qrs[0].chave===F.CHAVE_FISCAL,'predictor12');
  // 5) multi-imagem: logo sem QR + QR (2 paginas simuladas)
  const logo=new Uint8Array(40*40).fill(200);
  const pdf5=pdfCom([objImagem(5,40,40,'DeviceGray',8,'FlateDecode','',zlib.deflateSync(Buffer.from(logo))),
                     objImagem(6,p1.lado,p1.lado,'DeviceGray',8,'FlateDecode','',zlib.deflateSync(Buffer.from(p1.gray)))]);
  r=await api.extrairQrsDePdfBytes(new Uint8Array(pdf5),jsQR);
  t('V506-PDF-MULTI','PDF varias imagens acha o QR',r.imagens===2&&r.qrs.length===1,'imagens='+r.imagens);
  // 6) sem QR / invalido nao inventa
  const pdf6=pdfCom([objImagem(5,40,40,'DeviceGray',8,'FlateDecode','',zlib.deflateSync(Buffer.from(logo)))]);
  r=await api.extrairQrsDePdfBytes(new Uint8Array(pdf6),jsQR);
  t('V506-PDF-SEMQR','PDF sem QR -> vazio',r.qrs.length===0,'qrs=0');
  r=await api.extrairQrsDePdfBytes(new TextEncoder().encode('nao e pdf'),jsQR);
  t('V506-PDF-INVALIDO','PDF invalido -> motivo',r.qrs.length===0&&r.motivo==='pdf_invalido',r.motivo);
  // 7) texto continua funcionando
  const pdf7=Buffer.from('%PDF-1.4\n1 0 obj<</Length 90>>stream\nBT ('+url+') Tj ET\nendstream endobj %%EOF');
  r=await api.extrairQrsDePdfBytes(new Uint8Array(pdf7),jsQR);
  t('V506-PDF-TEXTO','PDF texto -> QR (regressao v50.5)',r.qrs.length===1,'texto');
  // 8) consulta assistida + armazenamento: texto da interface honesto
  const appJs=fs.readFileSync(path.join(pwa,'app.js'),'utf8');
  const indexHtml=fs.readFileSync(path.join(pwa,'index.html'),'utf8');
  t('V506-ASSISTIDA','sem promessa consulta automatica',!appJs.includes('Tentar consulta automática')&&appJs.includes('consulta assistida'),'botao/aviso');
  t('V506-LOCAL','armazenamento local sem nuvem declarado',indexHtml.includes('sem sincronização em nuvem')||indexHtml.includes('não há sincronização'),'index');
  // 9) jornada sintetica + persistencia + CSV nao oficial
  let compra=api.normalizarCompra({id:'j506',loja:'Aguardando',data:'2026-12-24',total:0,itens:[],pendente:true,fonteDados:'pendente',chaveNfce:F.CHAVE_FISCAL,statusCaptura:'fiscal'});
  api.aplicarDanfeNaCompra(compra,Object.assign({},api.parseDanfeSefaz(F.danfeFiscal({})),{chave:F.CHAVE_FISCAL,origem:'teste-sintetico'}));
  compra=api.normalizarCompra(compra);
  a.api.estado.compras=[compra];a.api.salvar();
  const b=criarAmbiente(pwa,{localStorage:ls});const rec=b.api.estado.compras.find(x=>x.id==='j506');
  const csv=b.sandbox.BipNotaPuro.gerarCsvCompras([rec]);fs.writeFileSync(path.join(__dirname,'jornada-v506.csv'),csv);
  t('V506-JORNADA','jornada sintetica persiste, CSV nao oficial, fora saldo',
    !!rec&&rec.total===38.88&&rec.fonteDados==='teste'&&!api.compraConfirmada(rec)&&csv.includes('Documento de teste')&&!csv.includes('Confirmado por fonte oficial'),'csv aberto');
  t('V506-VERSAO','versao unica v50.6-SC',api.APP_VERSAO==='v50.6-SC',api.APP_VERSAO);
  t('V506-DCT','PDF QR JPEG/DCTDecode no aparelho',null,'codigo usa createImageBitmap do navegador; sem navegador neste ambiente');
  t('V506-REAL','QR real/Samsung/SEF oficial/PHP',null,'amostra real ausente; Samsung fisico; Cloudflare/certificado; sem php');
  console.log(R.map(x=>x.id+' '+x.status+' '+x.nome+' — '+x.ev).join('\n'));
  const res={pass:R.filter(x=>x.status==='PASS').length,fail:R.filter(x=>x.status==='FAIL').length,blocked:R.filter(x=>x.status==='BLOCKED').length};
  console.log('TOTAL',JSON.stringify(res));fs.writeFileSync(path.join(__dirname,'resultado-v506.json'),JSON.stringify({resumo:res,testes:R},null,2));
  if(res.fail)process.exit(1);
})().catch(e=>{console.error(e);process.exit(2);});
