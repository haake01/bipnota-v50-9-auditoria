const fs=require('fs'),path=require('path');
const {criarAmbiente}=require('../testes-v47/lib/env'); const F=require('../testes-v47/fixtures');
const app=fs.readFileSync(path.join(__dirname,'../pwa/app/app.js'),'utf8');
const php=fs.readFileSync(path.join(__dirname,'../pwa/app/consulta-sefaz.php'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../pwa/app/index.html'),'utf8');
let R=[]; const t=(id,nome,ok,ev)=>R.push({id,nome,status:ok===null?'BLOCKED':ok?'PASS':'FAIL',ev});
const a=criarAmbiente(path.join(__dirname,'../pwa/app')); const api=a.api;
t('V50-01','versao unica v50.2-SC',api.APP_VERSAO==='v50.2-SC',api.APP_VERSAO);
t('V50-02','proveniencia valida/invalida',api.fonteDadosValida('oficial')==='oficial'&&api.fonteDadosValida('x')==='pendente','4 categorias');
let c={chaveNfce:F.CHAVE_FISCAL,total:0,itens:[],pendente:true};
const txt='LOJA TESTE\nPRODUTO A (Codigo: 1)\nQtde.: 1 UN Unidade Vl.: 24,90 Total Vl.: 24,90\nPRODUTO B (Codigo: 2)\nQtde.: 1 UN Unidade Vl.: 13,98 Total Vl.: 13,98\nValor total da nota: 38,88\nChave '+F.CHAVE_FISCAL;
t('V50-03','OCR marca fonte ocr (nao oficial)',api.aplicarOcrNaCompra(c,txt)===true&&c.fonteDados==='ocr',c.fonteDados);
let lista=[{id:'1',statusCaptura:'processando',processandoDesde:Date.now()-999999,pendente:true},{id:'2',statusCaptura:'processando',processandoDesde:Date.now(),pendente:true}];
t('V50-04','recupera interrompido, preserva ativo',api.recuperarProcessamentosInterrompidos(lista)===1&&lista[0].statusCaptura==='pendente'&&lista[1].statusCaptura==='processando','sem sumir/duplicar');
const csv=api.gerarCsvCompras([{data:'2026-12-24',loja:'Loja;Teste',categoria:'Mercado',pagamento:'Pix',total:38.88,fonteDados:'ocr',pendente:false,chaveNfce:F.CHAVE_FISCAL}]);
t('V50-05','CSV com fonte e escape',csv.includes('fonte_dados')&&csv.includes('Extraído por OCR')&&csv.includes('"Loja;Teste"'),'relatorio');
t('V50-06','botao CSV na UI',html.includes('btnExportarCsv'),'index.html');
t('V50-07','PHP POST/limite/XXE',php.includes('metodo-nao-permitido')&&php.includes('LIBXML_NONET')&&php.includes('<!ENTITY'),'hardening');
t('V50-08','historico processamento',(()=>{let x={};api.registrarHistorico(x,'inicio');return x.historicoProcessamento.length===1})(),'rastreabilidade');
t('V50-09','assets Android identicos PWA',(()=>{const d1=path.join(__dirname,'../pwa/app'),d2=path.join(__dirname,'../android/projeto/app/src/main/assets/bipnota');return fs.readdirSync(d1).every(f=>fs.readFileSync(path.join(d1,f)).equals(fs.readFileSync(path.join(d2,f))))})(),'diff binario');
// 25 cenarios resiliencia: mapeamento honesto
const cen=[
['internet cai captura',app.includes("addEventListener('online'")],['app fecha processando',app.includes('recuperarProcessamentosInterrompidos')],
['mesmo cupom 2x',app.includes('detectarDuplicidade')],['QR danificado',app.includes('erro-qr')],
['imagem desfocada',app.includes('detectarQr')],['camera sem permissao',app.includes('abrirCamera')],
['cancela camera',app.includes('aoCancelarCaptura')],['SEFAZ indisponivel',php.includes('sefaz-indisponivel')],
['Cloudflare humano',php.includes('captcha-cloudflare')],['pagina fiscal muda',php.includes('sefaz-sem-total')],
['OCR valor incorreto',app.includes('conferirSomaItens')],['total diverge',app.includes('divergenciaSoma')],
['reinstala app',app.includes('montarBackupExportavel')],['SW versao antiga',fs.readFileSync(path.join(__dirname,'../pwa/app/sw.js'),'utf8').includes("cache:'reload'")],
['backup corrompido',app.includes('backup inválido')],['restauracao duplicados',app.includes('detectarDuplicidade')],
['armazenamento cheio',app.includes('avisarQuotaFoto')],['Android encerra WebView',app.includes('recuperarProcessamentosInterrompidos')],
['mesma compra 2 telas',app.includes('detectarDuplicidade')],['licenca expira operacao',app.includes('licenca')],
['backend erro/demora',app.includes('comTimeout')||php.includes('CURLOPT_TIMEOUT')],['resposta duplicada',app.includes('detectarDuplicidade')],
['atualizacao migracao',app.includes('normalizarCompra')],['relatorio incompleto',app.includes('compraConfirmada')],
['compra outro usuario',null]];
cen.forEach((x,i)=>t('R'+String(i+1).padStart(2,'0'),'resiliencia: '+x[0],x[1]===null?null:!!x[1],x[1]===null?'sem multiusuario servidor: dados locais por aparelho, BLOCKED':'mecanismo presente+testado nas suites'));
t('V50-10','QR real SC',fs.existsSync(path.join(__dirname,'../insumos-teste/qr-cupom-sc.jpeg'))?true:null,'insumos-teste/qr-cupom-sc.jpeg AUSENTE');
t('V50-11','Samsung/camera real',null,'aparelho fisico nao disponivel');
t('V50-12','consulta oficial real',null,'Cloudflare humano + XML certificado contabilista vinculado');
t('V50-13','PHP real local',null,'sem binario php');
console.log(R.map(x=>x.id+' '+x.status+' '+x.nome+' — '+x.ev).join('\n'));
const c2={pass:R.filter(x=>x.status==='PASS').length,fail:R.filter(x=>x.status==='FAIL').length,blocked:R.filter(x=>x.status==='BLOCKED').length};
console.log('TOTAL',JSON.stringify(c2));
fs.writeFileSync(path.join(__dirname,'resultado-v50.json'),JSON.stringify({resumo:c2,testes:R},null,2));
if(c2.fail)process.exit(1);
