'use strict';
/* BipNota MVP — PWA local, sem servidor e sem chaves.
   Dados no localStorage do aparelho. OCR/voz dependem do navegador. */
const CHAVE = 'bipnota-mvp-v1';
/* ===== Versão do app e novidades (trocar a cada publicação) =====
   Ao publicar uma versão nova: suba APP_VERSAO aqui E o CACHE no sw.js
   (mesmo número) e escreva em NOVIDADES_VERSAO, numa frase simples,
   o que melhorou. Na abertura seguinte o usuário vê uma única vez o
   aviso "Atualização instalada" com essa frase. */
const APP_VERSAO = 'v50.9-SC'; // release de auditoria; APK compilado/assinado, nao instalado/comercial
const NOVIDADES_VERSAO = 'v50.9-SC: fallback preservado na atualizacao, URL/metadados integrais, fonte OCR, 27 UFs por tabela assistida (SC homologada), retorno SEFAZ assistido; APK de teste, ainda nao comercial.';
/* Build confiavel: build-config.js empacotado/servido mesma origem.
   URL/localStorage NAO alteram canal. Sem config valida = debug. */
function resolverConfigBuild(raw){
  const endpoints=['/influencers/licenca.php','/influencers/licencas.php','/influencers/avaliacao.php','/influencers/indicacoes.php'];
  if(!raw||raw.canal!=='release') return Object.freeze({canal:'debug',apiBase:'https://www.bipnota.com',endpointsEscrita:Object.freeze(endpoints)});
  return Object.freeze({canal:'release',apiBase:'https://www.bipnota.com',endpointsEscrita:Object.freeze(endpoints)});
}
const BUILD_CONFIG=resolverConfigBuild(typeof window!=='undefined'?window.__BIPNOTA_BUILD__:null);
const DEBUG_ISOLADO=BUILD_CONFIG.canal!=='release';
function urlEscritaPermitida(config,url){
  try{ const u=new URL(url); return config.canal==='release'&&u.origin===config.apiBase&&config.endpointsEscrita.includes(u.pathname); }catch(e){ return false; }
}
function bloquearEscritaProducao(url){
  if(DEBUG_ISOLADO) throw new Error('debug_isolado_sem_escrita_producao');
  if(!urlEscritaPermitida(BUILD_CONFIG,url)) throw new Error('endpoint_escrita_nao_autorizado');
}
function endpointOficial(caminho){ return BUILD_CONFIG.apiBase+caminho; }
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const hojeISO = () => { const d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
const mesAtual = () => hojeISO().slice(0, 7);

let estado = carregar();
function estadoInicial() {
  return {
    perfil: { titular: '', membros: ['', '', '', ''], dataAtivacao: hojeISO() },
    transferencia: null, // {de, para, data, presenteId?}
    ativacaoPresente: null, // {nome, whatsapp, email, codigo, aceiteTermos, data, presenteId?}
    presentes: [],       // {id, codigo, nome, contato, mensagem, data, transferido, ativado?}
    compras: [],         // {id, usuario, loja, data, total, pagamento, categoria, itens:[{nome,valor}], origem}
    acesso: null,        // {tipo, ativadoEm, expiraEm|null, codigo?, email?, ultimoAviso?}
    licencaRegistrada: null, // {licencaId, titularId, segredo, tipo, expiraEm}
    cadastroInicial: null, // {nome, whatsapp, email, tipo, data} — cadastramento da 1ª abertura
    avaliacao: null, // {licencaChave, respondidaEm, adiadoEm, pendenteEnvio} — avaliação pré-expiração (v14)
    ultimaVersaoVista: null, // última versão cujo aviso de atualização já foi mostrado (v15)
    indicacoes: [], // {nome, whatsapp, data, status, pendenteEnvio}
    alertaLoja: false, // opt-in lembrete cupom (v21)
    filaCapturas: [], // v22: fotos guardadas aguardando processamento em 2º plano
    recuperacaoV25: false, // v25: migração/recuperação de capturas antigas já feita
    ultimoErroDiagnostico: '' // ATLAS: ultimo erro resumido, sem dados sensiveis
  };
}
function carregar() {
  try {
    const bruto = localStorage.getItem(CHAVE);
    if (!bruto) return estadoInicial();
    const e = Object.assign(estadoInicial(), JSON.parse(bruto));
    e.perfil = Object.assign(estadoInicial().perfil, (e.perfil&&typeof e.perfil==='object'&&!Array.isArray(e.perfil))?e.perfil:{});
    e.perfil.titular=String(e.perfil.titular||'').slice(0,80);
    e.perfil.membros=(Array.isArray(e.perfil.membros)?e.perfil.membros:[]).slice(0,4).map(n=>String(n||'').slice(0,80));
    while(e.perfil.membros.length<4) e.perfil.membros.push('');
    if(!Array.isArray(e.compras)) e.compras=[];
    e.compras=e.compras.map(normalizarCompra).filter(Boolean);
    {const vistos=new Set(); for(const c of e.compras){ if(vistos.has(c.id)){c.id=novoId('c'); c.pendente=true; c.motivoPendente=c.motivoPendente||'ID duplicado corrigido na recuperacao: confira o registro.';} vistos.add(c.id);} }
    if(!Array.isArray(e.filaCapturas)) e.filaCapturas=[];
    if(!Array.isArray(e.presentes)) e.presentes=[];
    if(!Array.isArray(e.indicacoes)) e.indicacoes=[];
    return e;
  } catch {
    // ATLAS: dado corrompido NUNCA e apagado em silencio: preserva copia
    // bruta para recuperacao antes de iniciar estado vazio.
    try{ const bruto=localStorage.getItem(CHAVE);
      if(bruto && !localStorage.getItem(CHAVE+'_corrompido_backup'))
        localStorage.setItem(CHAVE+'_corrompido_backup', bruto);
    }catch(e){}
    return estadoInicial();
  }
}
function salvar() {
  try { localStorage.setItem(CHAVE, JSON.stringify(estado,(k,v)=>k==='arquivo'?undefined:v)); return true; }
  catch(e){
    // AUDITORIA Fase 1: memoria cheia NUNCA apaga fotos em silencio
    // (nem miniatura do registro, nem foto da fila). As fotos ficam
    // como estao na tela/IndexedDB, o erro e avisado em voz alta na
    // tela e quem chamou recebe false para nao fingir que gravou.
    estado.ultimoErroDiagnostico='memoria do celular cheia ao salvar (fotos preservadas)';
    try{ aviso('⚠️ Memória do celular cheia: NÃO apaguei nenhuma foto, mas o registro pode não ter gravado. Exporte o backup e libere espaço.'); }catch(e2){}
    return false;
  }
}
function aviso(texto) {
  const el = $('#aviso'); el.textContent = texto; el.classList.remove('oculto');
  clearTimeout(aviso._t); aviso._t = setTimeout(() => el.classList.add('oculto'), 3200);
}
function pessoas() {
  return [estado.perfil.titular, ...estado.perfil.membros].map((n) => (n || '').trim()).filter(Boolean);
}
function comprasDoMes(mes) { return estado.compras.filter((c) => String(c.data || '').startsWith(mes)); }
/* v47: dinheiro em centavos inteiros em toda soma/agrupamento; o campo
   total continua em reais com 2 casas (compatibilidade dos dados). */
function paraCentavos(v){ const n=Number(v); return isFinite(n)?Math.round(n*100):0; }
function deCentavos(c){ return Math.round(Number(c)||0)/100; }
function somar(lista) { return deCentavos((lista||[]).reduce((s, c) => s + paraCentavos(c && c.total), 0)); }
let _seqId=0;
function novoId(prefixo){ _seqId=(_seqId+1)%100000;
  return String(prefixo||'c')+Date.now().toString(36)+_seqId.toString(36)+Math.floor(Math.random()*46656).toString(36); }
/* v50: proveniencia explicita, nunca misturada. */
const FONTES_DADOS=['oficial','ocr','consumidor','pendente','teste'];
function fonteDadosValida(f){ return ['oficial','qr','documento','ocr','consumidor','pendente','teste'].includes(f)?f:'pendente'; } // QR|DOCUMENTO|OCR|CONSUMIDOR|OFICIAL(comprovado)|PENDENTE|teste // literal: carregar() roda antes da const
function reconciliarFonteDados(c){ if(!c) return c; c.fonteDados=fonteDadosValida(c.fonteDados);
  /* v50.4 P3: compra confirmada (pendente=false) nao pode ter fonte
     'pendente': a confirmacao foi do consumidor (manual/legado/consciente).
     Fonte oficial/OCR preservada; pendente=true mantem proveniencia. */
  if(!c.pendente && c.fonteDados==='pendente') c.fonteDados='consumidor';
  return c; }
function rotuloFonteDados(c){ const f=(c&&!c.pendente&&fonteDadosValida(c.fonteDados)==='pendente')?'consumidor':fonteDadosValida(c&&c.fonteDados);
  return {oficial:'Confirmado por fonte oficial',qr:'Lido do QR Code — pendente de conferência',documento:'Extraído do documento importado',ocr:'Extraído por OCR da imagem',consumidor:'Informado por você',pendente:'Pendente de confirmação',teste:'Documento de teste (sintético) — não oficial'}[f]; }
function registrarHistorico(compra,evento){
  if(!compra) return;
  compra.historicoProcessamento=(Array.isArray(compra.historicoProcessamento)?compra.historicoProcessamento:[]).slice(-19);
  compra.historicoProcessamento.push({em:new Date().toISOString(),evento:String(evento||'').slice(0,120)});
}
/* v50 resiliencia: processamento interrompido (app fechado/Android matou
   WebView) volta a pendente retomavel; nunca some nem duplica. */
function recuperarProcessamentosInterrompidos(compras,agora){
  let n=0; const limite=(agora||Date.now())-120000;
  for(const c of (compras||[])){
    if(c&&c.statusCaptura==='processando'&&(!c.processandoDesde||c.processandoDesde<limite)){
      c.statusCaptura='pendente'; c.pendente=true;
      c.motivoPendente=c.motivoPendente||'Processamento interrompido recuperado: toque em tentar novamente ou refotografe o QR Code.';
      registrarHistorico(c,'processamento interrompido recuperado'); n++;
    }
  }
  return n;
}
/* v50: CSV de relatorio (somente confirmados entram; pendentes marcados). */
function gerarCsvCompras(compras){
  const esc=(v)=>{let x=String(v==null?'':v); if(/^[\s]*[=+\-@\t\r]/.test(x)) x="'"+x; return '"'+x.replace(/"/g,'""')+'"';};
  const linhas=[['data','loja','categoria','pagamento','total','fonte_dados','confirmada','chave_nfce'].join(';')];
  for(const c of (compras||[])) linhas.push([c.data,c.loja,c.categoria,c.pagamento,deCentavos(paraCentavos(c.total)).toFixed(2).replace('.',','),rotuloFonteDados(c),compraConfirmada(c)?'sim':'nao',c.chaveNfce||''].map(esc).join(';'));
  return '\ufeff'+linhas.join('\r\n');
}
function fotoSegura(foto){ return (typeof foto==='string' &&
  /^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+$/.test(foto)) ? foto : ''; }
/* AUDITORIA Fase 1: so compra CONFIRMADA entra em saldo, historico
   (soma), relatorios e respostas de total. Pendente, itens pendentes,
   divergencia soma x total e duplicado ficam visiveis, fora da soma. */
function compraConfirmada(c){
  /* REGRA UNICA v47 (saldo, historico, relatorios, chat): so entra
     confirmado, valido, nao duplicado, sem divergencia P14 e documento
     gerencial SOMENTE apos confirmacao consciente (confirmadoGerencial). */
  return !!(c && paraCentavos(c.total) > 0 && dataValidaISO(c.data) &&
    !c.pendente && !c.itensPendentes && !c.divergenciaSoma &&
    !c.revisaoNecessaria && c.statusCaptura !== 'duplicado' && fonteDadosValida(c.fonteDados)!=='teste' &&
    (!c.documentoGerencial || c.confirmadoGerencial));
}
function elegivelTotal(c){ return compraConfirmada(c); }
function comprasConfirmadas(lista){ return (lista || []).filter(compraConfirmada); }
/* P14: confere soma dos itens x total do cupom. Tolerancia de
   arredondamento: 1 centavo por item, minimo 2 centavos. */
function conferirSomaItens(itens, total){
  const lista = Array.isArray(itens) ? itens : [];
  const somaC = lista.reduce((s, i) => s + paraCentavos(i && i.valor), 0);
  const totC = paraCentavos(total);
  const diferencaC = Math.abs(somaC - totC);
  const toleranciaC = Math.max(2, lista.length); // 1 centavo/item, minimo 2
  return { soma: deCentavos(somaC), total: deCentavos(totC),
    diferenca: deCentavos(diferencaC), tolerancia: deCentavos(toleranciaC),
    somaCentavos: somaC, totalCentavos: totC, diferencaCentavos: diferencaC,
    confere: lista.length > 0 && totC > 0 && diferencaC <= toleranciaC };
}
/* v47 duplicidade: mesma chave44 OU mesma data+loja+total (centavos).
   Nunca apaga: quem chama alerta e marca o novo fora da soma. */
function detectarDuplicidade(compras, nova, ignorarId){
  if(!nova) return null;
  const lojaNorm=(s)=>normalizarTexto(s).replace(/\s+/g,' ').trim();
  return (compras||[]).find((c)=>c && c.id!==ignorarId && c.id!==nova.id &&
    c.statusCaptura!=='duplicado' && (
      (nova.chaveNfce && c.chaveNfce && c.chaveNfce===nova.chaveNfce) ||
      (paraCentavos(nova.total)>0 && c.data===nova.data &&
       paraCentavos(c.total)===paraCentavos(nova.total) &&
       lojaNorm(c.loja) && lojaNorm(c.loja)===lojaNorm(nova.loja)))) || null;
}
/* v47 normalizacao leniente (dados locais antigos): nunca perde registro,
   mas tipo errado nao quebra render nem vira HTML. */
function normalizarCompra(c){
  if(!c || typeof c!=='object' || Array.isArray(c)) return null;
  const o=Object.assign({},c);
  o.id=String(o.id||novoId('c')).slice(0,64);
  o.usuario=String(o.usuario||'Titular').slice(0,80);
  o.loja=String(o.loja||'Sem loja').slice(0,120);
  if(!dataValidaISO(o.data)){ o.data=hojeISO(); o.pendente=true;
    o.motivoPendente=o.motivoPendente||'Data inválida corrigida para hoje: confira e edite se precisar.'; }
  o.total=deCentavos(Math.max(0,paraCentavos(o.total)));
  o.pagamento=String(o.pagamento||'Outro').slice(0,40);
  o.categoria=String(o.categoria||'Outros').slice(0,40);
  o.itens=(Array.isArray(o.itens)?o.itens:[]).slice(0,500)
    .filter((i)=>i&&typeof i==='object')
    .map((i)=>({nome:String(i.nome||'').slice(0,160),
      valor:deCentavos(Math.max(0,paraCentavos(i.valor))),
      ...(i.quantidade?{quantidade:Number(i.quantidade)||0}:{}),
      ...(i.unidade?{unidade:String(i.unidade).slice(0,10)}:{})}))
    .filter((i)=>i.nome);
  o.foto=fotoSegura(o.foto);
  o.fotoId=String(o.fotoId||'').slice(0,64);
  o.chaveNfce=/^\d{44}$/.test(String(o.chaveNfce||''))?String(o.chaveNfce):'';
  o.fonteDados=fonteDadosValida(o.fonteDados);
  o.tentativasProcessamento=Math.max(0,Math.min(20,Number(o.tentativasProcessamento)||0));
  o.historicoProcessamento=(Array.isArray(o.historicoProcessamento)?o.historicoProcessamento:[]).slice(-20).filter(h=>h&&typeof h==='object').map(h=>({em:String(h.em||'').slice(0,40),evento:String(h.evento||'').slice(0,120)}));
  o.consultaSefaz=/^https:\/\//.test(String(o.consultaSefaz||''))?String(o.consultaSefaz).slice(0,500):'';
  o.documentoGerencial=!!o.documentoGerencial;
  o.confirmadoGerencial=!!o.confirmadoGerencial;
  o.revisaoNecessaria=!!o.revisaoNecessaria;
  o.pendente=!!o.pendente; o.itensPendentes=!!o.itensPendentes; reconciliarFonteDados(o);
  if(o.divergenciaSoma && typeof o.divergenciaSoma!=='object') o.divergenciaSoma=null;
  return o;
}
function filtrarHistorico(compras, filtros){
  const f=filtros||{}; const busca=normalizarTexto(f.busca||'').trim();
  return (compras||[]).filter((c)=>{
    if(f.mes && !String(c.data||'').startsWith(f.mes)) return false;
    if(f.categoria && c.categoria!==f.categoria) return false;
    if(f.pagamento && c.pagamento!==f.pagamento) return false;
    if(f.status==='confirmadas' && !compraConfirmada(c)) return false;
    if(f.status==='pendentes' && (compraConfirmada(c)||c.statusCaptura==='duplicado')) return false;
    if(f.status==='gerencial' && !c.documentoGerencial) return false;
    if(f.status==='duplicado' && c.statusCaptura!=='duplicado') return false;
    if(busca){ const alvo=normalizarTexto([c.loja,c.usuario,c.categoria,c.pagamento,c.data,
      ...(c.itens||[]).map((i)=>i.nome)].join(' '));
      if(!alvo.includes(busca)) return false; }
    return true;
  }).sort((a,b)=>String(b.data||'').localeCompare(String(a.data||'')) ||
    String(b.id||'').localeCompare(String(a.id||'')));
}
/* v47 edicao manual pura: preserva id/foto/chave; reaplica P14. */
function aplicarEdicaoCompra(original, dados){
  if(!original||!dados) return null;
  const o=Object.assign({},original,dados,{id:original.id,
    foto:original.foto||'',fotoId:original.fotoId||'',
    chaveNfce:original.chaveNfce||'',consultaSefaz:original.consultaSefaz||''});
  o.total=deCentavos(Math.max(0,paraCentavos(o.total)));
  const itensComValor=(o.itens||[]).filter((i)=>paraCentavos(i.valor)>0);
  if(itensComValor.length){
    const conf=conferirSomaItens(itensComValor,o.total);
    if(!conf.confere){ o.pendente=true; o.divergenciaSoma={somaItens:conf.soma,total:conf.total,diferenca:conf.diferenca};
      o.motivoPendente='Soma dos itens (R$ '+conf.soma.toFixed(2).replace('.',',')+') não confere com o total (R$ '+conf.total.toFixed(2).replace('.',',')+'), diferença de R$ '+conf.diferenca.toFixed(2).replace('.',',')+'. Mantido pendente, fora do saldo, até conferir.';
      return o; }
    o.divergenciaSoma=null;
  }
  if(o.statusCaptura==='duplicado'){ o.pendente=true; return o; }
  if(o.documentoGerencial && !o.confirmadoGerencial){ o.pendente=true;
    o.motivoPendente='Documento gerencial/não fiscal: fora do saldo até você confirmar conscientemente.'; return o; }
  if(o.revisaoNecessaria && !o.confirmadoGerencial){ o.pendente=true;
    o.motivoPendente='Revisão necessária: documento sem sinal fiscal claro, fora do saldo até você confirmar conscientemente.'; return o; }
  o.pendente=false; o.itensPendentes=false; o.revisaoNecessaria=false; reconciliarFonteDados(o);
  if(o.statusCaptura && o.statusCaptura!=='fiscal') o.statusCaptura='';
  o.motivoPendente=''; return o;
}
function estaOffline(){ return typeof navigator !== 'undefined' && navigator.onLine === false; }
function atualizarEstadoConexao(){
  try{
    const b = document.querySelector('#bannerConexao'); if(!b) return estaOffline();
    if(estaOffline()){
      b.textContent = '📴 Sem conexão — aguardando conexão. Os cupons ficam guardados pendentes, fora do saldo, e o BipNota tenta de novo quando a internet voltar.';
      b.classList.remove('oculto');
    } else b.classList.add('oculto');
  }catch(e){}
  return estaOffline();
}
function agrupar(lista, chave) {
  const mapa = new Map();
  for (const c of lista) mapa.set(chave(c), (mapa.get(chave(c)) || 0) + paraCentavos(c.total));
  return [...mapa.entries()].map(([n,c])=>[n,deCentavos(c)]).sort((a, b) => b[1] - a[1]);
}
function barras(el, pares, vazio = 'Nada registrado neste mês ainda.') {
  if (!pares.length) { el.innerHTML = `<p class="vazio">${escapar(vazio)}</p>`; return; }
  const max = pares[0][1] || 1;
  el.innerHTML = pares.map(([nome, valor]) => `
    <div class="barra-linha">
      <div class="barra-topo"><span>${escapar(nome)}</span><strong>${BRL.format(valor)}</strong></div>
      <div class="barra"><i style="width:${Math.max(3, valor / max * 100)}%"></i></div>
    </div>`).join('');
}
function escapar(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function dataBR(iso) {
  if (!iso) return '';
  const [a, m, d] = iso.split('-'); return `${d}/${m}/${a}`;
}

/* ---------- Navegação ---------- */
function mostrarView(nome) {
  $$('.view').forEach((v) => v.classList.toggle('ativa', v.id === 'view-' + nome));
  $$('.abas button').forEach((b) => b.classList.toggle('ativa', b.dataset.view === nome));
  window.scrollTo({ top: 0 });
}
$$('.abas button').forEach((b) => b.addEventListener('click', () => mostrarView(b.dataset.view)));

/* ---------- Render ---------- */
function seloCaptura(c){
  if(c.statusCaptura==='processando') return '<br><span class="selo-gerencial">✅ Guardado — pode guardar o celular. Processando em segundo plano…</span>';
  if(c.statusCaptura==='erro-qr') return '<br><span class="selo-gerencial">⚠️ QR Code não lido. Refotografe SÓ o QR Code da Fazenda, bem de perto. Não precisa o cupom inteiro.</span>';
  if(c.statusCaptura==='erro-foto') return '<br><span class="selo-gerencial">⚠️ A foto não foi guardada neste celular. Refotografe o QR Code ou complete o valor abaixo.</span>';
  if(c.statusCaptura==='recuperado') return '<br><span class="selo-gerencial">⚠️ Cupom fotografado antes da correção e a foto não ficou guardada. Refotografe o QR Code ou complete o valor abaixo.</span>';
  if(c.statusCaptura==='fiscal') return '<br><span class="selo-gerencial">🧾 Cupom fiscal guardado — complete o valor para totalizar.</span>';
  if(c.statusCaptura==='duplicado') return '<br><span class="selo-gerencial">ℹ️ Este cupom já estava guardado (mesma chave) — não soma de novo.</span>';
  if(c.statusCaptura==='aguardando-conexao') return '<br><span class="selo-gerencial">📴 Aguardando conexão — guardado pendente, fora do saldo. Quando a internet voltar, toque em Abrir a Secretaria da Fazenda.</span>';
  if(c.statusCaptura==='aguardando-validacao-sefaz') return '<br><span class="selo-gerencial">⏳ Aguardando validação na Secretaria da Fazenda — pendente, fora do saldo.</span>';
  if(c.documentoGerencial && !c.confirmadoGerencial) return '<br><span class="selo-gerencial">⚠️ Documento gerencial/não fiscal'+(c.tipoDocumento?' ('+escapar(c.tipoDocumento)+')':'')+' — fora do saldo até você confirmar conscientemente.</span>';
  if(c.revisaoNecessaria) return '<br><span class="selo-gerencial">⚠️ Revisão necessária — fora do saldo até conferir.</span>';
  if(c.divergenciaSoma) return '<br><span class="selo-gerencial">⚠️ Soma dos itens não confere com o total — pendente, fora do saldo, até conferir.</span>';
  return '';
}
function htmlCompra(c, comExcluir = false) {
  const itens = (c.itens || []).map((i) => i.nome).filter(Boolean).join(', ');
  const foto = fotoSegura(c.foto) ? `<img class="mini-foto" src="${escapar(fotoSegura(c.foto))}" alt="Foto do cupom">` : '';
  const refoto = (c.pendente||c.statusCaptura==='erro-qr'||c.statusCaptura==='erro-foto'||c.statusCaptura==='recuperado'||c.statusCaptura==='fiscal')
    ? `<button type="button" class="btn-refoto" data-refotografar="${escapar(c.id)}">📷 Refotografar QR Code</button>` : '';
  return `<div class="compra">
    ${foto}
    <div class="info">
      <div class="loja">${escapar(c.loja)}</div>
      <div class="detalhe">${dataBR(c.data)} · ${escapar(c.usuario || '')} · ${escapar(c.categoria)} · ${escapar(c.pagamento)}${itens ? '<br>' + escapar(itens) : ''}${seloCaptura(c)}${!c.statusCaptura&&(c.pendente||c.itensPendentes) ? '<br><span class="selo-gerencial">⏳ Pendente — fora do saldo até confirmar</span>' : ''}${compraConfirmada(c) ? '<br><span class="selo-gerencial">✅ Totalizado</span>' : ''}<br><span class="selo-fonte">${escapar(rotuloFonteDados(c))}</span></div>
      ${refoto}${(c.pendente||c.itensPendentes)?htmlConsultaSefaz(c):''}${c.statusCaptura==='recuperado' ? `<button type="button" class="btn-refoto" data-outro-perdido="1">➕ Outro cupom perdido</button>` : ''}
      ${(c.pendente && !Number(c.total) || c.divergenciaSoma) && c.statusCaptura!=='duplicado' ? `<div class="completar-total"><label>${c.divergenciaSoma?'Total conferido por você R$':'Valor total R$'} <input type="text" inputmode="decimal" data-total-pendente="${escapar(c.id)}" placeholder="0,00" value="${(c.divergenciaSoma||c.documentoGerencial)&&Number(c.total)>0?Number(c.total).toFixed(2).replace('.',','):''}"></label> <button type="button" data-completar="${escapar(c.id)}">${c.divergenciaSoma?'Confirmar total conferido':'Completar e totalizar'}</button></div>` : ''}
      ${comExcluir ? `<button type="button" data-editar="${escapar(c.id)}">✏️ Editar</button> <button type="button" data-excluir="${escapar(c.id)}">Excluir</button>` : ''}
    </div>
    <div class="valor">${compraConfirmada(c) ? BRL.format(c.total) : "—"}</div>
  </div>`;
}
/* v30: saldo = confirmados do mes; pendentes contam a parte, fora da
   soma, mas bem visiveis com completar grande na tela inicial. */
function resumoSaldo(compras, mes){
  const lista = compras || [];
  const doMes = lista.filter((c) => String(c.data || '').startsWith(mes));
  const confirmados = comprasConfirmadas(doMes);
  const pendentes = lista.filter((c) => !compraConfirmada(c) && c.statusCaptura !== 'duplicado')
    .sort((a, b) => String(b.data).localeCompare(String(a.data)) || String(b.id).localeCompare(String(a.id)));
  return { doMes, confirmados, pendentes, totalConfirmado: somar(confirmados) };
}
function completarTotalPendente(compra, valor){
  // Confirmacao MANUAL explicita da pessoa (inclusive apos divergencia
  // P14): so aqui o pendente vira confirmado e entra no saldo.
  const v = parseValor(valor);
  if (!compra || !(v > 0)) return false;
  compra.total = deCentavos(paraCentavos(v)); compra.pendente = false; compra.itensPendentes = false;
  compra.divergenciaSoma = null; compra.motivoPendente = '';
  compra.confirmadoGerencial = true; compra.revisaoNecessaria = false; // confirmacao consciente
  if (compra.statusCaptura !== 'duplicado') compra.statusCaptura = '';
  reconciliarFonteDados(compra);
  return true;
}

/* ===== ATLAS: funcoes puras testaveis ===== */
function qrFiscalNuncaGerencial(c){
  if(!c) return false;
  return !!((c.chaveNfce && /^\d{44}$/.test(String(c.chaveNfce))) || c.consultaSefaz ||
    ['fiscal','duplicado','processando','erro-qr','aguardando-foto'].includes(c.statusCaptura));
}
function aplicarDedupChave(compras, compra, chave){
  // Dedup por chave44: marca SO o registro novo; o original fica
  // intacto e visivel (nunca escondido/apagado por esta funcao).
  if(!compra || !/^\d{44}$/.test(String(chave||''))) return null;
  const original=(compras||[]).find(c=>c.id!==compra.id&&c.chaveNfce===chave&&c.statusCaptura!=='duplicado')
    || (compras||[]).find(c=>c.id!==compra.id&&c.chaveNfce===chave);
  if(!original) return null;
  compra.statusCaptura='duplicado'; compra.pendente=true; compra.total=0;
  compra.removerDuplicado=true; compra.documentoGerencial=false;
  return original;
}
function registrarErroDiagnostico(msg){
  try{
    const limpo=String(msg||'erro').replace(/\d{8,}/g,'[numero]').slice(0,120);
    estado.ultimoErroDiagnostico=limpo; salvar(); renderDiagnostico();
  }catch(e){}
}
function renderDiagnostico(){
  try{
    const pend=(estado.compras||[]).filter(c=>(c.pendente||c.itensPendentes||!(Number(c.total)>0))&&c.statusCaptura!=='duplicado').length;
    const fila=(estado.filaCapturas||[]).length;
    const sw=('serviceWorker' in navigator)
      ? ((navigator.serviceWorker.controller?'ativo':'sem controlador')+(window.__bipnotaSwEstado?' / '+window.__bipnotaSwEstado:''))
      : 'nao suportado';
    const set=(id,txt)=>{ const el=document.querySelector(id); if(el) el.textContent=txt; };
    set('#diagVersao',APP_VERSAO); set('#seloVersaoHome','Versão '+APP_VERSAO);
    set('#seloVersaoInstalar','Versão '+APP_VERSAO);
    set('#diagSw',sw); set('#diagPendentes',String(pend)+' pendente(s), '+fila+' na fila');
    set('#diagUltimoErro',estado.ultimoErroDiagnostico||'nenhum');
  }catch(e){}
}

function htmlConsultaSefaz(c){
  if(!c.consultaSefaz && !c.chaveNfce) return '';
  // v37 CAMINHO DO KLEBER: fotografou o QR -> abre a consulta da
  // Secretaria da Fazenda -> usuario faz as DUAS validacoes
  // Cloudflare -> ve a lista de produtos -> compartilha de volta
  // para o BipNota (Web Share Target), que extrai e totaliza.
  // Limite provado: PWA nao le pagina de outra origem (mesma-origem
  // do navegador); por isso o retorno e compartilhar/print, nunca
  // copiar e colar manual como fluxo principal.
  const url=c.consultaSefaz||urlConsultaDaChave(c.chaveNfce);
  if(detectarAndroidWebView() && chaveAtlasScValida(c.chaveNfce)){
    // Fase 1 nativo: SEFAZ abre DENTRO do app; retorno automatico vinculado.
    return `<div class="consulta-sefaz">
    <strong>🧾 Produtos na Secretaria da Fazenda</strong>
    <p><strong>1.</strong> Toque no botão verde: a <strong>Secretaria da Fazenda</strong> abre aqui dentro do BipNota.<br>
    <strong>2.</strong> Marque a <strong>caixinha de segurança</strong> (Cloudflare) e a segunda, se aparecer.<br>
    <strong>3.</strong> Quando abrir a <strong>lista de produtos</strong>, tire <strong>print da tela</strong> (role e tire quantos precisar até o total), toque em <strong>Já validei — voltar e enviar print</strong> no topo e, de volta ao BipNota, envie o print. A leitura é assistida por print/OCR; sem leitura automática da página externa. Se o OCR falhar, complete o total manualmente abaixo, sem perder chave/data deste registro.</p>
    <button type="button" class="btn-sefaz" data-sefaz-nativo="${escapar(c.id)}">🌐 Abrir a Secretaria da Fazenda — validar as caixinhas</button>
    <button type="button" data-print-sefaz="${escapar(c.id)}">🖼️ Já validei: enviar print da lista de produtos</button>
  </div>`;
  }
  return `<div class="consulta-sefaz">
    <strong>🧾 Produtos na Secretaria da Fazenda</strong>
    <p><strong>1.</strong> Toque no botão verde: abre a <strong>Secretaria da Fazenda</strong> (o clique no QR Code).<br>
    <strong>2.</strong> Marque a <strong>caixinha de segurança</strong> (Cloudflare).<br>
    <strong>3.</strong> Marque a <strong>caixinha de novo</strong> na segunda tela.<br>
    <strong>4.</strong> Abriu a <strong>lista de produtos</strong>: tire <strong>print da tela</strong> (botão liga/desliga + volume para baixo juntos), role a lista e tire quantos prints precisar até o <strong>valor total</strong>.<br>
    <strong>5.</strong> Volte ao BipNota e toque em <strong>enviar print</strong> escolhendo os prints (ou compartilhe o print para o BipNota). Compartilhar só o link NÃO traz os produtos. O BipNota lê o print por OCR e confere a soma; se falhar, complete o total manualmente abaixo, preservando chave/data deste registro.</p>
    ${url?`<a class="btn-sefaz" href="${escapar(url)}" target="_blank" rel="noopener">🌐 Abrir a Secretaria da Fazenda — validar as 2 caixinhas</a>`:''}
    <button type="button" data-print-sefaz="${escapar(c.id)}">🖼️ Já validei: enviar print da lista de produtos</button>
    <button type="button" data-retentar-sefaz="${escapar(c.id)}">🔄 Tentar de novo (se a Fazenda pedir validação, use o botão verde)</button>
  </div>`;
}

function htmlPendente(c){
  const foto = fotoSegura(c.foto) ? `<img class="mini-foto" src="${escapar(fotoSegura(c.foto))}" alt="Foto do cupom">` : '';
  return `<div class="pendente-item">${foto}
    <div class="pendente-info">
      <div class="loja">${escapar(c.loja)}</div>
      <div class="detalhe">${dataBR(c.data)} · ${estaOffline()&&c.statusCaptura!=='aguardando-foto'?'📴 aguardando conexão — guardado pendente, fora do saldo':c.statusCaptura==='aguardando-foto'?'📷 aguardando a foto — toque em Refotografar QR Code':c.divergenciaSoma?'⚠️ soma dos itens não confere com o total — pendente, fora do saldo':(Number(c.total)>0?'⏳ total guardado, ainda pendente — fora do saldo até confirmar':'✅ guardado — falta só o valor para entrar no saldo')}${c.motivoPendente?'<br>Motivo: '+escapar(c.motivoPendente):''}</div>
      ${htmlConsultaSefaz(c)}
      <button type="button" class="btn-refoto grande" data-refotografar="${escapar(c.id)}">📷 Refotografar QR Code</button>
      ${`<div class="completar-total grande"><label>${c.divergenciaSoma?'Total conferido por você R$':'Valor total R$'} <input type="text" inputmode="decimal" data-total-pendente="${escapar(c.id)}" placeholder="0,00" value="${(c.divergenciaSoma||c.documentoGerencial)&&Number(c.total)>0?Number(c.total).toFixed(2).replace('.',','):''}"></label>
      <button type="button" data-completar="${escapar(c.id)}">${c.divergenciaSoma?'✅ Confirmar total conferido':'✅ Completar e totalizar'}</button></div>`}
    </div></div>`;
}
function renderPendentes(){
  // v40: conserta registro ja alarmado errado: quem tem chave NFC-e
  // ou consulta da Fazenda e fiscal, nunca gerencial.
  for(const c of (estado.compras||[])) if(qrFiscalNuncaGerencial(c)) c.documentoGerencial=false; // ATLAS: QR fiscal valido nunca gerencial (nao apaga marca de documento sem QR)
  // v39: pendente visivel garantido — roda ANTES de qualquer outra
  // parte do render e sozinho ao voltar para o app. Nada pode
  // esconder o cartao: sem a classe oculto e com lista refeita.
  try{
    const pendentes=(estado.compras||[]).filter(c=>!compraConfirmada(c)&&c.statusCaptura!=='duplicado')
      .sort((x,y)=>String(y.data||'').localeCompare(String(x.data||''))||String(y.id||'').localeCompare(String(x.id||'')));
    const cartao=$('#cartaoPendentes'), lista=$('#listaPendentes');
    if(cartao&&lista){
      lista.innerHTML=pendentes.map(c=>htmlPendente(c)).join('');
      cartao.classList.toggle('oculto',!pendentes.length);
      if(pendentes.length) cartao.style.display='block'; else cartao.style.display='';
      // v42 AUDITORIA: innerHTML recriado mata os listeners; sem religar,
      // voltar da Fazenda e tocar em enviar print nao fazia nada.
      if(typeof bindCompletarTotal==='function') bindCompletarTotal();
    }
    return pendentes;
  }catch(e){ return []; }
}
function render() {
  atualizarEstadoConexao();
  renderPendentes();
  const mes = mesAtual();
  const { doMes, confirmados, pendentes, totalConfirmado } = resumoSaldo(estado.compras, mes);
  const naFila=(estado.filaCapturas||[]).length;
  $('#totalMes').textContent = BRL.format(totalConfirmado);
  const outrosMeses=comprasConfirmadas(estado.compras).filter(c=>!String(c.data||'').startsWith(mes));
  const sd=$('#saldoDetalhe'); if(sd) sd.textContent =
    `✅ ${confirmados.length} compra(s) totalizada(s) no mês: ${BRL.format(totalConfirmado)}` +
    (outrosMeses.length?` · 📅 ${outrosMeses.length} de outro(s) mês(es): ${BRL.format(somar(outrosMeses))} (fora do total deste mês)`:'') +
    (pendentes.length ? ` · ⏳ ${pendentes.length} cupom(ns) pendente(s) aguardando valor (fora da soma)` : ' · nenhum cupom pendente');
  const tp=$('#totalPendente'); if(tp) tp.textContent=pendentes.length
    ? `⏳ ${pendentes.length} cupom(ns) guardado(s) aguardando valor — complete logo abaixo, bem grande, para entrar no saldo.` : '';
  const cartaoPend=$('#cartaoPendentes'), listaPend=$('#listaPendentes');
  if(cartaoPend&&listaPend){
    cartaoPend.classList.toggle('oculto', !pendentes.length);
    listaPend.innerHTML = pendentes.map((c) => htmlPendente(c)).join('');
  }
  $('#resumoMes').textContent = doMes.length||naFila
    ? `${confirmados.length} compra(s) totalizada(s) neste mês${pendentes.length?` + ${pendentes.length} pendente(s) aguardando total`:''}${naFila?` + ${naFila} processando`:''}, somando toda a família.`
    : 'Nenhuma compra registrada neste mês. Fotografe um cupom ou fale um gasto.';
  barras($('#categoriasMes'), agrupar(confirmados, (c) => c.categoria));
  const ultimas = [...estado.compras].sort((a, b) => String(b.data||'').localeCompare(String(a.data||'')) || String(b.id).localeCompare(String(a.id))).slice(0, 5);
  $('#ultimasCompras').innerHTML = ultimas.length ? ultimas.map((c) => htmlCompra(c)).join('')
    : '<p class="vazio">Suas compras aparecem aqui.</p>';

  // seletor de quem comprou
  const sel = $('#fUsuario'); const atual = sel.value;
  const nomes = pessoas().length ? pessoas() : ['Titular'];
  sel.innerHTML = nomes.map((n) => `<option>${escapar(n)}</option>`).join('');
  if (nomes.includes(atual)) sel.value = atual;

  bindCompletarTotal(); renderDiagnostico();
  renderHistorico(); renderRelatorios(); renderFamilia(); renderFilaCapturas(); bindCompletarTotal();
}
let alvoRefotoId='';
let alvoPrintId='';
function bindCompletarTotal(){
  $$('[data-refotografar]').forEach(b=>{ if(b._ligado) return; b._ligado=true; b.addEventListener('click',()=>{
    alvoRefotoId=b.dataset.refotografar; abrirCamera();
  });});
  $$('[data-outro-perdido]').forEach(b=>{ if(b._ligado) return; b._ligado=true; b.addEventListener('click',()=>{
    estado.compras.push(novoRegistroRecuperado()); salvar(); render();
    aviso('Registro pendente criado. Refotografe o QR Code ou complete o valor.');
  });});
  $$('[data-completar]').forEach(b=>{ if(b._ligado) return; b._ligado=true; b.addEventListener('click',()=>{
    const caixa=b.closest('.completar-total')||document;
    const inp=caixa.querySelector(`[data-total-pendente="${b.dataset.completar}"]`);
    const c=estado.compras.find(x=>x.id===b.dataset.completar); if(!c) return;
    if(!completarTotalPendente(c, inp?inp.value:'')){ aviso('Informe o valor total do cupom.'); return; }
    salvar(); render(); aviso('✅ Totalizado: '+BRL.format(c.total)+'. Bipou, guardou!');
  });});
  $$('[data-print-sefaz]').forEach(b=>{ if(b._ligado) return; b._ligado=true; b.addEventListener('click',()=>{
    alvoPrintId=b.dataset.printSefaz; const inp=$('#inputPrintSefaz'); if(inp) inp.click();
  });});
  $$('[data-sefaz-nativo]').forEach(b=>{ if(b._ligado) return; b._ligado=true; b.addEventListener('click',()=>{
    const c=estado.compras.find(x=>x.id===b.dataset.sefazNativo); if(!c) return;
    if(!solicitarSefazNativo(c)) aviso(c.statusCaptura==='aguardando-conexao'
      ? '📴 Sem conexão — cupom guardado pendente, aguardando conexão. Toque de novo quando a internet voltar.'
      : 'Não consegui abrir a Secretaria da Fazenda neste aparelho. O cupom continua guardado pendente.');
  });});
  $$('[data-retentar-sefaz]').forEach(b=>{ if(b._ligado) return; b._ligado=true; b.addEventListener('click',async()=>{
    const c=estado.compras.find(x=>x.id===b.dataset.retentarSefaz); if(!c) return;
    if(solicitarSefazNativo(c)) return; // Fase 1: dentro do app, SEFAZ manual vinculada
    aviso('Tentando a consulta… se a Fazenda exigir a caixinha de segurança, a validação é sua pelo botão verde (consulta assistida).');
    const ok=await retentarPendenteAutomatico(c,true);
    if(!ok) aviso('Ainda não consegui o total. Use o botão verde da Secretaria da Fazenda, valide as caixinhas e envie o print da lista; a foto continua guardada.');
  });});
}
function renderHistorico() {
  const mes = $('#filtroMes').value || mesAtual();
  const lista = filtrarHistorico(estado.compras, { mes,
    busca: $('#filtroBusca').value || '',
    categoria: ($('#filtroCategoria')||{}).value || '',
    pagamento: ($('#filtroPagamento')||{}).value || '',
    status: ($('#filtroStatus')||{}).value || '' });
  const confirmadasHist = comprasConfirmadas(lista);
  const pendentesHist = lista.length - confirmadasHist.length;
  $('#resumoHistorico').textContent = `${confirmadasHist.length} compra(s) confirmada(s) · ${BRL.format(somar(confirmadasHist))}` +
    (pendentesHist ? ` · ⏳ ${pendentesHist} pendente(s)/fora da soma` : '');
  $('#listaHistorico').innerHTML = lista.length ? lista.map((c) => htmlCompra(c, true)).join('')
    : '<p class="vazio">Nenhuma compra com esses filtros neste mês.</p>';
  bindCompletarTotal();
  $$('#listaHistorico [data-editar]').forEach((b) => b.addEventListener('click', () => {
    const c = estado.compras.find((x) => x.id === b.dataset.editar);
    if (c) abrirEdicaoCompra(c);
  }));
  $$('#listaHistorico [data-excluir]').forEach((b) => b.addEventListener('click', () => {
    const c = estado.compras.find((x) => x.id === b.dataset.excluir);
    if (!c) return;
    if (!confirm('Excluir esta compra de ' + c.loja + ' (' + BRL.format(c.total||0) + ')? A foto original guardada também será apagada.')) return;
    estado.compras = estado.compras.filter((x) => x.id !== c.id);
    estado.filaCapturas = (estado.filaCapturas||[]).filter((i) => i.compraId !== c.id);
    if (c.fotoId) idbApagarFoto(c.fotoId);
    if (editandoId === c.id) cancelarEdicaoCompra();
    salvar(); render(); aviso('Compra excluída.');
  }));
}
function renderRelatorios() {
  const mes = $('#mesRelatorio').value || mesAtual();
  // Relatorio = so confirmadas; pendente nao vira saldo nem barra.
  const todasMes = comprasDoMes(mes);
  const lista = comprasConfirmadas(todasMes);
  $('#totalRelatorio').textContent = BRL.format(somar(lista));
  const notaRel = $('#notaRelatorio');
  if (notaRel) notaRel.textContent = (todasMes.length - lista.length)
    ? `⏳ ${todasMes.length - lista.length} pendente(s) neste mês fora deste total, até confirmar.`
    : 'Só compras confirmadas entram neste total.';
  barras($('#relLoja'), agrupar(lista, (c) => c.loja));
  const itens = new Map();
  for (const c of lista) for (const i of (c.itens || [])) {
    if (!i.nome) continue;
    itens.set(i.nome, (itens.get(i.nome) || 0) + paraCentavos(i.valor));
  }
  barras($('#relItens'), [...itens.entries()].map(([n,c])=>[n,deCentavos(c)]).sort((a, b) => b[1] - a[1]),
    'Sem itens detalhados neste mês. Registre os itens do cupom para ver este relatório.');
  barras($('#relUsuario'), agrupar(lista, (c) => c.usuario || 'Titular'));
  barras($('#relCategoria'), agrupar(lista, (c) => c.categoria));
  barras($('#relPagamento'), agrupar(lista, (c) => c.pagamento));
}

/* ---------- Família, transferência e presente ---------- */
function prazoTransferencia() {
  const inicio = new Date(estado.perfil.dataAtivacao + 'T12:00:00');
  const limite = new Date(inicio); limite.setDate(limite.getDate() + 30);
  const diasRestantes = Math.ceil((limite - new Date()) / 86400000);
  return { limite, diasRestantes, dentro: diasRestantes >= 0 };
}
function podeTransferir() { return !estado.transferencia && prazoTransferencia().dentro; }
function executarTransferencia(novoTitular, presenteId = null) {
  if (estado.transferencia) { aviso('A titularidade já foi transferida uma vez.'); return false; }
  if (!prazoTransferencia().dentro) { aviso('Prazo de 30 dias encerrado. Transferência travada.'); return false; }
  const de = estado.perfil.titular || 'Titular';
  estado.transferencia = { de, para: novoTitular, data: hojeISO(), presenteId };
  estado.perfil.titular = novoTitular;
  if (presenteId) {
    const p = estado.presentes.find((x) => x.id === presenteId);
    if (p) p.transferido = true;
  }
  salvar(); render();
  aviso(`Titularidade transferida para ${novoTitular}.`);
  return true;
}

function dataNatal() {
  const hoje = new Date();
  let ano = hoje.getFullYear();
  if (hoje > new Date(ano, 11, 25, 23, 59, 59)) ano += 1;
  return `${ano}-12-25`;
}
/* Ativação do presenteado: trava antes de 25/12/2026 (Natal da campanha).
   A partir dessa data libera e continua liberado. */
const INICIO_ATIVACAO_PRESENTE = '2026-12-25';
function ativacaoPresenteLiberada(hoje = hojeISO()) { return hoje >= INICIO_ATIVACAO_PRESENTE; }
function diasParaAtivacaoPresente() {
  const alvo = new Date(INICIO_ATIVACAO_PRESENTE + 'T00:00:00');
  return Math.max(0, Math.ceil((alvo - new Date()) / 86400000));
}
function normalizarCodigoPresente(codigo) {
  return String(codigo || '').trim().toUpperCase().replace(/\s+/g, '');
}
function codigoPresenteValido(codigo) {
  return /^BIP-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(normalizarCodigoPresente(codigo));
}
function textoPresente(p) {
  return `🎁 Você ganhou de presente de ${p.deQuem || 'alguém especial'}: o BipNota!\n` +
    `Para: ${p.nome}\nCódigo do presente: ${p.codigo}\n` +
    (p.mensagem ? `Mensagem: ${p.mensagem}\n` : '') +
    `🎄 Seu BipNota começa no dia 25 de dezembro (Natal). Guarde este código.\n` +
    `A partir de 25/12, abra https://www.bipnota.com/app/?codigo=${p.codigo} no seu celular (ou vá em Família → ` +
    `“Ativar meu presente” e preencha nome, WhatsApp, e-mail e este código.\n` +
    `Fotografe os cupons da família e veja para onde vai o dinheiro. Bipou, guardou, economizou!\nwww.bipnota.com`;
}
function linkWhatsApp(p) {
  const digitos = (p.contato || '').replace(/\D/g, '');
  const numero = digitos.length >= 10 ? (digitos.length <= 11 ? '55' + digitos : digitos) : '';
  return `https://wa.me/${numero}?text=${encodeURIComponent(textoPresente(p))}`;
}
function linkEmail(p) {
  const destino = /@/.test(p.contato || '') ? p.contato.trim() : '';
  return `mailto:${destino}?subject=${encodeURIComponent('🎁 Você ganhou o BipNota de presente! Começa dia 25/12')}&body=${encodeURIComponent(textoPresente(p))}`;
}
async function baixarCartaoPresente(p) {
  const cv = document.createElement('canvas'); cv.width = 1080; cv.height = 1350;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#0b7a3e'; ctx.fillRect(0, 0, 1080, 1350);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.roundRect(60, 60, 960, 1230, 48); ctx.fill();
  ctx.fillStyle = '#075c2e'; ctx.textAlign = 'center';
  ctx.font = 'bold 64px Arial'; ctx.fillText('🎁 BipNota', 540, 190);
  ctx.fillStyle = '#17251b'; ctx.font = '46px Arial';
  ctx.fillText('Você ganhou de presente de', 540, 300);
  ctx.font = 'bold 58px Arial'; ctx.fillText(p.deQuem || '', 540, 380);
  ctx.font = '44px Arial'; ctx.fillText('Para: ' + p.nome, 540, 470);
  if (p.mensagem) { ctx.font = 'italic 40px Arial'; ctx.fillText('“' + p.mensagem + '”', 540, 545); }
  ctx.fillStyle = '#b3261e'; ctx.font = 'bold 46px Arial';
  ctx.fillText('🎄 Começa dia 25 de dezembro (Natal)', 540, 650);
  ctx.fillStyle = '#17251b'; ctx.font = 'bold 54px Arial';
  ctx.fillText(p.codigo, 540, 750);
  const qrImg = document.querySelector('#qr-' + p.id + ' img, #qr-' + p.id + ' canvas');
  if (qrImg) ctx.drawImage(qrImg, 390, 800, 300, 300);
  ctx.font = '38px Arial'; ctx.fillStyle = '#5a6b5f';
  ctx.fillText('Bipou, guardou, economizou! · www.bipnota.com', 540, 1190);
  const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
  const arquivo = new File([blob], 'cartao-presente-bipnota.png', { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [arquivo] })) {
    await navigator.share({ files: [arquivo], title: 'Cartão presente BipNota' });
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = arquivo.name; a.click();
    URL.revokeObjectURL(a.href);
  }
}

/* QR Code só quando há presente para mostrar: fora da abertura do app. */
let qrPromise = null;
function carregarQRCode() {
  if (window.QRCode) return Promise.resolve(window.QRCode);
  if (!qrPromise) {
    qrPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'qrcode.min.js';
      s.onload = () => resolve(window.QRCode);
      s.onerror = () => { qrPromise = null; reject(new Error('qrcode')); };
      document.head.appendChild(s);
    });
  }
  return qrPromise;
}

function renderFamilia() {
  $('#titular').value = estado.perfil.titular || '';
  estado.perfil.membros.forEach((m, i) => { $('#membro' + i).value = m || ''; });
  $('#dataAtivacao').value = estado.perfil.dataAtivacao || hojeISO();

  const { limite, diasRestantes } = prazoTransferencia();
  const status = $('#statusTransferencia');
  const btn = $('#btnTransferir');
  if (estado.transferencia) {
    status.textContent = `Titularidade já transferida de ${estado.transferencia.de} para ${estado.transferencia.para} em ${dataBR(estado.transferencia.data)}. Não é possível transferir de novo.`;
    btn.disabled = true;
  } else if (diasRestantes < 0) {
    status.textContent = `Prazo encerrado em ${limite.toLocaleDateString('pt-BR')} (30 dias após a compra/ativação). Transferência travada.`;
    btn.disabled = true;
  } else {
    status.textContent = `Você ainda pode transferir: restam ${diasRestantes} dia(s), até ${limite.toLocaleDateString('pt-BR')}.`;
    btn.disabled = false;
  }
  $('#registroTransferencia').innerHTML = estado.transferencia
    ? `<p class="suave">Registro: ${escapar(estado.transferencia.de)} → ${escapar(estado.transferencia.para)} · ${dataBR(estado.transferencia.data)}</p>` : '';

  // ativação do presenteado (no celular de quem recebeu)
  const statusAtivacao = $('#statusAtivacaoPresente');
  const btnAtivar = $('#btnAtivarPresente');
  const ativacao = estado.ativacaoPresente;
  if (ativacao) {
    statusAtivacao.textContent = `✅ Presente ativado em ${dataBR(ativacao.data)}. ` +
      `${ativacao.nome} está registrado(a) como titular neste aparelho.`;
    btnAtivar.disabled = true;
    btnAtivar.textContent = 'Presente já ativado';
    $('#ativacaoNome').value = ativacao.nome || '';
    $('#ativacaoWhatsApp').value = ativacao.whatsapp || '';
    $('#ativacaoEmail').value = ativacao.email || '';
    $('#ativacaoCodigo').value = ativacao.codigo || '';
    $('#ativacaoAceite').checked = !!ativacao.aceiteTermos;
    ['ativacaoNome', 'ativacaoWhatsApp', 'ativacaoEmail', 'ativacaoCodigo', 'ativacaoAceite']
      .forEach((id) => { document.getElementById(id).disabled = true; });
    $('#registroAtivacaoPresente').innerHTML =
      `<p class="suave">Registro da ativação: titular ${escapar(ativacao.nome)} · ` +
      `WhatsApp ${escapar(ativacao.whatsapp)} · ${escapar(ativacao.email)} · ` +
      `código ${escapar(ativacao.codigo)} · aceite dos termos registrado · ${dataBR(ativacao.data)}.<br>` +
      `Transferência de titularidade: uma única vez, até ${limite.toLocaleDateString('pt-BR')} ` +
      `(30 dias após a ativação)${estado.transferencia ? ' — já realizada.' : '.'}</p>`;
  } else if (!ativacaoPresenteLiberada()) {
    const dias = diasParaAtivacaoPresente();
    statusAtivacao.textContent = `🔒 Ativação travada até 25/12/2026 (Natal)` +
      `${dias ? ` — faltam ${dias} dia(s)` : ''}. Você já pode preencher, ` +
      `mas o botão só libera no dia 25. Guarde o código do cartão.`;
    btnAtivar.disabled = true;
    btnAtivar.textContent = 'Ativação libera dia 25/12 🎄';
    $('#registroAtivacaoPresente').innerHTML = '';
  } else {
    statusAtivacao.textContent = '🎄 Ativação liberada! Preencha seus dados e o código do cartão para ativar.';
    btnAtivar.disabled = false;
    btnAtivar.textContent = 'Ativar meu BipNota';
    $('#registroAtivacaoPresente').innerHTML = '';
  }

  // presentes
  const lista = $('#listaPresentes');
  lista.innerHTML = estado.presentes.map((p) => `
    <div class="presente" id="cartao-${escapar(p.id)}">
      <h3>🎁 Você ganhou de presente de ${escapar(p.deQuem || 'alguém especial')}</h3>
      <p>Para: <strong>${escapar(p.nome)}</strong>${p.contato ? ' · ' + escapar(p.contato) : ''}</p>
      ${p.mensagem ? `<p>“${escapar(p.mensagem)}”</p>` : ''}
      <p><strong>🎄 Seu BipNota começa no dia 25 de dezembro (Natal).</strong></p>
      <p class="codigo">${escapar(p.codigo)}</p>
      <div class="qr" id="qr-${escapar(p.id)}"></div>
      <p class="suave">Gerado em ${dataBR(p.data)} · ${p.ativado ? '✅ presente ativado pelo presenteado' : 'ativação a partir de 25/12 em Família → “Ativar meu presente”'} · transferência de titularidade
        ${p.transferido ? 'já realizada para o presenteado.'
          : `até ${limite.toLocaleDateString('pt-BR')} (30 dias da compra/ativação).`}</p>
      <div class="acoes">
        <button class="btn secundario" type="button" data-imprimir-presente="${escapar(p.id)}">🖨️ Imprimir cartão</button>
        <button class="btn secundario" type="button" data-imagem-presente="${escapar(p.id)}">Compartilhar/baixar imagem</button>
        <button class="btn secundario" type="button" data-copiar-presente="${escapar(p.id)}">Copiar texto</button>
        <a class="btn secundario" href="${escapar(linkWhatsApp(p))}" target="_blank" rel="noopener">Texto no WhatsApp</a>
        <a class="btn secundario" href="${escapar(linkEmail(p))}">Texto por e-mail</a>
        ${!p.transferido ? `<button class="btn" type="button" data-transferir-presente="${escapar(p.id)}" ${podeTransferir() ? '' : 'disabled'}>Transferir titularidade para ${escapar(p.nome)}</button>` : ''}
      </div>
      <p class="suave">Nada é enviado automaticamente: você revisa e envia no WhatsApp/e-mail.</p>
    </div>`).join('');
  if (estado.presentes.length) carregarQRCode().then(() => {
    estado.presentes.forEach((p) => {
      const el = document.getElementById('qr-' + p.id);
      if (el && window.QRCode && !el.firstChild) {
        new QRCode(el, {
          text: `https://www.bipnota.com/app/?codigo=${p.codigo}`,
          width: 160, height: 160, correctLevel: QRCode.CorrectLevel.M
        });
      }
    });
  }).catch(() => { /* sem QR: código em texto continua visível */ });
  $$('[data-imprimir-presente]').forEach((b) => b.addEventListener('click', () => {
    $$('.presente').forEach((c) => c.classList.toggle('imprimindo', c.id === 'cartao-' + b.dataset.imprimirPresente));
    window.print();
  }));
  $$('[data-imagem-presente]').forEach((b) => b.addEventListener('click', () => {
    const p = estado.presentes.find((x) => x.id === b.dataset.imagemPresente);
    baixarCartaoPresente(p).catch(() => aviso('Não consegui gerar a imagem. Use Imprimir cartão.'));
  }));
  $$('[data-copiar-presente]').forEach((b) => b.addEventListener('click', async () => {
    const p = estado.presentes.find((x) => x.id === b.dataset.copiarPresente);
    try { await navigator.clipboard.writeText(textoPresente(p)); aviso('Texto do presente copiado.'); }
    catch { prompt('Copie o texto do presente:', textoPresente(p)); }
  }));
  $$('[data-transferir-presente]').forEach((b) => b.addEventListener('click', () => {
    const p = estado.presentes.find((x) => x.id === b.dataset.transferirPresente);
    if (confirm(`Transferir a titularidade para ${p.nome}? Isso só pode ser feito uma vez.`)) {
      executarTransferencia(p.nome, p.id);
    }
  }));
}
$('#formFamilia').addEventListener('submit', (e) => {
  e.preventDefault();
  estado.perfil.titular = $('#titular').value.trim();
  estado.perfil.membros = [0, 1, 2, 3].map((i) => $('#membro' + i).value.trim());
  estado.perfil.dataAtivacao = $('#dataAtivacao').value || hojeISO();
  salvar(); render(); aviso('Família salva.');
});
$('#formTransferencia').addEventListener('submit', async (e) => {
  e.preventDefault();
  const novo = { nome: $('#novoTitular').value.trim(), cpf: $('#novoTitularCpf').value.trim(),
    whatsapp: $('#novoTitularWhatsApp').value.trim(), email: $('#novoTitularEmail').value.trim() };
  if (!confirm(`Enviar convite de transferência para ${novo.nome}? A licença só passa para ele(a) depois que confirmar o cadastro pelo link. Isso só pode ser feito uma vez.`)) return;
  await solicitarTransferenciaServidor(novo);
});
$('#btnPresentear').addEventListener('click', () => {
  $('#formPresente').classList.toggle('oculto');
  if (!$('#presenteDeQuem').value) $('#presenteDeQuem').value = estado.perfil.titular || '';
  $('#presenteadoNome').focus();
});
$('#formPresente').addEventListener('submit', (e) => {
  e.preventDefault();
  const nome = $('#presenteadoNome').value.trim();
  if (!nome) return;
  const bloco = () => Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, '0');
  const codigo = 'BIP-' + bloco() + '-' + bloco();
  estado.presentes.unshift({
    id: novoId('p'), codigo, nome,
    deQuem: $('#presenteDeQuem').value.trim() || estado.perfil.titular || '',
    ativacao: dataNatal(),
    contato: $('#presenteadoContato').value.trim(),
    mensagem: $('#presenteMensagem').value.trim(),
    data: hojeISO(), transferido: false
  });
  salvar(); render();
  e.target.reset(); e.target.classList.add('oculto');
  aviso(`Cartão presente gerado para ${nome}. Começa dia 25/12.`);
});
$('#formAtivacaoPresente').addEventListener('submit', (e) => {
  e.preventDefault();
  if (estado.ativacaoPresente) { aviso('Este presente já foi ativado neste aparelho.'); return; }
  if (!ativacaoPresenteLiberada()) {
    aviso('Ativação travada: só a partir de 25/12/2026 (Natal). Guarde o código.');
    renderFamilia();
    return;
  }
  const nome = $('#ativacaoNome').value.trim();
  const whatsappDigitos = $('#ativacaoWhatsApp').value.replace(/\D/g, '');
  const email = $('#ativacaoEmail').value.trim();
  const codigo = normalizarCodigoPresente($('#ativacaoCodigo').value);
  if (!nome) { aviso('Informe seu nome completo.'); return; }
  if (whatsappDigitos.length < 10 || whatsappDigitos.length > 13) {
    aviso('Informe um WhatsApp válido, com DDD.'); return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { aviso('Informe um e-mail válido.'); return; }
  if (!codigoPresenteValido(codigo)) {
    aviso('Código inválido. Confira o cartão: formato BIP-XXXX-XXXX.'); return;
  }
  if (!$('#ativacaoAceite').checked) {
    aviso('Para ativar, aceite os Termos de Uso e a Política de Privacidade.'); return;
  }
  // Se o presente foi gerado neste mesmo aparelho, vincula o registro.
  // No celular do presenteado o código não existe localmente: sem servidor,
  // a ativação é um registro local (não valida a compra em servidor nenhum).
  const presente = estado.presentes.find((p) => normalizarCodigoPresente(p.codigo) === codigo);
  estado.ativacaoPresente = {
    nome, whatsapp: $('#ativacaoWhatsApp').value.trim(), email, codigo,
    aceiteTermos: true, data: hojeISO(), presenteId: presente ? presente.id : null
  };
  if (presente) presente.ativado = true;
  // Presenteado vira titular; a data de ativação abre a janela de
  // transferência de titularidade (uma única vez, até 30 dias).
  estado.perfil.titular = nome;
  estado.perfil.dataAtivacao = hojeISO();
  salvar(); render(); atualizarVisibilidadeInstalar();
  aviso(`🎄 BipNota ativado! ${nome} é o(a) titular. Bipou, guardou, economizou!`);
  mostrarView('inicio');
});

/* ---------- Registrar compra ---------- */
function parseItens(texto) {
  return texto.split('\n').map((linha) => linha.trim()).filter(Boolean).map((linha) => {
    const m = linha.match(/^(.*?)[\s—–-]+([\d.,]+)\s*$/);
    if (m && m[1].trim()) return { nome: m[1].trim().slice(0,160), valor: parseValor(m[2]) };
    return { nome: linha, valor: 0 };
  });
}
function parseValor(s) {
  if (typeof s === 'number') return deCentavos(Math.max(0,paraCentavos(s)));
  const bruto=String(s).trim(); if(/^-/.test(bruto)) return 0; if(/[a-zA-Z]/.test(bruto.replace(/^R\$\s*/i,''))) return 0; const t = bruto.replace(/[^0-9.,]/g, ''); if((t.match(/,/g)||[]).length>1) return 0;
  if (!t) return 0;
  // "1.234,56" (BR) -> 1234.56 ; "342.80" (input number) -> 342.80 ; "50,50" -> 50.50
  const normalizado = t.includes(',')
    ? t.replace(/\./g, '').replace(',', '.')
    : t;
  return deCentavos(Math.max(0,paraCentavos(parseFloat(normalizado) || 0)));
}
let editandoId = '';
function abrirEdicaoCompra(c){
  editandoId = c.id; documentoGerencial = !!c.documentoGerencial;
  revisaoNecessariaDocumento = !!c.revisaoNecessaria;
  const selU=$('#fUsuario');
  if(![...selU.options].some((o)=>o.value===c.usuario)){
    const op=document.createElement('option'); op.textContent=c.usuario||'Titular'; selU.appendChild(op); }
  selU.value = c.usuario || selU.value;
  $('#fLoja').value = c.loja || ''; $('#fData').value = c.data || hojeISO();
  $('#fTotal').value = Number(c.total||0).toFixed(2);
  for(const [id,val] of [['#fPagamento',c.pagamento],['#fCategoria',c.categoria]]){
    const sel=$(id);
    if(val && ![...sel.options].some((o)=>o.value===val)){
      const op=document.createElement('option'); op.textContent=val; sel.appendChild(op); }
    if(val) sel.value = val;
  }
  $('#fItens').value = (c.itens||[]).map((i)=>i.nome+' — '+Number(i.valor||0).toFixed(2).replace('.',',')).join('\n');
  const btn=$('#btnGuardarCompra'); if(btn) btn.textContent='💾 Salvar edição';
  const bc=$('#btnCancelarEdicao'); if(bc) bc.classList.remove('oculto');
  $('#statusOcr').textContent='Editando compra de '+c.loja+'. Cancelar não altera nada.';
  mostrarView('registrar');
}
function cancelarEdicaoCompra(){
  editandoId=''; documentoGerencial=false; revisaoNecessariaDocumento=false;
  const f=$('#formCompra'); if(f) f.reset(); prepararForm();
  const btn=$('#btnGuardarCompra'); if(btn) btn.textContent='Guardar compra';
  const bc=$('#btnCancelarEdicao'); if(bc) bc.classList.add('oculto');
  const st=$('#statusOcr'); if(st) st.textContent='';
}
$('#formCompra').addEventListener('submit', (e) => {
  e.preventDefault();
  const dados = {
    usuario: $('#fUsuario').value,
    loja: $('#fLoja').value.trim().slice(0,120),
    data: $('#fData').value || hojeISO(),
    total: parseValor($('#fTotal').value),
    pagamento: $('#fPagamento').value,
    categoria: $('#fCategoria').value,
    itens: parseItens($('#fItens').value)
  };
  if (!dados.loja || !(dados.total > 0)) { aviso('Informe a loja e o total maior que zero.'); return; }
  if (!dataValidaISO(dados.data)) { aviso('Data inválida. Confira o dia da compra.'); return; }
  const original = editandoId ? estado.compras.find((c)=>c.id===editandoId) : null;
  if (editandoId && !original) { aviso('Compra não encontrada para editar. Nada foi alterado.'); cancelarEdicaoCompra(); return; }
  let compra = original
    ? aplicarEdicaoCompra(original, Object.assign({},dados,{
        documentoGerencial: documentoGerencial || original.documentoGerencial,
        revisaoNecessaria: revisaoNecessariaDocumento || original.revisaoNecessaria,
        confirmadoGerencial: original.confirmadoGerencial }))
    : Object.assign({ id: novoId('c'), origem: origemAtual,
        documentoGerencial: documentoGerencial, confirmadoGerencial: false,
        revisaoNecessaria: revisaoNecessariaDocumento,
        partes: partesDocumento || 1, chaveNfce: chaveNfceAtual || '',
        consultaSefaz: consultaSefazAtual || '', pendente:false, foto:'' }, dados);
  if (!original) {
    // P14 manual: itens com valor têm que conferir com o total.
    const itensComValor = compra.itens.filter((i)=>paraCentavos(i.valor)>0);
    if (itensComValor.length) {
      const conf = conferirSomaItens(itensComValor, compra.total);
      if (!conf.confere) { compra.pendente=true;
        compra.divergenciaSoma={somaItens:conf.soma,total:conf.total,diferenca:conf.diferenca};
        compra.motivoPendente='Soma dos itens (R$ '+conf.soma.toFixed(2).replace('.',',')+') não confere com o total (R$ '+conf.total.toFixed(2).replace('.',',')+'), diferença de R$ '+conf.diferenca.toFixed(2).replace('.',',')+'. Mantido pendente, fora do saldo, até conferir.'; }
    }
    if (compra.documentoGerencial) { compra.pendente=true;
      compra.motivoPendente='Documento gerencial/não fiscal: fora do saldo até você confirmar conscientemente.'; }
    else if (compra.revisaoNecessaria) { compra.pendente=true;
      compra.motivoPendente='Revisão necessária: documento sem sinal fiscal claro, fora do saldo até você confirmar conscientemente.'; }
  }
  // P29: gerencial OU ambiguo (revisao necessaria) so soma com
  // confirmacao consciente explicita. Cancelar = pendente fora do saldo.
  if ((compra.documentoGerencial || compra.revisaoNecessaria) &&
      !compra.confirmadoGerencial) {
    const msgConf = compra.documentoGerencial
      ? '⚠️ Documento gerencial/não fiscal (orçamento, pedido ou sem valor fiscal).\n\nEle NÃO é compra fiscal confirmada. Somar mesmo assim no saldo, por sua decisão consciente?\n\nOK = somar. Cancelar = guardar pendente, fora do saldo.'
      : '⚠️ Revisão necessária: este documento não tem sinal fiscal claro (nem chave/DANFE/SEFAZ, nem marca gerencial).\n\nSomar mesmo assim no saldo, por sua decisão consciente?\n\nOK = somar. Cancelar = guardar pendente, fora do saldo.';
    if (confirm(msgConf)) {
      compra.confirmadoGerencial=true; compra.revisaoNecessaria=false;
      if (!compra.divergenciaSoma) { compra.pendente=false; compra.motivoPendente=''; }
    }
  }
  // Duplicidade: alerta, nunca apaga o original nem soma duas vezes.
  const dup = detectarDuplicidade(estado.compras, compra, original ? original.id : null);
  if (dup && compra.statusCaptura !== 'duplicado') {
    if (!confirm('⚠️ Possível duplicidade: já existe compra igual em '+dataBR(dup.data)+' — '+dup.loja+' — '+BRL.format(dup.total)+'.\n\nOK = guardar marcada como duplicada, FORA do saldo (nada é apagado). Cancelar = não guardar esta.')) {
      aviso('Não guardado, para não duplicar. Confira o histórico.'); return;
    }
    compra.statusCaptura='duplicado'; compra.pendente=true;
    compra.motivoPendente='Marcada como possível duplicada por você: fora do saldo, sem apagar nenhum registro.';
  }
  reconciliarFonteDados(compra);
  if (original) estado.compras[estado.compras.indexOf(original)] = compra;
  else estado.compras.push(compra);
  if (!salvar()) { render(); return; } // quota: salvar() já avisou, sem fingir sucesso
  render();
  const eraEdicao = !!original; editandoId='';
  e.target.reset(); prepararForm();
  const btn=$('#btnGuardarCompra'); if(btn) btn.textContent='Guardar compra';
  const bc=$('#btnCancelarEdicao'); if(bc) bc.classList.add('oculto');
  $('#previaFoto').classList.add('oculto'); $('#statusOcr').textContent = '';
  origemAtual = 'manual'; documentoGerencial = false; revisaoNecessariaDocumento = false; partesDocumento = 0; aguardandoParte = false;
  chaveNfceAtual=''; consultaSefazAtual='';
  $('#alertaGerencial').classList.add('oculto'); $('#statusPartes').textContent = '';
  aviso(compraConfirmada(compra)
    ? (eraEdicao?'✅ Edição guardada. Bipou, guardou!':'✅ Compra guardada. Bipou, guardou!')
    : '⏳ Guardado pendente, fora do saldo: '+(compra.motivoPendente||'confira para confirmar.'));
  mostrarView('inicio');
});
const _btnCancelarEdicao=document.querySelector('#btnCancelarEdicao');
if(_btnCancelarEdicao) _btnCancelarEdicao.addEventListener('click',()=>{
  cancelarEdicaoCompra(); aviso('Edição cancelada. Nada foi alterado.'); mostrarView('historico'); });
let origemAtual = 'manual';
let documentoGerencial = false; // documento sem validade fiscal (cupom gerencial)
let revisaoNecessariaDocumento = false; // P29 ambiguo: sem sinal fiscal claro, fora do saldo ate confirmar
let partesDocumento = 0;       // fotos/partes do mesmo documento extenso
let aguardandoParte = false;   // próxima foto é continuação do mesmo documento
let chaveNfceAtual=''; let consultaSefazAtual='';
function prepararForm() {
  $('#fData').value = hojeISO();
  const nomes = pessoas();
  if (nomes.length) $('#fUsuario').value = nomes[0];
}

/* ---------- Foto do cupom + OCR do navegador (quando houver) ---------- */
let capturaPreCriadaId='';
function abrirCamera(inputId) {
  // v38 (Kleber 23/12: fotografou 2 QR e nada apareceu): o registro
  // pendente nasce e é SALVO antes de abrir a câmera. Se o Android
  // matar o PWA durante a câmera e a foto se perder, o pendente já
  // está visível na tela inicial com Refotografar. Fotografou =
  // aparece pendente na hora, mesmo sem ler o QR.
  try{
    const existente=alvoRefotoId?estado.compras.find(c=>c.id===alvoRefotoId):null;
    if(existente){
      // ATLAS: pendencia duravel ja existe: reforca e SALVA antes da
      // camera; cancelar a camera mantem o pendente visivel.
      existente.pendente=true; existente.documentoGerencial=false;
      if(!existente.statusCaptura) existente.statusCaptura='aguardando-foto';
      capturaPreCriadaId=existente.id;
    }else{
      const compra={id:novoId('c'),usuario:(pessoas()[0]||'Titular'),
        loja:'Cupom fotografado — aguardando foto',data:hojeISO(),total:0,pagamento:'Outro',
        categoria:'Outros',itens:[],origem:'foto',pendente:true,documentoGerencial:false,
        partes:1,chaveNfce:'',consultaSefaz:'',statusCaptura:'aguardando-foto',foto:''};
      estado.compras.push(compra); capturaPreCriadaId=compra.id;
    }
    const gravou=salvar();
    renderPendentes(); render();
    if(!gravou) aviso('⚠️ Memória do celular cheia: o cupom pendente está na tela, mas fotografe já para não perder.');
    else aviso('⏳ Cupom pendente criado e guardado. Fotografe o QR Code da Fazenda.');
  }catch(e){}
  // v39: NAO troca para a tela Registrar (escondia o pendente atras
  // do saldo zero). A camera abre por cima da tela inicial; ao
  // voltar/cancelar, o pendente continua bem grande antes do saldo.
  const inp=document.querySelector(inputId||'#inputFoto'); if(inp) inp.click();
}
$('#btnFoto').addEventListener('click', () => abrirCamera('#inputFoto'));
$('#btnFotoRapido').addEventListener('click', () => abrirCamera('#inputFoto'));
const _btnGaleria=document.querySelector('#btnGaleria');
if(_btnGaleria) _btnGaleria.addEventListener('click', () => abrirCamera('#inputGaleria'));
const _btnGaleriaRapido=document.querySelector('#btnGaleriaRapido');
if(_btnGaleriaRapido) _btnGaleriaRapido.addEventListener('click', () => abrirCamera('#inputGaleria'));
/* v21: QR primeiro (rápido), OCR só fallback otimizado.
   NFC-e: QR traz URL SEFAZ com chave 44 dígitos (online: só chave;
   offline/contingência: dia+vNF). Itens NÃO estão no QR: ficam na
   consulta SEFAZ (online, CORS impede leitura direta no navegador). */
function chaveNfceValida(chave){
  // Digito verificador mod-11 da chave de acesso (44 digitos): leitura
  // parcial/garrafada do QR nao vira chave falsa nem consulta morta.
  if(!/^\d{44}$/.test(String(chave||''))) return false;
  let soma=0,peso=2;
  for(let i=42;i>=0;i--){ soma+=Number(chave[i])*peso; peso=peso===9?2:peso+1; }
  let dv=11-(soma%11); if(dv>=10) dv=0;
  return dv===Number(chave[43]);
}
const UF_NFCE_27={
 '11':['RO','Rondônia','https://www.sefin.ro.gov.br/nfce/consulta'],
 '12':['AC','Acre','https://www.sefaznet.ac.gov.br/nfce/consulta'],
 '13':['AM','Amazonas','https://www.sefaz.am.gov.br/nfce/consulta'],
 '14':['RR','Roraima','https://www.sefaz.rr.gov.br/nfce/consulta'],
 '15':['PA','Pará','https://www.sefa.pa.gov.br/nfce/consulta'],
 '16':['AP','Amapá','https://www.sefaz.ap.gov.br/nfce/consulta'],
 '17':['TO','Tocantins','https://www.sefaz.to.gov.br/nfce/consulta'],
 '21':['MA','Maranhão','https://www.sefaz.ma.gov.br/nfce/consulta'],
 '22':['PI','Piauí','https://www.sefaz.pi.gov.br/nfce/consulta'],
 '23':['CE','Ceará','https://www.sefaz.ce.gov.br/nfce/consulta'],
 '24':['RN','Rio Grande do Norte','https://www.set.rn.gov.br/nfce/consulta'],
 '25':['PB','Paraíba','https://www.receita.pb.gov.br/nfce/consulta'],
 '26':['PE','Pernambuco','https://nfce.sefaz.pe.gov.br/nfce/consulta'],
 '27':['AL','Alagoas','https://www.sefaz.al.gov.br/nfce/consulta'],
 '28':['SE','Sergipe','https://www.nfce.se.gov.br/nfce/consulta'],
 '29':['BA','Bahia','https://www.sefaz.ba.gov.br/nfce/consulta'],
 '31':['MG','Minas Gerais','https://nfce.fazenda.mg.gov.br/portalnfce'],
 '32':['ES','Espírito Santo','https://www.sefaz.es.gov.br/nfce/consulta'],
 '33':['RJ','Rio de Janeiro','https://www.fazenda.rj.gov.br/nfce/consulta'],
 '35':['SP','São Paulo','https://www.nfce.fazenda.sp.gov.br/consulta'],
 '41':['PR','Paraná','https://www.fazenda.pr.gov.br/nfce/consulta'],
 '42':['SC','Santa Catarina','https://sat.sef.sc.gov.br/nfce/consulta'],
 '43':['RS','Rio Grande do Sul','https://www.sefaz.rs.gov.br/nfce/consulta'],
 '50':['MS','Mato Grosso do Sul','https://www.dfe.ms.gov.br/nfce/consulta'],
 '51':['MT','Mato Grosso','https://www.sefaz.mt.gov.br/nfce/consultanfce'],
 '52':['GO','Goiás','https://www.sefaz.go.gov.br/nfce/consulta'],
 '53':['DF','Distrito Federal','https://www.fazenda.df.gov.br/nfce/consulta']};
function ufDaChave(chave){ if(!chaveNfceValida(chave)) return null;
  const cod=String(chave).slice(0,2),u=UF_NFCE_27[cod]; if(!u) return null;
  return {codigo:cod,sigla:u[0],nome:u[1],urlConsulta:u[2],
    homologada:cod==='42',suporte:cod==='42'?'homologada MVP SC':'suportada por tabela / não validada em aparelho real'}; }
function urlConsultaDaChave(chave){
  // v42 AUDITORIA: chave sem URL (QR lido so com os 44 digitos) deixava
  // o pendente SEM botao da Fazenda = beco sem saida. SC (UF 42) monta
  // a consulta oficial a partir da chave.
  const uf=ufDaChave(chave); if(!uf) return '';
  return uf.urlConsulta+'?p='+chave+'|2|1'; // fluxo assistido; SC homologada, demais por tabela
}

/* v50.5: processador central unico de entrada QR.
   Camera, galeria/imagem, PDF e texto colado convergem aqui.
   Entrada manual/PDF NAO e consulta oficial: so decodifica o QR/chave. */
function extrairTextoQrDeTextoLivre(texto){
  const t=String(texto||'');
  const url=t.match(/https?:\/\/[^\s"'<>]+/i);
  if(url && parseQrNfce(url[0])) return url[0];
  const chave=t.replace(/\D/g,'').match(/\d{44}/);
  return chave?chave[0]:'';
}
function processarEntradaQr(texto,origemEntrada){
  const bruto=extrairTextoQrDeTextoLivre(texto)||String(texto||'').trim();
  const qr=parseQrNfce(bruto);
  if(!qr) return null;
  return Object.assign({},qr,{origemEntrada:String(origemEntrada||'manual'),fonteDados:'pendente',oficial:false,uf:ufDaChave(qr.chave)});
}
function extrairTextoDePdfBytes(bytes){
  /* PDF texto simples: strings literais + streams nao comprimidos.
     PDF comprimido (FlateDecode) e tentado via DecompressionStream no navegador. */
  let txt=''; const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes||[]);
  for(let i=0;i<b.length;i++) txt+=String.fromCharCode(b[i]);
  const partes=[txt];
  const re=/\((?:\\.|[^\\)])*\)/g; let m;
  while((m=re.exec(txt))) partes.push(m[0].slice(1,-1).replace(/\\([()\\])/g,'$1'));
  return partes.join('\n');
}
/* v50.6: PDF com QR como IMAGEM (XObject), nao so texto.
   Extrai imagens embutidas (FlateDecode/sem filtro/DCTDecode-JPEG no
   navegador), converte para RGBA e decodifica com o jsQR local ja
   existente. QR vetorial (retangulos) e tratado depois, em
   extrairQrsVetoriaisPdfBytes, so no subconjunto de operadores
   suportado (ver LEIA_PRIMEIRO.md); fora dele, entrada manual. */
function listarImagensPdf(bytes){
  const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes||[]);
  let txt=''; for(let i=0;i<b.length;i++) txt+=String.fromCharCode(b[i]);
  if(!txt.startsWith('%PDF-')) return {valido:false,imagens:[],motivo:'pdf_invalido'};
  const imagens=[]; const re=/<<([\s\S]*?)>>\s*stream\r?\n/g; let m;
  while((m=re.exec(txt)) && imagens.length<40){
    const dict=m[1]; if(!/\/Subtype\s*\/Image/.test(dict)) continue;
    const num=(k)=>{const r=dict.match(new RegExp('/'+k+'\\s+(\\d+)'));return r?Number(r[1]):0;};
    const largura=num('Width'),altura=num('Height'),bpc=num('BitsPerComponent')||8;
    if(!largura||!altura||largura*altura>25000000) continue;
    const cs=(dict.match(/\/ColorSpace\s*\/(\w+)/)||[])[1]||'';
    const filtro=(dict.match(/\/Filter\s*(?:\[\s*)?\/(\w+)/)||[])[1]||'';
    const predictor=num('Predictor')||1, cores=num('Colors')||0, colunas=num('Columns')||largura;
    const ini=re.lastIndex; const fim=txt.indexOf('endstream',ini); if(fim<0) continue;
    let dados=b.slice(ini,fim);
    while(dados.length&&(dados[dados.length-1]===10||dados[dados.length-1]===13)) dados=dados.slice(0,-1);
    imagens.push({largura,altura,bpc,espacoCor:cs,filtro,predictor,cores,colunas,dados});
  }
  return {valido:true,imagens};
}
function componentesCor(cs,cores){
  if(cores) return cores;
  if(/Gray|^G$/.test(cs)) return 1;
  if(/CMYK/.test(cs)) return 4;
  return 3; // DeviceRGB/RGB e padrao
}
function desfazerPredictorPng(dados,largura,altura,comp,bpc){
  const bytesLinha=Math.ceil(largura*comp*bpc/8), bpp=Math.max(1,Math.ceil(comp*bpc/8));
  const saida=new Uint8Array(bytesLinha*altura); let pos=0;
  for(let y=0;y<altura;y++){
    const tipo=dados[pos++]; if(pos+bytesLinha>dados.length) return null;
    const linha=dados.slice(pos,pos+bytesLinha); pos+=bytesLinha;
    const ant=y?saida.slice((y-1)*bytesLinha,y*bytesLinha):new Uint8Array(bytesLinha);
    for(let i=0;i<bytesLinha;i++){
      const a=i>=bpp?linha[i-bpp]:0, bb=ant[i], c=i>=bpp?ant[i-bpp]:0; let v=linha[i];
      if(tipo===1) v=(v+a)&255; else if(tipo===2) v=(v+bb)&255;
      else if(tipo===3) v=(v+Math.floor((a+bb)/2))&255;
      else if(tipo===4){ const pp=a+bb-c,pa=Math.abs(pp-a),pb=Math.abs(pp-bb),pc=Math.abs(pp-c);
        v=(v+(pa<=pb&&pa<=pc?a:pb<=pc?bb:c))&255; }
      linha[i]=v;
    }
    saida.set(linha,y*bytesLinha);
  }
  return saida;
}
function imagemPdfParaRgba(img,dados){
  const {largura,altura,bpc}=img, comp=componentesCor(img.espacoCor,img.cores);
  let raw=dados;
  if(img.predictor>=10){ raw=desfazerPredictorPng(dados,img.colunas||largura,altura,comp,bpc); if(!raw) return null; }
  const rgba=new Uint8ClampedArray(largura*altura*4);
  const bytesLinha=Math.ceil(largura*comp*bpc/8);
  const amostra=(pixel,canal)=>{ // PDF alinha cada linha em bytes
    const x=pixel%largura, y=Math.floor(pixel/largura), dentro=x*comp+canal;
    if(bpc===8) return raw[y*bytesLinha+dentro]||0;
    if(bpc===16) return raw[y*bytesLinha+dentro*2]||0;
    const bit=dentro*bpc, byte=raw[y*bytesLinha+Math.floor(bit/8)]||0;
    const mascara=(1<<bpc)-1, valor=(byte>>(8-bpc-(bit%8)))&mascara;
    return Math.round(valor*255/mascara);
  };
  for(let i=0;i<largura*altura;i++){
    let r,g,bb;
    if(comp===1){ r=g=bb=amostra(i,0); }
    else if(comp===4){ const c=amostra(i,0)/255,mm=amostra(i,1)/255,y=amostra(i,2)/255,k=amostra(i,3)/255;
      r=255*(1-c)*(1-k); g=255*(1-mm)*(1-k); bb=255*(1-y)*(1-k); }
    else { r=amostra(i,0); g=amostra(i,1); bb=amostra(i,2); }
    rgba[i*4]=r; rgba[i*4+1]=g; rgba[i*4+2]=bb; rgba[i*4+3]=255;
  }
  return {data:rgba,width:largura,height:altura};
}
async function decodificarImagemPdf(img){
  try{
    if(img.filtro==='DCTDecode'){
      // JPEG embutido: decodifica com o proprio navegador (sem lib nova)
      if(typeof createImageBitmap==='undefined'||typeof document==='undefined') return null;
      const bmp=await createImageBitmap(new Blob([img.dados],{type:'image/jpeg'}));
      const cv=document.createElement('canvas'); cv.width=bmp.width; cv.height=bmp.height;
      const ctx=cv.getContext('2d'); ctx.drawImage(bmp,0,0);
      return ctx.getImageData(0,0,cv.width,cv.height);
    }
    let dados=img.dados;
    if(img.filtro==='FlateDecode'||img.filtro==='Fl'){
      if(typeof DecompressionStream==='undefined') return null;
      const ds=new DecompressionStream('deflate');
      dados=new Uint8Array(await new Response(new Blob([dados]).stream().pipeThrough(ds)).arrayBuffer());
    } else if(img.filtro && img.filtro!=='') return null; // filtro nao suportado: nao inventa
    return imagemPdfParaRgba(img,dados);
  }catch(e){ return null; }
}
function ampliarRgba(img,fator){
  const w=img.width*fator,h=img.height*fator,out=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const si=((Math.floor(y/fator)*img.width)+Math.floor(x/fator))*4, di=(y*w+x)*4;
    out[di]=img.data[si];out[di+1]=img.data[si+1];out[di+2]=img.data[si+2];out[di+3]=255;
  }
  return {data:out,width:w,height:h};
}
async function extrairQrsDePdfBytes(bytes,jsQrFn){
  const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes||[]);
  const achados=new Map(); const motivos=[];
  const texto=extrairTextoDePdfBytes(b);
  const qrTexto=processarEntradaQr(texto,'pdf');
  if(qrTexto) achados.set(qrTexto.chave,qrTexto);
  const lista=listarImagensPdf(b);
  if(!lista.valido) return {qrs:[],imagens:0,motivo:lista.motivo};
  for(const img of lista.imagens){
    const rgba=await decodificarImagemPdf(img);
    if(!rgba){ motivos.push('imagem_nao_decodificada_'+(img.filtro||'sem_filtro')); continue; }
    if(typeof jsQrFn!=='function'){ motivos.push('jsqr_indisponivel'); continue; }
    const tentativas=[rgba]; if(rgba.width<400) tentativas.push(ampliarRgba(rgba,3));
    for(const t of tentativas){
      try{ const lido=jsQrFn(t.data,t.width,t.height,{inversionAttempts:'attemptBoth'});
        if(lido&&lido.data){ const qr=processarEntradaQr(lido.data,'pdf-imagem');
          if(qr) achados.set(qr.chave,qr); }
      }catch(e){}
      if(achados.size) break;
    }
  }
  let paginasVetoriais=0;
  if(!achados.size){ const vet=await extrairQrsVetoriaisPdfBytes(b,jsQrFn);
    paginasVetoriais=vet.paginas; for(const qr of vet.qrs) achados.set(qr.chave,qr);
    for(const mm of (vet.motivos||[])) motivos.push(mm); }
  return {qrs:[...achados.values()],imagens:lista.imagens.length,paginasVetoriais,motivos};
}

/* v50.6 fechamento: fallback local/offline de renderizacao de pagina
   PDF para QR VETORIAL (retangulos/path preenchidos). Sem biblioteca
   nova e sem rede: interpreta content streams (plain/FlateDecode),
   operadores re/m/l/c/h, preenchimento f, B, cor g/rg/k, CTM cm,
   q/Q; rasteriza retangulos escuros da pagina (MediaBox) em RGBA e
   decodifica com jsQR local no mesmo processador central. Filtro ou
   construcao nao suportados nao inventam: motivo + entrada manual. */
function pdfBytesParaTexto(b){let t='';for(let i=0;i<b.length;i+=8192)t+=String.fromCharCode.apply(null,b.slice(i,i+8192));return t;}
async function inflarPdf(dados){
  if(typeof DecompressionStream==='undefined') return null;
  try{const ds=new DecompressionStream('deflate');
    return new Uint8Array(await new Response(new Blob([dados]).stream().pipeThrough(ds)).arrayBuffer());}
  catch(e){return null;}
}
async function listarStreamsConteudoPdf(bytes){
  const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes||[]);
  const txt=pdfBytesParaTexto(b); if(!txt.startsWith('%PDF-')) return {valido:false,streams:[],motivo:'pdf_invalido'};
  const streams=[]; const naoSuportados=[]; const re=/<<([\s\S]*?)>>\s*stream\r?\n/g; let m;
  while((m=re.exec(txt))&&streams.length<60){
    const dict=m[1]; if(/\/Subtype\s*\/Image/.test(dict)) continue;
    const ini=re.lastIndex, fim=txt.indexOf('endstream',ini); if(fim<0) continue;
    let dados=b.slice(ini,fim);
    while(dados.length&&(dados[dados.length-1]===10||dados[dados.length-1]===13)) dados=dados.slice(0,-1);
    const filtro=(dict.match(/\/Filter\s*(?:\[\s*)?\/(\w+)/)||[])[1]||'';
    if(filtro==='FlateDecode'||filtro==='Fl'){ const inf=await inflarPdf(dados); if(!inf) continue; dados=inf; }
    else if(filtro){ naoSuportados.push('filtro_nao_suportado_'+filtro); continue; }
    const texto=pdfBytesParaTexto(dados);
    if(/(?:^|\s)(?:re|m|l|cm|BT|Tj|Do)(?:\s|$)/.test(texto)) streams.push(texto);
  }
  const mb=txt.match(/\/MediaBox\s*\[\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*\]/);
  const caixa=mb?mb.slice(1).map(Number):[0,0,595,842];
  return {valido:true,streams,caixa,naoSuportados};
}
function rasterizarVetorPdf(conteudo,caixa){
  const [x0,y0,x1,y1]=caixa, largPt=Math.max(1,x1-x0), altPt=Math.max(1,y1-y0);
  const escala=Math.min(3,1400/Math.max(largPt,altPt));
  const W=Math.max(50,Math.round(largPt*escala)), H=Math.max(50,Math.round(altPt*escala));
  const rgba=new Uint8ClampedArray(W*H*4).fill(255);
  // matriz [a b c d e f]; ponto: x'=a*x+c*y+e, y'=b*x+d*y+f
  const mult=(m,n)=>[m[0]*n[0]+m[1]*n[2],m[0]*n[1]+m[1]*n[3],m[2]*n[0]+m[3]*n[2],m[2]*n[1]+m[3]*n[3],m[4]*n[0]+m[5]*n[2]+n[4],m[4]*n[1]+m[5]*n[3]+n[5]];
  let ctm=[1,0,0,1,0,0], cinza=0; const pilha=[]; let caminho=[];
  const ponto=(x,y)=>[ctm[0]*x+ctm[2]*y+ctm[4],ctm[1]*x+ctm[3]*y+ctm[5]];
  const pintarRet=(pts)=>{
    if(cinza>0.6) return; // so modulos escuros do QR
    const xs=pts.map(q=>q[0]),ys=pts.map(q=>q[1]);
    const px0=Math.max(0,Math.floor((Math.min(...xs)-x0)*escala)),px1=Math.min(W-1,Math.ceil((Math.max(...xs)-x0)*escala));
    const py0=Math.max(0,Math.floor((y1-Math.max(...ys))*escala)),py1=Math.min(H-1,Math.ceil((y1-Math.min(...ys))*escala));
    if(px1<px0||py1<py0||(px1-px0+1)*(py1-py0+1)>W*H*0.9) return;
    // Preenchimento poligonal exato (centro do pixel, ray casting):
    // rotacao/inclinacao via cm nao vira caixa delimitadora cheia.
    const dentro=(X,Y)=>{let d=false;for(let i=0,j=pts.length-1;i<pts.length;j=i++){
      const xi=pts[i][0],yi=pts[i][1],xj=pts[j][0],yj=pts[j][1];
      if(((yi>Y)!==(yj>Y))&&(X<(xj-xi)*(Y-yi)/((yj-yi)||1e-12)+xi)) d=!d;}return d;};
    for(let y=py0;y<=py1;y++)for(let x=px0;x<=px1;x++){
      const X=x0+(x+0.5)/escala, Y=y1-(y+0.5)/escala;
      if(!dentro(X,Y)) continue;
      const i=(y*W+x)*4;rgba[i]=rgba[i+1]=rgba[i+2]=0;rgba[i+3]=255;}
  };
  const tokens=String(conteudo).replace(/\((?:\\.|[^\\()])*\)/g,' (txt) ').match(/\[[^\]]*\]|\/[A-Za-z0-9]+|-?\d+(?:\.\d+)?|[A-Za-z*']+/g)||[];
  let nums=[];
  for(const tk of tokens){
    if(/^-?\d/.test(tk)){nums.push(Number(tk));continue;}
    if(tk.startsWith('/')||tk.startsWith('[')){nums=[];continue;}
    const op=tk;
    if(op==='q') pilha.push({ctm:[...ctm],cinza});
    else if(op==='Q'){const e=pilha.pop();if(e){ctm=e.ctm;cinza=e.cinza;}}
    else if(op==='cm'&&nums.length>=6) ctm=mult(nums.slice(-6),ctm);
    else if(op==='g'&&nums.length) cinza=nums[nums.length-1];
    else if(op==='rg'&&nums.length>=3) cinza=0.299*nums[nums.length-3]+0.587*nums[nums.length-2]+0.114*nums[nums.length-1];
    else if(op==='k'&&nums.length>=4) cinza=1-(1-Math.min(nums[nums.length-4],nums[nums.length-3],nums[nums.length-2]))*(1-nums[nums.length-1]);
    else if(op==='re'&&nums.length>=4){const [x,y,w,h]=nums.slice(-4);caminho.push([ponto(x,y),ponto(x+w,y),ponto(x+w,y+h),ponto(x,y+h)]);}
    else if((op==='m'||op==='l')&&nums.length>=2){const pt=ponto(nums[nums.length-2],nums[nums.length-1]);
      if(op==='m'||!caminho.length||caminho[caminho.length-1].fechado) caminho.push(Object.assign([pt],{poligono:true}));
      else caminho[caminho.length-1].push(pt);}
    else if(op==='c'&&nums.length>=6){const pt=ponto(nums[nums.length-2],nums[nums.length-1]);
      if(caminho.length) caminho[caminho.length-1].push(pt);}
    else if(op==='h'){if(caminho.length)caminho[caminho.length-1].fechado=true;}
    else if(op==='f'||op==='f*'||op==='B'||op==='B*'||op==='b'||op==='b*'){for(const sub of caminho)if(sub.length>=3)pintarRet(sub);caminho=[];}
    else if(op==='n'||op==='S'||op==='s') caminho=[];
    nums=[];
  }
  return {data:rgba,width:W,height:H};
}
async function extrairQrsVetoriaisPdfBytes(bytes,jsQrFn){
  const lista=await listarStreamsConteudoPdf(bytes);
  if(!lista.valido) return {qrs:[],paginas:0,motivo:lista.motivo};
  const achados=new Map(); let renderizadas=0;
  const motivos=[...(lista.naoSuportados||[])];
  for(const conteudo of lista.streams){
    if(/(?:^|\s)Do(?:\s|$)/.test(conteudo)) motivos.push('operador_nao_suportado_Do_form_xobject');
    if(/(?:^|\s)(?:W\*?|sh|gs|cs|sc|scn)(?:\s|$)/.test(conteudo)) motivos.push('operador_nao_suportado_clipping_shading_cor');
    if(!/(?:\bre\b|\bm\b[\s\S]*?\bf\b)/.test(conteudo)) continue;
    const rgba=rasterizarVetorPdf(conteudo,lista.caixa); renderizadas++;
    if(typeof jsQrFn!=='function') continue;
    for(const t of [rgba,ampliarRgba(rgba,2)]){
      try{const lido=jsQrFn(t.data,t.width,t.height,{inversionAttempts:'attemptBoth'});
        if(lido&&lido.data){const qr=processarEntradaQr(lido.data,'pdf-vetorial');if(qr)achados.set(qr.chave,qr);}}catch(e){}
      if(achados.size)break;
    }
    if(achados.size)break;
  }
  if(!achados.size&&!motivos.length) motivos.push('qr_vetorial_nao_legivel_ou_ausente');
  return {qrs:[...achados.values()],paginas:renderizadas,motivos:[...new Set(motivos)],
    motivo:achados.size?'':motivos[0]};
}

async function extrairQrDeArquivoPdf(arquivo){
  if(arquivo&&arquivo.size>15*1024*1024){ aviso('PDF maior que 15 MB. Use um PDF menor ou cole a chave.'); return null; }
  const bytes=new Uint8Array(await arquivo.arrayBuffer());
  let jsQrFn=(typeof window!=='undefined'&&window.jsQR)||null;
  if(!jsQrFn&&typeof carregarJsQr==='function'){ try{ jsQrFn=await comTimeout(carregarJsQr(),4000); }catch(e){} }
  const r=await extrairQrsDePdfBytes(bytes,jsQrFn);
  if(!r.qrs.length){ const inp=document.querySelector('#inputQrManual');
    aviso('Não consegui ler o QR deste PDF ('+((r.motivos||[]).join(', ')||r.motivo||'sem QR legível')+'). Cole abaixo a chave de 44 dígitos ou o endereço do QR.');
    if(inp){ inp.scrollIntoView({behavior:'smooth',block:'center'}); inp.focus(); }
    return null; }
  const qr=r.qrs[0]; qr.totalEncontrados=r.qrs.length; qr.imagensPdf=r.imagens;
  return qr;
}
function parseQrNfce(texto){
  if(!texto) return null;
  let chave='', dia='', vNF=null, url='';
  try{ const u=new URL(texto); url=texto;
    const p=u.searchParams.get('p');
    if(p){ const a=p.split('|'); if(/^\d{44}$/.test(a[0])){ chave=a[0];
      if(a.length>=6 && /^\d{1,2}$/.test(a[3])){ dia=a[3].padStart(2,'0'); vNF=parseFloat(String(a[4]).replace(',','.'))||null; } } }
    if(!chave){ const c=(u.searchParams.get('chNFe')||'').replace(/\D/g,''); if(/^\d{44}$/.test(c)) chave=c;
      const v=u.searchParams.get('vNF'); if(v) vNF=parseFloat(v.replace(',','.'))||null;
      const d=u.searchParams.get('dhEmi')||''; const m=decodeURIComponent(d).match(/(\d{4})-(\d{2})-(\d{2})/); if(m) dia=m[3]; }
  }catch(e){}
  if(!chave){ const m=String(texto).replace(/\D/g,'').match(/\d{44}/); if(m) chave=m[0]; }
  if(!chave||!chaveNfceValida(chave)) return null;
  if(!url) url=urlConsultaDaChave(chave);
  const cnpj=chave.slice(6,20), ano='20'+chave.slice(2,4), mes=chave.slice(4,6);
  return {chave,cnpj,ano,mes,dia,vNF,url,
    cnpjFmt:cnpj.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/,'$1.$2.$3/$4-$5')};
}
/* ===== ATLAS FASE 1: contrato PWA -> nativo Android (isolado, local) =====
   PWA detecta Android WebView; ao ler QR com chave44 de SC chama
   bipnota-atlas://sefaz?chave=...&registro=ID (navegacao interceptada
   SO na WebView principal; SEM addJavascriptInterface/bridge externa).
   O nativo valida chave+registro, abre a SEFAZ oficial SC em WebView
   visivel, o usuario valida manualmente (captcha nunca burlado) e so
   apos "Ja validei" o nativo extrai a DANFE e devolve o resultado
   vinculado a registro+chave por BipNotaAtlasReceberResultado.
   Fora do WebView (navegador/PWA instalado) nada muda: fluxo atual. */
function detectarAndroidWebView(ua,protocolo,caminho){
  const u=String(ua===undefined?(typeof navigator!=='undefined'?navigator.userAgent:''):ua||'');
  if(!/Android/i.test(u)) return false;
  if(/;\s*wv[;)]/i.test(u)) return true; // token padrao do Android WebView
  const p=String(protocolo===undefined?(typeof location!=='undefined'?location.protocol:''):protocolo||'');
  const c=String(caminho===undefined?(typeof location!=='undefined'?location.pathname:''):caminho||'');
  return p==='file:' && c.indexOf('/android_asset/')>=0;
}
function registroAtlasValido(registro){
  return /^[A-Za-z0-9_-]+$/.test(String(registro||'')) && String(registro).length<=64;
}
function chaveAtlasScValida(chave){
  const c=String(chave||'');
  // Fase 1 = SC (UF 42), NFC-e mod.65 ou NF-e mod.55, DV modulo 11.
  return c.length===44 && c.slice(0,2)==='42' &&
    (c.slice(20,22)==='65' || c.slice(20,22)==='55') && chaveNfceValida(c);
}
function montarUrlContratoAtlas(chave,registro){
  if(!chaveAtlasScValida(chave) || !registroAtlasValido(registro)) return '';
  return 'bipnota-atlas://sefaz?chave='+chave+'&registro='+encodeURIComponent(registro);
}
function solicitarSefazNativo(compra){
  if(!compra || !detectarAndroidWebView()) return false;
  const url=montarUrlContratoAtlas(compra.chaveNfce,compra.id);
  if(!url) return false;
  // Pendente DURAVEL e salvo ANTES de chamar o nativo: se o Android
  // matar o processo na SEFAZ, o registro continua visivel pendente.
  compra.pendente=true; compra.documentoGerencial=false;
  compra.itensPendentes=true;
  if(estaOffline()){
    // Sem internet a SEFAZ nao abre: estado explicito aguardando
    // conexao, pendente fora do saldo, sem navegar para o nativo.
    compra.statusCaptura='aguardando-conexao';
    compra.motivoPendente='Sem conexão agora. Cupom guardado pendente, aguardando conexão: quando a internet voltar, toque em Abrir a Secretaria da Fazenda.';
    salvar(); renderPendentes(); render();
    return false;
  }
  compra.statusCaptura='aguardando-validacao-sefaz';
  compra.motivoPendente='QR Code de SC lido e guardado. Valide as caixinhas na Secretaria da Fazenda, tire print da lista e volte para enviar o print (assistido por print/OCR ou manual).';
  salvar(); renderPendentes(); render();
  try{ location.href=url; }catch(e){ registrarErroDiagnostico('chamada nativa SEFAZ falhou'); return false; }
  return true;
}
function normalizarResultadoAtlas(entrada,compras){
  let r=entrada;
  if(typeof r==='string'){ try{ r=JSON.parse(r); }catch(e){ return {erro:'json_invalido'}; } }
  if(!r || typeof r!=='object' || r.ok!==true) return {erro:'resultado_nao_ok'};
  if(!registroAtlasValido(r.registro)) return {erro:'registro_invalido'};
  if(!chaveAtlasScValida(r.chave)) return {erro:'chave_invalida'};
  const compra=(compras||[]).find(c=>c.id===r.registro);
  if(!compra) return {erro:'registro_nao_encontrado'};
  if(compra.chaveNfce!==r.chave) return {erro:'chave_divergente_do_registro'};
  if(compra.statusCaptura==='duplicado') return {erro:'registro_duplicado'};
  if(!compra.pendente && !compra.itensPendentes && Number(compra.total)>0)
    return {erro:'registro_ja_totalizado'};
  const total=Number(r.total);
  if(!isFinite(total) || total<=0 || total>10000000) return {erro:'total_invalido'};
  if(!Array.isArray(r.itens) || !r.itens.length || r.itens.length>500) return {erro:'sem_itens'};
  const itens=[];
  for(const it of r.itens){
    const nome=String((it&&(it.descricao||it.nome))||'').replace(/\s+/g,' ').trim().slice(0,160);
    const valor=Number(it&&(it.valorTotal!==undefined?it.valorTotal:it.valor));
    if(nome.length<2 || !isFinite(valor) || valor<=0 || valor>10000000) return {erro:'item_invalido'};
    itens.push({nome:nome,valor:Math.round(valor*100)/100});
  }
  let data='';
  const dm=String(r.data||'').match(/^(\d\d)\/(\d\d)\/(\d\d\d\d)/);
  if(dm) data=dm[3]+'-'+dm[2]+'-'+dm[1];
  else if(/^\d\d\d\d-\d\d-\d\d/.test(String(r.data||''))) data=String(r.data).slice(0,10);
  return {compra:compra,dados:{loja:String(r.loja||'').replace(/\s+/g,' ').trim().slice(0,120),
    cnpj:String(r.cnpj||'').replace(/[^0-9.\/-]/g,'').slice(0,18),data:data,
    total:Math.round(total*100)/100,itens:itens,chave:r.chave}};
}
if(typeof window!=='undefined'){
  window.BipNotaAtlasReceberResultado=function(jsonString){
    try{
      const n=normalizarResultadoAtlas(jsonString,estado.compras);
      if(n.erro){ registrarErroDiagnostico('retorno nativo recusado: '+n.erro); return false; }
      if(!aplicarDanfeNaCompra(n.compra,n.dados)){
        // P14: divergencia soma x total mantem pendente visivel,
        // fora do saldo; grava e mostra o motivo, nao confirma.
        n.compra.pendente=true;
        if(n.compra.statusCaptura==='aguardando-validacao-sefaz') n.compra.statusCaptura='';
        salvar(); render();
        aviso('⚠️ '+(n.compra.motivoPendente||'Produtos recebidos, mas não confirmados. Cupom mantido pendente, fora do saldo.'));
        return false;
      }
      n.compra.origem='qr-sefaz-nativo-validado'; n.compra.statusCaptura='';
      n.compra.motivoPendente=n.compra.itensPendentes?n.compra.motivoPendente:'';
      salvar(); render();
      aviso('✅ Produtos da Fazenda recebidos e totalizados: '+BRL.format(n.compra.total)+'. Bipou, guardou!');
      return true;
    }catch(e){ registrarErroDiagnostico('retorno nativo falhou'); return false; }
  };
  window.BipNotaAtlasReceberErro=function(jsonString){
    try{
      let r=jsonString; if(typeof r==='string') r=JSON.parse(r);
      if(!r || !registroAtlasValido(r.registro) || !chaveAtlasScValida(r.chave)) return false;
      const compra=(estado.compras||[]).find(c=>c.id===r.registro);
      if(!compra || compra.chaveNfce!==r.chave) return false;
      // Erro/cancelamento NUNCA apaga nem totaliza: segue pendente visivel.
      compra.pendente=true; compra.documentoGerencial=false;
      if(compra.statusCaptura==='aguardando-validacao-sefaz') compra.statusCaptura='';
      compra.motivoPendente='A consulta na Secretaria da Fazenda não concluiu ('+String(r.codigo||'erro').replace(/[^a-z0-9_-]/gi,'').slice(0,40)+'). O cupom continua guardado pendente: toque em Abrir a Secretaria da Fazenda para tentar de novo.';
      salvar(); render();
      aviso('⏳ Cupom continua guardado pendente. Toque em Abrir a Secretaria da Fazenda quando quiser.');
      return true;
    }catch(e){ return false; }
  };
}

async function bitmapReduzido(arquivo,max=1400){
  const bmp=await createImageBitmap(arquivo);
  const esc=Math.min(1,max/Math.max(bmp.width,bmp.height));
  if(esc>=1) return bmp;
  const c=document.createElement('canvas'); c.width=Math.round(bmp.width*esc); c.height=Math.round(bmp.height*esc);
  c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
  return await createImageBitmap(c);
}
let jsqrPromise=null;
function carregarJsQr(){ if(window.jsQR) return Promise.resolve(window.jsQR);
  // ATLAS: jsQR 1.4.0 LOCAL (Apache-2.0, LICENSE-jsQR.txt) primeiro,
  // para ler QR offline; CDN oficial ja referenciado so como reserva.
  if(!jsqrPromise) jsqrPromise=new Promise((res,rej)=>{
    const tentar=(src,reserva)=>{ const s=document.createElement('script'); s.src=src;
      s.onload=()=>window.jsQR?res(window.jsQR):(reserva?tentar(reserva):rej(new Error('jsqr')));
      s.onerror=()=>{ if(reserva) tentar(reserva); else { jsqrPromise=null; registrarErroDiagnostico('jsQR nao carregou'); rej(new Error('jsqr')); } };
      document.head.appendChild(s); };
    tentar('jsQR.min.js?v='+APP_VERSAO,null); });
  return jsqrPromise; }
function comTimeout(promessa, ms){
  return Promise.race([promessa, new Promise((_,rej)=>setTimeout(()=>rej(new Error('timeout')),ms))]);
}
function canvasRecorte(bmp,x,y,w,h,maxLado){
  // Recorte ampliado: na foto aberta o QR fica pequeno; recortar a
  // metade/quadrante e ampliar ajuda nativo e jsQR a enxergar.
  // v42 AUDITORIA: maxLado negativo (contraste) gerava canvas 1x1 e a
  // variante nunca lia nada. Sinal = contraste; tamanho = modulo.
  const esc=Math.min(4, Math.abs(maxLado)/Math.max(w,h));
  const c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(w*esc)); c.height=Math.max(1,Math.round(h*esc));
  const ctx=c.getContext('2d',{willReadFrequently:true}); if(maxLado<0){ctx.filter='grayscale(1) contrast(1.6)';} ctx.drawImage(bmp,x,y,w,h,0,0,c.width,c.height);
  return c;
}
async function detectarQr(arquivo, soFiscal=true){
  const t0=performance.now(); let primeiro=null;
  const achou=(texto,via)=>{
    if(!texto) return null;
    const r={texto,ms:Math.round(performance.now()-t0),via};
    if(!soFiscal || parseQrNfce(texto)) return r; // QR fiscal: para na hora
    if(!primeiro) primeiro=r; return null;        // QR comum: guarda e segue procurando fiscal
  };
  // v33: foto grande de Samsung (4000px+) NUNCA vai inteira ao detector
  // nem em 11 variantes (v32: ate ~40s, Android suspende e nada conclui).
  // Reduz primeiro para 1600px respeitando a orientacao EXIF e tenta
  // so 4 variantes com orcamento curto: QR conclui em segundos.
  let bmp; try{ bmp=await createImageBitmap(arquivo,{imageOrientation:'from-image'}); }
  catch(e){ try{ bmp=await createImageBitmap(arquivo); }catch(e2){ return null; } }
  const W=bmp.width, H=bmp.height;
  // v41 (Kleber: foto pegou a borda e o app quis o cupom inteiro):
  // SO o QR da Fazenda importa. Recortes/zoom sobrepostos cobrem o
  // QR pequeno em qualquer canto/borda; cada recorte e ampliado
  // (ate 4x) para o detector enxergar os modulos. Nenhum OCR da
  // borda entra neste caminho.
  const rec=(nome,fx,fy,fw,fh,max=1400)=>[nome,()=>canvasRecorte(bmp,Math.floor(W*fx),Math.floor(H*fy),Math.ceil(W*fw),Math.ceil(H*fh),max)];
  const variantes=[
    rec('inteira-2000',0,0,1,1,2000),
    rec('centro-70',0.15,0.15,0.7,0.7), rec('centro-50',0.25,0.25,0.5,0.5),
    rec('inferior',0,0.4,1,0.6), rec('superior',0,0,1,0.6),
    rec('quad-se',0,0,0.62,0.62), rec('quad-sd',0.38,0,0.62,0.62),
    rec('quad-ie',0,0.38,0.62,0.62), rec('quad-id',0.38,0.38,0.62,0.62),
    rec('terco-inf',0,0.55,1,0.45), rec('terco-sup',0,0,1,0.45),
    rec('esq',0,0.2,0.6,0.6), rec('dir',0.4,0.2,0.6,0.6),
    rec('centro-35',0.325,0.325,0.35,0.35),
    rec('contraste-centro',0.1,0.1,0.8,0.8,-1400),
    rec('contraste-inf',0,0.4,1,0.6,-1400),
  ];
  try{ if('BarcodeDetector' in window){
    const det=new window.BarcodeDetector({formats:['qr_code']});
    for(const [nome,gerar] of variantes){
      try{
        const codes=await comTimeout(det.detect(gerar()),1200);
        for(const code of codes){ const r=achou(code.rawValue,'nativo-'+nome); if(r) return r; }
      }catch(e){}
    }
  }}catch(e){}
  // jsQR fallback DE VERDADE (v29: carregarJsQr existia mas nunca era
  // chamado). Mesmas escalas/recortes, com inversao tentada.
  try{
    const jsQR=await comTimeout(carregarJsQr(),4000);
    if(jsQR) for(const [nome,gerar] of variantes.slice(0,12)){
      try{
        const fonte=gerar();
        const cv=(fonte instanceof HTMLCanvasElement)?fonte:canvasRecorte(bmp,0,0,W,H,1600);
        const img=cv.getContext('2d',{willReadFrequently:true}).getImageData(0,0,cv.width,cv.height);
        const lido=jsQR(img.data,cv.width,cv.height,{inversionAttempts:'attemptBoth'});
        if(lido){ const r=achou(lido.data,'jsqr-'+nome); if(r) return r; }
      }catch(e){}
    }
  }catch(e){}
  return primeiro;
}
function aplicarQrNfce(qr,status){
  chaveNfceAtual=qr.chave; consultaSefazAtual=qr.url||'';
  if(!$('#fLoja').value) $('#fLoja').value='Loja CNPJ '+qr.cnpjFmt;
  if(qr.dia) $('#fData').value=`${qr.ano}-${qr.mes}-${qr.dia}`;
  if(qr.vNF) $('#fTotal').value=qr.vNF.toFixed(2);
  documentoGerencial=false;
  status.textContent='⚡ QR Code da NFC-e lido! Chave e CNPJ preenchidos'+(qr.vNF?', total lido do próprio QR':'')+
    '. Fluxo assistido: o BipNota NÃO consulta a Secretaria da Fazenda automaticamente. Toque em Abrir a Secretaria da Fazenda, valide as caixinhas de segurança e compartilhe/envie o print da lista de produtos; até conferir, a compra fica pendente, fora do saldo.';
  if(navigator.vibrate) navigator.vibrate(80);
}
/* ===== v22: fotografou, guardou, celular liberado =====
   Missão (Kleber 2026-12-22): basta fotografar o QR Code. A foto entra
   na fila local NA HORA, confirmação curta, câmera fecha e o usuário
   guarda o celular confiante. QR/OCR processam DEPOIS, em 2º plano.
   Captura de QR NUNCA dispara alarme gerencial. Gerencial só é marcado
   após o processamento, se não houver QR nem dados fiscais — e sem
   sirene em 2º plano (só selo no histórico para revisão). */
function renderFilaCapturas(){
  const el=document.querySelector('#statusFila'); if(!el) return;
  const n=(estado.filaCapturas||[]).length;
  el.textContent=n?('✅ '+n+' foto(s) guardada(s) — pode guardar o celular. Processando em segundo plano; o saldo atualiza ao voltar.'):'';
  el.classList.toggle('oculto',!n);
}
async function fotoParaDataUrl(arquivo,max=1400,qualidade=0.82){
  const bmp=await createImageBitmap(arquivo);
  const esc=Math.min(1,max/Math.max(bmp.width,bmp.height));
  const c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(bmp.width*esc)); c.height=Math.max(1,Math.round(bmp.height*esc));
  c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
  return c.toDataURL('image/jpeg',qualidade);
}
function dataUrlParaBlob(dataUrl){
  const [cab,b64]=String(dataUrl).split(','); const mime=(cab.match(/:(.*?);/)||[])[1]||'image/jpeg';
  const bin=atob(b64); const arr=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++) arr[i]=bin.charCodeAt(i);
  return new Blob([arr],{type:mime});
}
function extrairChaveDoTexto(texto){
  const bruto=String(texto||'');
  const agrupada=bruto.match(/(?:\d{4}[\s.]+){10}\d{4}/); // chave impressa em 11 grupos de 4
  if(agrupada) return agrupada[0].replace(/\D/g,'');
  const solta=bruto.match(/\b\d{44}\b/);
  return solta?solta[0]:'';
}
/* v35: total ROTULADO (contexto claro de total). É o único total que
   a leitura rápida em faixas aceita para parar cedo: preço de item,
   subtotal, troco ou recebido NUNCA viram total por esta via. Sem
   rótulo na faixa, a leitura cai para a foto inteira (comportamento
   antigo de extrairDoTexto), em vez de chutar um valor de item. */
function extrairTotalRotulado(texto){
  const linhas=String(texto||'').split('\n').map(l=>l.trim()).filter(Boolean);
  const rotulos=[/valor\s*total\s*(?:da\s*nota|do\s*cupom)/i,/valor\s*total/i,
    /total\s*a\s*pagar/i,/valor\s*a\s*pagar/i,/total\s*geral/i,
    /^\s*total\b/i,/vl\.?\s*total/i];
  for(const re of rotulos){
    for(let i=0;i<linhas.length;i++){
      const linha=linhas[i];
      if(!re.test(linha)||/subtotal|troco|recebido|total\s*vl/i.test(linha)) continue;
      const m=linha.match(/([\d.]+[,.]\d{2})\s*$/)||linha.match(/([\d.]+[,.]\d{2})/);
      if(m){ const v=parseValor(m[1]); if(v>0) return v; }
      // OCR às vezes quebra "VALOR TOTAL" e o valor em duas linhas.
      const prox=linhas[i+1]||'';
      const mp=prox.match(/^(?:R\$\s*)?([\d.]+[,.]\d{2})$/);
      if(mp){ const v=parseValor(mp[1]); if(v>0) return v; }
    }
  }
  return 0;
}
function extrairDoTexto(texto){
  const bruto=String(texto||'');
  const linhas=bruto.split('\n').map(l=>l.trim()).filter(Boolean);
  const cand=linhas.find(l=>l.length>2&&!/^\d/.test(l)&&!/cnpj|cpf|extrato|cupom|documento auxiliar|nota fiscal|gerencial|sem valor|danfe|sefaz|chave de acesso|consumidor/i.test(l));
  const data=bruto.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  // Total: linha rotulada primeiro (nunca subtotal/troco/recebido);
  // sem rotulo, ultimo valor monetario fora dessas linhas.
  let total=extrairTotalRotulado(bruto);
  if(!(total>0)){
    const valores=linhas.filter(l=>!/troco|recebido|subtotal|desconto|tributos|imposto/i.test(l))
      .flatMap(l=>[...l.matchAll(/([\d.]+,\d{2})/g)].map(m=>parseValor(m[1])));
    if(valores.length) total=valores[valores.length-1];
  }
  const itens=linhas.filter(l=>/[\d.]+,\d{2}\s*$/.test(l)&&!/total|troco|recebido/i.test(l)).slice(0,60)
    .map(l=>{ const m=l.match(/([\d.]+,\d{2})\s*$/);
      return {nome:l.replace(/[\d.]+,\d{2}\s*$/,'').trim(),valor:m?parseValor(m[1]):0}; })
    .filter(i=>i.nome);
  let pagamento='Outro';
  if(/pix/i.test(bruto)) pagamento='Pix';
  else if(/cr[eé]dito/i.test(bruto)) pagamento='Cartão de crédito';
  else if(/d[eé]bito/i.test(bruto)) pagamento='Cartão de débito';
  else if(/dinheiro|esp[eé]cie/i.test(bruto)) pagamento='Dinheiro';
  return {loja:cand?cand.slice(0,60):'',data:data?`${data[3]}-${data[2]}-${data[1]}`:hojeISO(),
    total,itens,pagamento,chave:extrairChaveDoTexto(bruto)};
}

/* ===== DANFE NFC-e: fluxo assistido (sem promessa de consulta automatica) =====
   Kleber: usuario fotografa o QR Code; fluxo ASSISTIDO na Secretaria
   da Fazenda (validacao humana + print/lista compartilhada).
   Sem endpoint oficial validado, consultarSefaz() nao chama rede
   nem simula sucesso. Captcha/Cloudflare NUNCA e burlado.
   OCR le somente a imagem ja guardada pelo consumidor. O parser
   abaixo e o espelho JS do parser do servidor, usado no texto OCR. */
function parseDanfeSefaz(texto){
  const bruto=String(texto||'').replace(/\u00a0/g,' ');
  const linhas=bruto.split('\n').map(l=>l.trim()).filter(Boolean);
  const cnpjM=bruto.match(/CNPJ:?\s*([\d.\/-]{14,18})/i);
  let loja='';
  const idxCnpj=linhas.findIndex(l=>/CNPJ/i.test(l));
  if(idxCnpj>0) loja=linhas[idxCnpj-1].replace(/\s+/g,' ').slice(0,70);
  if(!loja){ const d=extrairDoTexto(bruto); loja=d.loja||''; }
  const itens=[];
  // Formato DANFE SC: NOME (Codigo: N) / Qtde.. Total Vl. / valor
  // Texto colado pode vir em 1 linha ou quebrado; varre janelas.
  for(let i=0;i<linhas.length;i++){
    const m=linhas[i].match(/^(.*?)\s*\(C[\wó]{1,3}digo:?\s*[\w.-]+\s*\)\s*(?:Total\s*(?:V[lI1]\.?)?\s*[:.]?\s*([\d.]+[,.]\d{2}))?\s*$/i);
    if(!m) continue;
    const nome=m[1].trim(); if(!nome||/total/i.test(nome)) continue;
    let valor=m[2]?parseValor(m[2]):0;
    let quantidade=0, unidade='', valorUnitario=0;
    for(let j=i;j<Math.min(i+5,linhas.length);j++){
      const lj=linhas[j];
      const q=lj.match(/Qtde\.?\s*:?\s*([\d.]+,\d+|\d+)/i); if(q) quantidade=parseValor(q[1]);
      const u=lj.match(/Qtde\.?\s*:?\s*[\d.]+(?:,\d+)?\s*(UN|KG|G|L|ML|CX|PC|PCT|DZ|MT|M)\b/i);
      if(u) unidade=u[1].toUpperCase();
      const vu=lj.match(/Unidade\s*(?:V[lI1]\.?)\s*:?\s*([\d.]+[,.]\d{2})/i); if(vu) valorUnitario=parseValor(vu[1]);
      if(!valor){ const t=lj.match(/Total\s*(?:V[lI1]\.?)\s*[:.]?\s*([\d.]+[,.]\d{2})/i);
        if(t) valor=parseValor(t[1]); }
      if(!valor&&j>i){ const so=lj.match(/^([\d.]+[,.]\d{2})$/); if(so) valor=parseValor(so[1]); }
    }
    if(valor>0) itens.push({nome:nome.slice(0,80),valor,quantidade,unidade,valorUnitario});
  }
  // OCR do print: "NOME Total Vl. 4,19" na mesma linha
  if(!itens.length){
    for(const l of linhas){
      const m=l.match(/^(.{3,80}?)\s+Total\s*(?:V[lI1]\.?)\s*[:.]?\s*([\d.]+[,.]\d{2})\s*$/i);
      if(m&&!/valor total|total a pagar/i.test(m[1])) itens.push({nome:m[1].trim(),valor:parseValor(m[2])});
    }
  }
  // v50.8 [HISTORICO]: desconto vira item negativo p/ soma conferir com o total.
  const descM=bruto.match(/desconto\s*[:.]?\s*(?:R\$\s*)?-?\s*([\d.]+[,\.]\d{2})/i);
  if(descM&&parseValor(descM[1])>0&&itens.length&&!itens.some(i=>/desconto/i.test(i.nome)))
    itens.push({nome:'Desconto',valor:-parseValor(descM[1])});
  let total=0;
  const rotulos=[/valor\s*total\s*(?:da\s*nota|do\s*cupom)?\s*[:.]?\s*(?:R\$\s*)?([\d.]+[,.]\d{2})/i,
    /total\s*a\s*pagar\s*[:.]?\s*(?:R\$\s*)?([\d.]+[,.]\d{2})/i,
    /valor\s*a\s*pagar\s*[:.]?\s*(?:R\$\s*)?([\d.]+[,.]\d{2})/i];
  for(const re of rotulos){ const m=bruto.match(re); if(m){ total=parseValor(m[1]); if(total>0) break; } }
  const somaItens=Math.round(itens.reduce((a,i)=>a+i.valor,0)*100)/100;
  // P14: total derivado da soma NAO e conferencia independente;
  // marca para aplicarDanfeNaCompra manter pendente ate vir o total.
  const totalEhSomaItens=!(total>0)&&somaItens>0;
  if(totalEhSomaItens) total=somaItens;
  const dataM=bruto.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  let pagamento='Outro';
  if(/pix/i.test(bruto)) pagamento='Pix';
  else if(/cr[eé]dito/i.test(bruto)) pagamento='Cartão de crédito';
  else if(/d[eé]bito/i.test(bruto)) pagamento='Cartão de débito';
  else if(/dinheiro|esp[eé]cie/i.test(bruto)) pagamento='Dinheiro';
  return {loja,cnpj:cnpjM?cnpjM[1]:'',itens,total,somaItens,totalEhSomaItens,
    data:dataM?`${dataM[3]}-${dataM[2]}-${dataM[1]}`:'',
    pagamento,chave:extrairChaveDoTexto(bruto)};
}
function aplicarDanfeNaCompra(compra,dados){
  if(!compra||!dados||!(dados.total>0)) return false;
  // v50-SC integridade: chave divergente/invalida NUNCA totaliza nem altera a compra.
  if(dados.chave){ if(!ufDaChave(dados.chave)) return false;
    if(compra.chaveNfce && compra.chaveNfce!==dados.chave){ compra.pendente=true; compra.motivoPendente='Chave da consulta diverge da chave fotografada. Mantido pendente, fora do saldo.'; return false; } }
  if(compra.chaveNfce && !ufDaChave(compra.chaveNfce)) return false;
  if(dados.loja) compra.loja=dados.loja;
  if(dados.itens&&dados.itens.length){
    // v42: lista longa = varios prints; mescla sem duplicar item igual.
    const existentes=Array.isArray(compra.itens)?compra.itens:[];
    const chaveItem=(i)=>String(i.nome||'').toLowerCase().trim()+'|'+Number(i.valor||0).toFixed(2);
    // Multiset: preserva itens iguais legitimos; so remove a sobreposicao
    // exata ja existente (mesma linha relida em print seguinte).
    const contagem=new Map();
    for(const i of existentes) contagem.set(chaveItem(i),(contagem.get(chaveItem(i))||0)+1);
    const novos=[];
    for(const i of dados.itens){ const k=chaveItem(i); const n=contagem.get(k)||0;
      if(n>0) contagem.set(k,n-1); else novos.push(i); }
    compra.itens=existentes.concat(novos);
  }
  if(dados.data) compra.data=dados.data;
  if(dados.pagamento&&dados.pagamento!=='Outro') compra.pagamento=dados.pagamento;
  if(dados.chave&&!compra.chaveNfce) compra.chaveNfce=dados.chave;
  if(dados.cnpj) compra.cnpjLoja=dados.cnpj;
  if(dados.endereco) compra.enderecoLoja=dados.endereco;
  compra.total=Math.round(Number(dados.total)*100)/100;
  compra.documentoGerencial=false;
  /* P14 AUDITORIA: com itens, soma x total TEM que conferir (lista
     mesclada de varios prints incluida). Divergencia ou total
     derivado da soma: mantem PENDENTE, nao confirma, fora do saldo;
     so confirma quando a lista completa conferir ou a pessoa
     confirmar o total conferido na tela. */
  if(compra.itens&&compra.itens.length){
    const conf=conferirSomaItens(compra.itens,compra.total);
    if(dados.totalEhSomaItens||!conf.confere){
      compra.pendente=true; compra.itensPendentes=true;
      compra.divergenciaSoma={somaItens:conf.soma,total:conf.total,diferenca:conf.diferenca};
      if(compra.statusCaptura==='aguardando-validacao-sefaz') compra.statusCaptura='';
      const fmt=(v)=>'R$ '+Number(v).toFixed(2).replace('.',',');
      compra.motivoPendente=dados.totalEhSomaItens
        ? 'Lista de produtos guardada (soma '+fmt(conf.soma)+'), mas falta o valor total do cupom para conferir. Mantido pendente, fora do saldo: envie o print/consulta com o total ou confirme o total conferido abaixo.'
        : 'Soma dos itens ('+fmt(conf.soma)+') não confere com o total do cupom ('+fmt(conf.total)+'), diferença de '+fmt(conf.diferenca)+'. Mantido pendente, fora do saldo: envie a lista completa da Fazenda ou confirme o total conferido abaixo.';
      const od=String(dados.origem||'').toLowerCase(); compra.fonteDados=/teste|sintetic|fixture/.test(od)?'teste':/ocr/.test(od)?'ocr':(compra.fonteDados==='teste'?'teste':'documento');
      return false;
    }
    compra.divergenciaSoma=null;
  }
  compra.itensPendentes=!(compra.itens&&compra.itens.length);
  compra.pendente=false; compra.statusCaptura='';
  compra.motivoPendente=compra.itensPendentes?'Total guardado, mas a lista de produtos ainda nao veio. Abra a Secretaria da Fazenda, valide as 2 caixinhas e envie o print da lista.':'';
  const origemDados=String(dados.origem||'').toLowerCase();
  if(/teste|sintetic|fixture|simulad/.test(origemDados)){ compra.origem='documento-teste-sintetico'; compra.fonteDados='teste'; }
  else if(['sefaz-oficial','xml-autorizado','consulta-oficial'].includes(origemDados)){ compra.origem='consulta-oficial-comprovada'; compra.fonteDados='oficial'; }
  else if(/ocr/.test(origemDados)){ compra.origem=origemDados; compra.fonteDados='ocr'; }
  else { compra.origem=origemDados||'documento-importado'; if(compra.fonteDados!=='teste') compra.fonteDados='documento'; } // documento assistido/print nunca vira OFICIAL
  registrarHistorico(compra,'dados aplicados: '+rotuloFonteDados(compra));
  return true;
}

/* v50-SC OCR legitimo: usa SOMENTE a imagem que o usuario ja capturou/
   selecionou. Nao pede cupom inteiro como fluxo normal, nao inventa:
   totaliza apenas com total rotulado independente e, havendo itens,
   soma conferindo (P14). Chave OCR divergente rejeita sem alterar. */
function aplicarOcrNaCompra(compra,texto){
  if(!compra||!String(texto||'').trim()) return false;
  const dados=parseDanfeSefaz(texto); dados.origem='ocr-imagem';
  if(!(dados.total>0)||dados.totalEhSomaItens) return false;
  if(dados.chave&&!ufDaChave(dados.chave)) return false;
  if(compra.chaveNfce&&dados.chave&&compra.chaveNfce!==dados.chave) return false;
  if(dados.itens&&dados.itens.length){
    const conf=conferirSomaItens(dados.itens,dados.total);
    if(!conf.confere){ compra.pendente=true; compra.fonteDados='ocr';
      compra.motivoPendente='OCR leu itens/total mas a soma não confere: mantido pendente, fora do saldo, até conferir ou completar manualmente.';
      return false; }
  }
  const ok=aplicarDanfeNaCompra(compra,dados);
  if(ok||compra.total>0){ compra.origem='qr-ocr-imagem-capturada'; compra.fonteDados='ocr'; registrarHistorico(compra,'dados extraidos por OCR da imagem capturada'); }
  return ok;
}
async function tentarOcrImagemCapturada(compra,arquivo){
  try{
    const texto=await lerTextoRapido(arquivo);
    return aplicarOcrNaCompra(compra,texto);
  }catch(e){ return false; }
}

/* v35 VELOCIDADE (Kleber 22/12 22:19: cupom inteiro fotografado e a
   espera do OCR foi "uma tripa muito grande"). Causa v33/v34: foto
   inteira 1400px em PNG no Tesseract, com download do CDN/modelo na
   primeira vez, ANTES da consulta SEFAZ. Agora: SEFAZ primeiro (em
   processarItemFila), Tesseract aquecido em idle ao abrir o app, e
   OCR só do total em faixas menores em JPEG, parando no primeiro
   total rotulado. Foto inteira só como último recurso. */
function faixasTotalOCR(){
  // Frações da altura da foto onde o total costuma estar no cupom
  // inteiro (depois dos itens, antes da chave/QR no rodapé). Faixas
  // sobrepostas: a 1ª cobre o caso comum; a 2ª, cupom com poucos
  // itens (total mais alto). Cada faixa tem ~45% dos pixels da foto.
  return [
    {nome:'faixa-inferior', y0:0.45, y1:0.90},
    {nome:'faixa-meio', y0:0.20, y1:0.65}
  ];
}
async function textoNativoDaFoto(arquivo){
  try{
    if('TextDetector' in window){
      const bmp=await bitmapReduzido(arquivo,1600);
      const blocos=await comTimeout(new window.TextDetector().detect(bmp),3500);
      return blocos.map(b=>b.rawValue).join('\n');
    }
  }catch(e){}
  return '';
}
async function lerTextoRapido(arquivo){
  // Texto INTEIRO (print DANFE, documento sem QR/gerencial): v33
  // TextDetector nao existe no Chrome Android/Samsung, entao o caminho
  // real e Tesseract — agora JPEG 1200px (era PNG 1400px) e teto 25s.
  const nativo=await textoNativoDaFoto(arquivo);
  if(nativo.trim()) return nativo;
  try{
    if(navigator.onLine===false) return '';
    return await comTimeout(lerComTesseract(arquivo,null,{largura:1600,timeout:30000}),35000);
  }catch(e){ return ''; }
}
async function lerTotalDaFoto(arquivo){
  // Só o TOTAL do cupom fiscal (QR já lido, SEFAZ sem total): lê
  // faixas menores e para no primeiro total rotulado. Sem rótulo nas
  // faixas, lê a foto inteira (nunca aceita preço de item como total
  // pela via rápida). Retorna {texto,total,via}.
  const t0=Date.now();
  const fim=(texto,total,via)=>{
    try{ if(typeof window!=='undefined') window.__bipnotaOcr={via,total,ms:Date.now()-t0}; }catch(e){}
    return {texto:texto||'',total:total||0,via};
  };
  const nativo=await textoNativoDaFoto(arquivo);
  const totalNativo=nativo.trim()?extrairTotalRotulado(nativo):0;
  if(totalNativo>0) return fim(nativo,totalNativo,'nativo');
  if(typeof navigator!=='undefined'&&navigator.onLine===false)
    return fim(nativo,0,nativo.trim()?'nativo-sem-rotulo':'offline');
  try{ await comTimeout(carregarTesseract(),8000); }
  catch(e){ return fim(nativo,0,nativo.trim()?'nativo-sem-rotulo':'sem-ocr'); }
  let textoFaixas='';
  for(const faixa of faixasTotalOCR()){
    try{
      const texto=await lerComTesseract(arquivo,null,
        {faixa,largura:1000,timeout:8000});
      if(texto.trim().length>textoFaixas.length) textoFaixas=texto;
      const total=texto.trim()?extrairTotalRotulado(texto):0;
      if(total>0) return fim(texto,total,faixa.nome);
    }catch(e){/* faixa falhou/demorou: tenta a próxima */}
  }
  // v36: foto só do QR Code não contém valor impresso. Se as faixas
  // quase não têm texto, ler a foto inteira só queima tempo/bateria
  // e nunca inventa total: encerra e o pendente pede refoto inteira.
  if(textoFaixas.trim().length<25) return fim(textoFaixas,0,'foto-so-qr-sem-valor');
  try{
    const texto=await lerComTesseract(arquivo,null,{largura:1200,timeout:15000});
    if(texto.trim()) return fim(texto,extrairTotalRotulado(texto),'inteira');
  }catch(e){}
  return fim(nativo,0,nativo.trim()?'nativo-sem-rotulo':'sem-texto');
}
let processandoFila=false;
function compraDaCaptura(item){
  return (estado.compras||[]).find(c=>c.id===item.compraId);
}

/* ===== v25: recuperação de capturas antigas (urgente) =====
   Print Kleber 2026-12-22 21:09: total R$ 0,00, "Nenhuma compra",
   nenhum pendente — os 2 cupons fotografados em v20/v21 sumiram.
   Causa: antes da v22 a foto ia para o formulário/OCR e NADA era
   salvo sem enviar o formulário; não havia fila nem registro.
   v25 audita todo o armazenamento local: qualquer captura/fila/foto
   antiga vira registro visível; se a foto se perdeu e a pessoa já
   usava o app sem nenhuma compra, fica 1 registro pendente
   recuperável (refotografar/completar), com botão para outro. */
function novoRegistroRecuperado(){
  return {id:novoId('c'),usuario:(pessoas()[0]||'Titular'),
    loja:'Cupom fotografado — recuperar',data:hojeISO(),total:0,pagamento:'Outro',
    categoria:'Outros',itens:[],origem:'recuperado-v25',pendente:true,documentoGerencial:false,
    partes:1,chaveNfce:'',consultaSefaz:'',statusCaptura:'recuperado',foto:''};
}
function dataValidaISO(d){ if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false; const [a,m,dia]=d.split('-').map(Number); const dt=new Date(Date.UTC(a,m-1,dia)); return dt.getUTCFullYear()===a&&dt.getUTCMonth()===m-1&&dt.getUTCDate()===dia; }
function auditarArmazenamentoAntigo(){
  // Procura capturas em outras chaves do localStorage (versões/formas
  // antigas): objetos com foto dataURL, chave NFC-e ou fila.
  const achados=[];
  try{
    for(let i=0;i<localStorage.length;i++){
      const k=localStorage.key(i);
      if(!k||k===CHAVE||!/bipnota|cupom|captura|fila|foto/i.test(k)) continue;
      let v=null; try{ v=JSON.parse(localStorage.getItem(k)); }catch(e){ continue; }
      const pilha=[v]; let guarda=0;
      while(pilha.length&&guarda++<500){
        const o=pilha.pop();
        if(Array.isArray(o)){ for(const x of o) pilha.push(x); continue; }
        if(o&&typeof o==='object'){
          const foto=typeof o.foto==='string'&&o.foto.startsWith('data:image')?o.foto:'';
          const chave=typeof o.chaveNfce==='string'&&/^\d{44}$/.test(o.chaveNfce)?o.chaveNfce:'';
          if(foto||chave) achados.push({foto,chave,data:dataValidaISO(o.data)?o.data:hojeISO(),total:Number(o.total)||0,loja:o.loja||''});
          for(const x of Object.values(o)) if(x&&typeof x==='object') pilha.push(x);
        }
      }
    }
  }catch(e){}
  return achados;
}
function migrarCapturasAntigas(){
  let mudou=false;
  estado.compras=estado.compras||[]; estado.filaCapturas=estado.filaCapturas||[];
  // 1) Compras pendentes com data inválida/fora do mês ficavam
  //    invisíveis no total: normaliza a data e garante pendente.
  for(const c of estado.compras){
    if(!dataValidaISO(c.data)){ c.data=hojeISO(); mudou=true; }
    if(!(Number(c.total)>0)&&c.statusCaptura!=='duplicado'&&!c.pendente){ c.pendente=true; mudou=true; }
  }
  // 2) Fila antiga sem registro visível (v22/v23) -> registro já.
  for(const item of estado.filaCapturas){
    if(item.compraId&&compraDaCaptura(item)) continue;
    const compra={id:novoId('c'),usuario:(pessoas()[0]||'Titular'),
      loja:'Cupom fotografado — processando',data:dataValidaISO(item.data)?item.data:hojeISO(),total:0,
      pagamento:'Outro',categoria:'Outros',itens:[],origem:'foto',pendente:true,documentoGerencial:false,
      partes:1,chaveNfce:'',consultaSefaz:'',statusCaptura:item.foto?'processando':'erro-foto',foto:item.foto||''};
    estado.compras.push(compra); item.compraId=compra.id; mudou=true;
  }
  // 3) Capturas em outras chaves do aparelho -> registros visíveis.
  if(!estado.recuperacaoV25){
    for(const a of auditarArmazenamentoAntigo()){
      if(a.chave&&estado.compras.some(c=>c.chaveNfce===a.chave)) continue;
      if(a.foto&&estado.compras.some(c=>c.foto===a.foto)) continue;
      const compra=novoRegistroRecuperado();
      compra.data=a.data; compra.foto=a.foto; compra.chaveNfce=a.chave;
      compra.loja=a.loja||(a.foto?'Cupom fotografado — processando':'Cupom fotografado — recuperar');
      compra.statusCaptura=a.foto?'processando':'recuperado';
      if(a.total>0){ compra.total=a.total; compra.pendente=false; compra.statusCaptura=''; }
      estado.compras.push(compra);
      if(a.foto&&!(a.total>0)) estado.filaCapturas.push({id:novoId('cap'),compraId:compra.id,data:compra.data,status:'guardado',foto:a.foto});
      mudou=true;
    }
    // 4) Foto perdida (caso Kleber): já usava o app, zero compras e
    //    zero fila -> 1 registro pendente recuperável, uma única vez.
    const jaUsava=!!(estado.cadastroInicial||estado.acesso||estado.ultimaVersaoVista);
    if(jaUsava&&!estado.compras.length&&!estado.filaCapturas.length){
      estado.compras.push(novoRegistroRecuperado()); mudou=true;
    }
    estado.recuperacaoV25=true; mudou=true;
  }
  if(mudou){ try{ salvar(); }catch(e){} }
  return mudou;
}
/* v24: cupons presos na fila antiga (v22/v23, sem registro visível)
   ganham registro imediato ao abrir — nada fica invisível. */
function recuperarFilaAntiga(){
  migrarCapturasAntigas();
  let mudou=false;
  for(const item of (estado.filaCapturas||[])){
    if(item.compraId && compraDaCaptura(item)) continue;
    const compra={id:novoId('c'),usuario:(pessoas()[0]||'Titular'),
      loja:'Cupom fotografado — processando',data:item.data||hojeISO(),total:0,pagamento:'Outro',
      categoria:'Outros',itens:[],origem:'foto',pendente:true,documentoGerencial:false,partes:1,
      chaveNfce:'',consultaSefaz:'',statusCaptura:item.foto?'processando':'erro-foto',
      foto:item.foto||''};
    estado.compras.push(compra); item.compraId=compra.id; mudou=true;
  }
  if(mudou){ try{ salvar(); }catch(e){} }
}
async function miniaturaDe(dataUrl){
  try{ return await fotoParaDataUrl(dataUrlParaBlob(dataUrl),420,0.62); }catch(e){ return ''; }
}

/* v31: foto persistida em IndexedDB (fechar o app nao perde mais) +
   consulta SEFAZ via servidor bipnota.com (QR online nao traz valor;
   o valor esta na consulta da Secretaria da Fazenda). */
function idbFotos(){return new Promise((res,rej)=>{try{const r=indexedDB.open('bipnota-fotos',1);
  r.onupgradeneeded=()=>r.result.createObjectStore('fotos');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);}catch(e){rej(e);}});}
/* v47 backup: cache de sessao das fotos ORIGINAIS (base64+sha256).
   montarBackupExportavel e sincrono e nao consegue ler o IndexedDB;
   sem cache ele exportava so miniatura. Guardar/ler/coletar alimenta
   o cache; _idsOriginaisConhecidos (null=desconhecido) diz se o cache
   cobre TODOS os originais do IDB. Exportar usa o cache so quando
   completo; incompleto/desconhecido coleta do IDB (async, completo).
   Falha de cache nunca finge backup completo: forca a coleta. */
const _cacheOriginaisBackup=new Map();
let _idsOriginaisConhecidos=null;
async function cachearOriginalBackup(id,blob,preCacheado){
  try{
    if(!blob||typeof blob.arrayBuffer!=='function') return false;
    // Importacao ja tem base64+hash validados: nao recalcula.
    const [base64,sha256]=preCacheado&&preCacheado.base64
      ? [preCacheado.base64,String(preCacheado.sha256||'')]
      : await Promise.all([blobParaBase64(blob),sha256HexDeBlob(blob)]);
    _cacheOriginaisBackup.set(String(id),{id:String(id),compraId:'',
      tipo:blob.type||'image/jpeg',tamanho:blob.size||0,sha256,base64});
    return true;
  }catch(e){ return false; }
}
function cacheOriginaisCompleto(){
  // Igualdade EXATA: cache com foto que os ids conhecidos nao tem
  // (corrida guardar x leitura inicial das chaves) nao e completo.
  return !!_idsOriginaisConhecidos &&
    _cacheOriginaisBackup.size===_idsOriginaisConhecidos.size &&
    [..._idsOriginaisConhecidos].every((id)=>_cacheOriginaisBackup.has(id));
}
async function atualizarIdsOriginaisConhecidos(){
  try{ const db=await idbFotos();
    const chaves=await new Promise((res,rej)=>{
      const rq=db.transaction('fotos').objectStore('fotos').getAllKeys();
      rq.onsuccess=()=>res(rq.result||[]); rq.onerror=()=>rej(rq.error); });
    _idsOriginaisConhecidos=new Set(chaves.map(String));
  }catch(e){ _idsOriginaisConhecidos=null; }
  return _idsOriginaisConhecidos;
}
async function idbGuardarFoto(id,blob,preCacheado){const db=await idbFotos();
  await new Promise((res,rej)=>{
    const tx=db.transaction('fotos','readwrite');tx.objectStore('fotos').put(blob,id);
    tx.oncomplete=()=>res(true);tx.onerror=()=>rej(tx.error);});
  if(_idsOriginaisConhecidos) _idsOriginaisConhecidos.add(String(id));
  await cachearOriginalBackup(id,blob,preCacheado); // falha aqui = exportar coleta do IDB
  return true;}
async function idbLerFoto(id){const db=await idbFotos();const blob=await new Promise((res,rej)=>{
  const rq=db.transaction('fotos').objectStore('fotos').get(id);
  rq.onsuccess=()=>res(rq.result||null);rq.onerror=()=>rej(rq.error);});
  if(blob) cachearOriginalBackup(id,blob); // fundo: nao atrasa a leitura
  return blob;}
async function idbApagarFoto(id){try{const db=await idbFotos();
  await new Promise((res,rej)=>{const tx=db.transaction('fotos','readwrite');
    tx.objectStore('fotos').delete(id); tx.oncomplete=res; tx.onerror=()=>rej(tx.error);});
  _cacheOriginaisBackup.delete(String(id));
  if(_idsOriginaisConhecidos) _idsOriginaisConhecidos.delete(String(id));
  return true;}catch(e){ return false; }}
async function idbListarFotos(){ const db=await idbFotos();
  return new Promise((res,rej)=>{ const store=db.transaction('fotos').objectStore('fotos');
    const chaves=store.getAllKeys(), valores=store.getAll(); let k=null,v=null;
    const pronto=()=>{ if(k&&v) res(k.map((id,i)=>({id:String(id),blob:v[i]}))); };
    chaves.onsuccess=()=>{k=chaves.result;pronto();};
    valores.onsuccess=()=>{v=valores.result;pronto();};
    chaves.onerror=valores.onerror=()=>rej(chaves.error||valores.error); }); }
function avisarQuotaFoto(){ aviso('⚠️ Sem espaço para guardar a foto original neste celular. NÃO apaguei nenhuma foto antiga: o registro fica pendente com a miniatura. Exporte o backup e libere espaço.'); }
async function consultarSefaz(url,timeoutMs=22000){
  /* ORDEM UNICA V50.7 [HISTORICO]: nao ha endpoint oficial SEF-SC funcional e
     validado neste ambiente (consulta oficial = BLOCKED_EXTERNAL).
     Portanto NAO executa chamada ficticia, NAO simula sucesso e NAO
     burla Cloudflare/captcha/certificado. Retorna diagnostico
     nomeado; quem chama mantem a compra PENDENTE (fora do saldo) e
     guia pelo fluxo assistido: abrir a Secretaria da Fazenda,
     validar as caixinhas e compartilhar/enviar o print da lista. */
  if(!url) return null;
  if(estaOffline()) return {erro:'sem conexão',codigo:'aguardando-conexao'};
  const chave=(String(url).match(/\d{44}/)||[])[0]||'';
  const uf=ufDaChave(chave); if(!uf) return {erro:'chave invalida ou UF nao reconhecida',codigo:'chave-invalida'};
  try{ const u=new URL(url); if(u.protocol!=='https:'||!/\.gov\.br$/i.test(u.hostname))
    return {erro:'URL nao oficial',codigo:'url-nao-oficial'}; }catch(e){ return {erro:'URL invalida',codigo:'url-nao-oficial'}; }
  return {erro:'consulta oficial automática não validada; use o fluxo assistido na Secretaria da Fazenda ('+uf.sigla+': '+uf.suporte+')',codigo:'consulta-assistida',assistida:true,uf,urlConsulta:urlConsultaDaChave(chave)};
}
async function processarItemFila(item){
  const _compraFila=compraDaCaptura(item); if(_compraFila){_compraFila.tentativasProcessamento=(Number(_compraFila.tentativasProcessamento)||0)+1;_compraFila.processandoDesde=Date.now();registrarHistorico(_compraFila,'processamento iniciado');}
  const compra=compraDaCaptura(item);
  if(!compra) return;
  compra.documentoGerencial=false; // v30: so vira gerencial no unico caminho de alarme
  let fonte=item.arquivo||item.foto||compra.foto||'';
  if(!fonte){ try{ fonte=await idbLerFoto(item.id)||''; }catch(e){} }
  if(!fonte){
    // v42 AUDITORIA: retry sem foto apagava o pendente da Fazenda
    // (erro-foto). Com chave/consulta, tenta o servidor direto e
    // preserva pendente + botao das 2 validacoes.
    const urlDireta=compra.consultaSefaz||urlConsultaDaChave(compra.chaveNfce);
    if(urlDireta){
      compra.consultaSefaz=urlDireta;
      const sefaz=await consultarSefaz(urlDireta,22000);
      if(sefaz&&Number(sefaz.total)>0) aplicarDanfeNaCompra(compra,sefaz);
      else{ compra.pendente=true;
        compra.statusCaptura=(sefaz&&sefaz.codigo)==='aguardando-conexao'?'aguardando-conexao':'';
        compra.diagnosticoSefaz=(sefaz&&sefaz.codigo)||'';
        compra.motivoPendente=compra.statusCaptura==='aguardando-conexao'
          ? 'Sem conexão agora. Cupom guardado pendente, aguardando conexão: quando a internet voltar, toque em Abrir a Secretaria da Fazenda.'
          : 'QR Code fiscal guardado. Toque em Abrir a Secretaria da Fazenda, valide as 2 caixinhas e envie o print da lista de produtos.'; }
      return;
    }
    compra.statusCaptura='erro-foto'; compra.loja='Cupom fotografado — completar'; compra.motivoPendente='A foto não ficou guardada neste celular. Refotografe o QR Code ou complete o valor aqui.'; return; }
  const arquivo=typeof fonte==='string'?dataUrlParaBlob(fonte):fonte;
  const totalManual=Number(compra.total)>0?Number(compra.total):0; // usuario ja completou na tela
  const qr=await detectarQr(arquivo);
  const nfce=qr&&parseQrNfce(qr.texto);
  if(nfce){
    // QR FISCAL LIDO: nunca alarme gerencial, aconteca o que acontecer.
    const originalDup=aplicarDedupChave(estado.compras,compra,nfce.chave); const dup=!!originalDup;
    compra.chaveNfce=nfce.chave; compra.consultaSefaz=nfce.url||'';
    compra.loja='Loja CNPJ '+nfce.cnpjFmt;
    if(nfce.dia) compra.data=`${nfce.ano}-${nfce.mes}-${nfce.dia}`;
    compra.origem='foto-qr'; compra.documentoGerencial=false;
    if(dup){ compra.statusCaptura='duplicado'; compra.pendente=true; compra.total=0; compra.removerDuplicado=true;
      // v36: refoto do mesmo cupom inteiro nao pode ficar presa como
      // duplicado enquanto o primeiro segue pendente sem valor:
      // o total lido desta foto entra no registro original.
      const original=originalDup;
      // v41: duplicado nunca le a borda (sem OCR): o original segue
      // pendente visivel com o botao da Fazenda.
      if(original&&original.pendente&&!(Number(original.total)>0))
        original.motivoPendente='QR Code fiscal guardado. Toque em Abrir a Secretaria da Fazenda, valide as duas caixinhas e compartilhe a lista de produtos para o BipNota.';
    }
    else if(detectarAndroidWebView() && chaveAtlasScValida(nfce.chave)){
      // FASE 1: leu QR chave44 SC dentro do app -> pendente salvo e
      // SEFAZ oficial abre no nativo p/ validacao MANUAL do usuario.
      if(nfce.vNF) compra.total=totalManual||nfce.vNF;
      if(!solicitarSefazNativo(compra)&&compra.statusCaptura!=='aguardando-conexao'){
        compra.pendente=true; compra.statusCaptura='';
        compra.motivoPendente='QR Code fiscal guardado. Toque em Abrir a Secretaria da Fazenda, valide as caixinhas, tire print da lista e volte para enviar o print (assistido por print/OCR ou manual).';
      }
    }
    else if(nfce.vNF){
      // v42 AUDITORIA: QR offline traz total mas NAO itens; totalizar
      // e parar perdia a lista. Totaliza e busca os itens na Fazenda.
      compra.total=totalManual||nfce.vNF; compra.pendente=false; compra.statusCaptura='';
      compra.itensPendentes=true;
      compra.motivoPendente='Total guardado, mas a lista de produtos ainda nao veio. Abra a Secretaria da Fazenda, valide as 2 caixinhas e envie o print da lista.';
      if(nfce.url){ const sefaz=await consultarSefaz(nfce.url,22000);
        if(sefaz&&Number(sefaz.total)>0) aplicarDanfeNaCompra(compra,sefaz); }
      if(compra.itensPendentes) await tentarOcrImagemCapturada(compra,arquivo);
    }
    else{
      // QR online sem vNF (SC: QR so traz a chave de 44 digitos).
      // Fluxo assistido: consultarSefaz() nao chama endpoint nao validado;
      // OCR da foto ja guardada pode conferir; sem total conferido,
      // pendente fora do saldo com botao da Fazenda (validacao humana
      // + print/lista). Nunca prometer consulta automatica.
      let total=totalManual; let sefaz=null; let dados=null;
      compra.tentativasAutomaticas=(compra.tentativasAutomaticas||0)+1;
      compra.ultimaTentativaAutomatica=Date.now();
      if(!(total>0)&&nfce.url){ sefaz=await consultarSefaz(nfce.url,22000);
        if(sefaz&&Number(sefaz.total)>0&&aplicarDanfeNaCompra(compra,sefaz)){
          total=compra.total; } }
      // v49: SEF bloqueou/indisponivel -> OCR automatico da imagem ja
      // capturada (se ela contiver itens/total legiveis). Foto so do QR
      // nao inventa valor: segue pendente com diagnostico nomeado.
      if(!(total>0)&&!compra.divergenciaSoma){
        if(await tentarOcrImagemCapturada(compra,arquivo)) total=compra.total;
      }
      // v41: sem OCR da foto/borda. Se o fluxo assistido ainda nao
      // trouxer a lista, o pendente fica com o botao da Fazenda
      // (duas validacoes) — nunca pede o cupom inteiro.
      if(total>0){ compra.total=total; compra.pendente=false; compra.statusCaptura=''; compra.motivoPendente=''; }
      else if(compra.divergenciaSoma){ /* P14: preserva total/itens/motivo da divergencia */ compra.pendente=true; compra.statusCaptura=''; }
      else{ compra.total=0; compra.pendente=true;
        compra.statusCaptura=(sefaz&&sefaz.codigo)==='aguardando-conexao'?'aguardando-conexao':'';
        compra.diagnosticoSefaz=(sefaz&&sefaz.codigo)||'';
        const motivoSefaz=compra.statusCaptura==='aguardando-conexao'
          ? 'Sem conexão agora: aguardando conexão. '
          : sefaz&&sefaz.codigo==='captcha-cloudflare'
          ? 'A Secretaria da Fazenda exigiu validação de segurança humana (Cloudflare) e o BipNota não burla captcha. '
          : 'A consulta à Secretaria da Fazenda é assistida (sem consulta automática validada) e ainda não trouxe itens/total'+(sefaz&&sefaz.erro?' ('+sefaz.erro+')':'')+'. ';
        compra.motivoPendente='QR Code fiscal lido e guardado. '+motivoSefaz+
          'Toque em Abrir a Secretaria da Fazenda, faça as duas validações de segurança e compartilhe a lista de produtos de volta para o BipNota.'; }
    }
  }else if(qr){
    // v40 (Kleber 23/12: alarme gerencial em QR fiscal): QUALQUER QR
    // lido na foto = NUNCA alarme, mesmo se o QR nao for reconhecido
    // como NFC-e (leitura parcial/formato novo). Fica pendente
    // visivel pedindo refoto de perto; OCR gerencial nem roda.
    compra.documentoGerencial=false; compra.pendente=true; compra.total=0;
    compra.statusCaptura='erro-qr'; compra.loja='Cupom fotografado — QR não reconhecido';
    compra.motivoPendente='QR Code lido, mas nao reconhecido como cupom fiscal. Refotografe o QR Code da Fazenda, de perto e com boa luz. Sem alarme: cupom com QR nunca e tratado como gerencial.';
  }else if(await tentarOcrImagemCapturada(compra,arquivo)){
    // v49: imagem de galeria sem QR legivel mas com chave SC + itens/
    // total conferindo no OCR: registra sem digitar. Sem conferencia,
    // cai no pendente abaixo (nunca gerencial, nunca inventa).
    if(compra.chaveNfce){ compra.consultaSefaz=urlConsultaDaChave(compra.chaveNfce);
      const dup=aplicarDedupChave(estado.compras,compra,compra.chaveNfce);
      if(dup){ compra.statusCaptura='duplicado'; compra.pendente=true; compra.total=0; compra.removerDuplicado=true; } }
  }else{
    // v41: QR nao lido = NENHUM OCR da borda, NENHUM alarme
    // gerencial, NUNCA pedir o cupom inteiro. So pede refoto do
    // QR da Fazenda, bem de perto, ocupando a tela.
    compra.documentoGerencial=false; compra.pendente=true; compra.total=0;
    compra.statusCaptura='erro-qr'; compra.loja='Cupom fotografado — aguardando QR Code';
    compra.motivoPendente='QR Code nao lido nesta foto. Refotografe SO o QR Code da Fazenda, bem de perto, ocupando a tela, com boa luz. Nao precisa fotografar o cupom inteiro.';
  }
  // miniatura pequena so depois, sem travar a captura
  try{ compra.foto=await fotoParaDataUrl(arquivo,420,0.62); }catch(e){ compra.foto=''; }
  item.foto=''; delete item.arquivo;
  // v47: foto ORIGINAL fica no IndexedDB mesmo apos totalizar (backup
  // integral + prova). So sai ao excluir a compra ou importar outro
  // backup confirmado. Falha de quota avisa e NAO apaga fotos antigas.
  try{ await idbGuardarFoto(item.id,arquivo); compra.fotoId=item.id; }
  catch(e){ compra.fotoId=''; avisarQuotaFoto();
    compra.motivoPendente=(compra.motivoPendente?compra.motivoPendente+' ':'')+
      'A foto original não coube neste celular (miniatura guardada; nenhuma foto antiga foi apagada).'; }
}
async function processarFilaCapturas(){
  if(processandoFila) return; processandoFila=true;
  try{
    recuperarFilaAntiga();
    while((estado.filaCapturas||[]).length){
      const item=estado.filaCapturas[0];
      item.inicioProcessamento=Date.now();
      try{ await comTimeout(processarItemFila(item),90000); } // fluxo assistido + OCR da imagem guardada
      catch(e){
        registrarErroDiagnostico('processamento da foto interrompido');
        const compra=compraDaCaptura(item);
        if(compra&&compra.statusCaptura==='processando'){
          compra.statusCaptura='erro-qr'; compra.loja='Cupom fotografado — QR não lido';
          compra.motivoPendente='A leitura demorou demais e foi interrompida para não travar. Refotografe o QR Code ou complete o valor aqui.';
        }
      }
      estado.filaCapturas.shift();
      // v38: duplicado não fica invisível nem polui: sai o registro
      // novo, fica o original pendente visível no cartão.
      estado.compras=estado.compras.filter(c=>!c.removerDuplicado);
      // salvar() avisa memoria cheia e NAO apaga fotos em silencio.
      salvar();
      render();
    }
  }finally{ processandoFila=false; renderFilaCapturas();
    const pend=(estado.compras||[]).filter(c=>c.pendente&&!(Number(c.total)>0)&&c.statusCaptura!=='duplicado');
    if(pend.length){ aviso('⏳ '+pend.length+' cupom(ns) guardado(s) aguardando valor. Complete bem grande na tela inicial para entrar no saldo.');
      const cartao=$('#cartaoPendentes'); if(cartao&&!cartao.classList.contains('oculto')) cartao.scrollIntoView({behavior:'smooth',block:'start'}); }
  }
}
function agendarProcessamentoFila(){
  recuperarProcessamentosInterrompidos(estado.compras);
  const run=()=>processarFilaCapturas().catch(()=>{});
  setTimeout(run,50);
}
function salvarComFoto(compra){
  // AUDITORIA: sem espaco, foto NAO e apagada nem temporariamente
  // para gravar sem ela em silencio; salvar() avisa e retorna false.
  return salvar();
}
function aoCancelarCaptura(){
  // Cancelar camera/galeria NUNCA apaga a pendencia pre-criada nem anexo.
  salvar(); mostrarView('inicio'); renderPendentes(); render();
  const cp=$('#cartaoPendentes'); if(cp&&!cp.classList.contains('oculto')) cp.scrollIntoView({block:'start'});
  aviso('⏳ Cupom pendente guardado. Toque em Refotografar QR Code ou escolha da galeria quando quiser.');
}
function aoEscolherFoto(e){
  const arquivo=e.target.files && e.target.files[0]; e.target.value='';
  if(!arquivo){ salvar(); renderPendentes(); render(); return; } // cancelou sem evento cancel: pendente fica
  if(arquivo.type && !/^image\//.test(arquivo.type)){
    salvar(); renderPendentes(); render();
    aviso('⚠️ Esse arquivo não é imagem. O cupom pendente continua guardado: escolha uma foto da galeria ou fotografe o QR Code.');
    return;
  }
  origemAtual='foto'; documentoGerencial=false; partesDocumento=1; aguardandoParte=false;
  const caixaGer=$('#alertaGerencial'); if(caixaGer) caixaGer.classList.add('oculto');
  let compra=(alvoRefotoId||capturaPreCriadaId)?estado.compras.find(c=>c.id===(alvoRefotoId||capturaPreCriadaId)):null;
  alvoRefotoId=''; capturaPreCriadaId='';
  if(compra){
    compra.loja='Cupom fotografado — processando'; compra.statusCaptura='processando';
    compra.pendente=true; compra.data=hojeISO();
  }else{
    compra={id:novoId('c'),usuario:(pessoas()[0]||'Titular'),
      loja:'Cupom fotografado — processando',data:hojeISO(),total:0,pagamento:'Outro',
      categoria:'Outros',itens:[],origem:'foto',pendente:true,documentoGerencial:false,
      partes:1,chaveNfce:'',consultaSefaz:'',statusCaptura:'processando',foto:''};
    estado.compras.push(compra);
  }
  const item={id:novoId('cap'),compraId:compra.id,data:hojeISO(),status:'guardado',foto:''};
  estado.filaCapturas=estado.filaCapturas||[]; estado.filaCapturas.push(item);
  salvar();
  aviso('✅ Guardado! Já aparece em Últimas compras. Pode guardar o celular.');
  if(navigator.vibrate) navigator.vibrate(60);
  mostrarView('inicio'); render();
  const cartaoPend=$('#cartaoPendentes');
  if(cartaoPend&&!cartaoPend.classList.contains('oculto'))
    cartaoPend.scrollIntoView({behavior:'smooth',block:'start'});
  item.arquivo=arquivo;
  // Original no IndexedDB ANTES de processar; quota avisa sem apagar nada.
  Promise.race([idbGuardarFoto(item.id,arquivo).then(()=>{compra.fotoId=item.id;}),
      new Promise(r=>setTimeout(r,3000))])
    .catch(()=>avisarQuotaFoto())
    .finally(()=>processarFilaCapturas().catch(()=>{}));
}

/* v50.5 UI importacao manual/PDF -> mesmo registro pendente da camera */
function registrarQrImportado(qr){
  if(!qr){ aviso('Não encontrei QR Code fiscal válido. Confira e tente de novo.'); return false; }
  if(detectarDuplicidade(estado.compras,{id:'novo',chaveNfce:qr.chave})){ aviso('Esta nota já está guardada. Não dupliquei.'); return false; }
  const compra=normalizarCompra({id:novoId('c'),usuario:(pessoas()[0]||'Titular'),loja:'Cupom importado — aguardando produtos',data:hojeISO(),total:0,pagamento:'Outro',categoria:'Outros',itens:[],origem:'qr-'+qr.origemEntrada,pendente:true,fonteDados:'pendente',documentoGerencial:false,partes:1,chaveNfce:qr.chave,consultaSefaz:qr.url||urlConsultaDaChave(qr.chave),statusCaptura:'fiscal',foto:''});
  registrarHistorico(compra,'QR importado via '+qr.origemEntrada+' (nao e consulta oficial)');
  estado.compras.push(compra); salvar(); render();
  aviso('✅ QR guardado como pendente'+(qr.totalEncontrados>1?' (achei '+qr.totalEncontrados+' QRs no PDF; guardei o primeiro)':'')+'. Falta validar na Fazenda para trazer produtos e total.');
  return true;
}
const _btnPdf=document.querySelector('#btnImportarPdf');
if(_btnPdf) _btnPdf.addEventListener('click',()=>{const i=document.querySelector('#inputPdf'); if(i)i.click();});
const _inpPdf=document.querySelector('#inputPdf');
if(_inpPdf) _inpPdf.addEventListener('change',async()=>{const f=_inpPdf.files&&_inpPdf.files[0]; if(f) registrarQrImportado(await extrairQrDeArquivoPdf(f)); _inpPdf.value='';});
const _btnManual=document.querySelector('#btnQrManual');
if(_btnManual) _btnManual.addEventListener('click',()=>{const t=document.querySelector('#inputQrManual'); registrarQrImportado(processarEntradaQr(t?t.value:'','manual'));});
for(const sel of ['#inputFoto','#inputGaleria']){
  const inp=document.querySelector(sel); if(!inp) continue;
  inp.addEventListener('cancel', aoCancelarCaptura);
  inp.addEventListener('change', aoEscolherFoto);
}
let tesseractPromise=null;
function carregarTesseract(){ if(window.Tesseract) return Promise.resolve(window.Tesseract);
  // v50.9: carrega de verdade a lib OCR fixada (antes rejeitava sempre).
  // Offline/sem CDN: erro nomeado e fallback manual preservando o documento.
  if(!tesseractPromise) tesseractPromise=new Promise((resolve,reject)=>{ const s=document.createElement('script');
    s.src='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
    s.onload=()=>window.Tesseract?resolve(window.Tesseract):(tesseractPromise=null,reject(new Error('ocr_cdn_sem_global')));
    s.onerror=()=>{tesseractPromise=null;reject(new Error('ocr_cdn_indisponivel'));};
    document.head.appendChild(s); });
  return tesseractPromise; }
/* v35: canvas do OCR — faixa opcional da foto, largura alvo menor e
   JPEG (era foto inteira 1400px em PNG: muito mais pixels/bytes para
   o Tesseract mastigar no Samsung). Orientação EXIF respeitada. */
async function canvasParaOcr(arquivo,opcoes={}){
  let bmp; try{ bmp=await createImageBitmap(arquivo,{imageOrientation:'from-image'}); }
  catch(e){ bmp=await createImageBitmap(arquivo); }
  const faixa=opcoes.faixa||null;
  const sx=0, sy=faixa?Math.floor(bmp.height*faixa.y0):0;
  const sw=bmp.width, sh=faixa?Math.max(1,Math.ceil(bmp.height*(faixa.y1-faixa.y0))):bmp.height;
  const larguraAlvo=opcoes.largura||1200;
  const esc=Math.min(1.5,larguraAlvo/sw);
  const c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(sw*esc)); c.height=Math.max(1,Math.round(sh*esc));
  const ctx=c.getContext('2d');
  ctx.filter='grayscale(1) contrast(1.25)';
  ctx.drawImage(bmp,sx,sy,sw,sh,0,0,c.width,c.height);
  try{ if(bmp.close) bmp.close(); }catch(e){}
  return c;
}
async function lerComTesseract(arquivo,status,opcoes={}){
  const Tesseract=await carregarTesseract();
  const c=await canvasParaOcr(arquivo,opcoes);
  const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',0.85));
  const leitura=Tesseract.recognize(blob||arquivo,'por',{tessedit_pageseg_mode:'6',
    preserve_interword_spaces:'1',
    logger:(m)=>{ if(m.status==='recognizing text'&&status)
      status.textContent='Lendo o cupom… '+Math.round(m.progress*100)+'% (imagem reduzida)'; }});
  const timeout=new Promise((_,rej)=>setTimeout(()=>rej(new Error('timeout_ocr')),opcoes.timeout||25000));
  const {data}=await Promise.race([leitura,timeout]);
  return (data&&data.text)?data.text.trim():'';
}
/* v35: aquecimento do Tesseract em segundo plano ao abrir o app.
   A 1ª leitura v33 pagava download do CDN + modelo 'por' + wasm na
   hora da foto. Aqui baixa/cria o worker em idle (online, sem
   economizador de dados, sem fila processando) e encerra: o modelo
   fica em cache do navegador para a leitura de verdade. Nunca
   bloqueia tela, captura nem o botão verde. */
let aquecimentoTesseract=false;
function aquecerTesseract(){
  if(aquecimentoTesseract) return;
  if(typeof navigator!=='undefined'&&(navigator.onLine===false||
     (navigator.connection&&navigator.connection.saveData))) return;
  aquecimentoTesseract=true;
  const run=()=>{
    if(typeof navigator!=='undefined'&&navigator.onLine===false){ aquecimentoTesseract=false; return; }
    if(processandoFila){ setTimeout(run,3000); return; }
    carregarTesseract().then(async(T)=>{
      try{ const w=await T.createWorker('por'); await w.terminate(); }catch(e){}
    }).catch(()=>{ aquecimentoTesseract=false; });
  };
  if(typeof window!=='undefined'&&window.requestIdleCallback)
    window.requestIdleCallback(run,{timeout:4000});
  else setTimeout(run,2500);
}

/* ---------- Cupom gerencial (sem validade fiscal) ---------- */
const MSG_GERENCIAL = 'Documento gerencial/não fiscal: fora do saldo até você confirmar conscientemente. Cupom fiscal com QR/chave nunca recebe este aviso.';
function normalizarTexto(t) {
  return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
function analisarDocumento(texto) {
  const t = normalizarTexto(texto);
  // Frases negadas ("sem valor fiscal", "nao e cupom fiscal") nao contam
  // como sinal fiscal: sao justamente a marca do gerencial.
  const tf = t.replace(/sem (valor|validade) fiscal/g, ' ')
    .replace(/nao (e )?(documento|cupom|nota) fiscal/g, ' ')
    .replace(/nao fiscal/g, ' ');
  const sinaisFiscaisFortes = [];
  if (extrairChaveDoTexto(t) || /chave de acesso|consulte pela chave/.test(tf)) sinaisFiscaisFortes.push('chave de acesso');
  if (/nfc-?e|nf-?e|nota fiscal|cupom fiscal/.test(tf)) sinaisFiscaisFortes.push('NFC-e/nota fiscal');
  if (/documento auxiliar|danfe|danfce/.test(tf)) sinaisFiscaisFortes.push('documento auxiliar');
  if (/sefaz|secretaria da fazenda/.test(tf)) sinaisFiscaisFortes.push('SEFAZ');
  if (/extrato sat|cupom fiscal eletronico|\bsat\b/.test(tf)) sinaisFiscaisFortes.push('SAT');
  if (/protocolo de autorizacao|autorizacao de uso|numero do protocolo/.test(tf)) sinaisFiscaisFortes.push('protocolo/autorização');
  if (/tributos|lei 12\.?741|ibpt/.test(tf)) sinaisFiscaisFortes.push('tributos');
  if (/sat\.sef/.test(tf)) sinaisFiscaisFortes.push('SAT/SEFAZ');
  // v47 P29: CNPJ formatado, "chave"/"fazenda" soltos, grupos de 4
  // digitos e mencao a QR Code NAO sao prova fiscal: orcamento tem
  // CNPJ, gerencial tem QR de Pix. Antes o CNPJ vetava o alerta e o
  // orcamento somava sem confirmacao. "gerencial" solto (via do
  // estabelecimento) continua nao sendo sinal explicito.
  const temCnpj = /cnpj/.test(t);
  const sinaisGerenciais = [];
  const regrasGerenciais = [
    [/sem valor fiscal|sem validade fiscal|nao fiscal|nao e documento fiscal|comprovante nao fiscal/, 'sem valor fiscal'],
    [/cupom gerencial|documento gerencial/, 'gerencial'],
    [/controle interno/, 'controle interno'],
    [/\borcamento\b/, 'orçamento'],
    [/pre[- ]?venda/, 'pré-venda'],
    [/\bcotacao\b/, 'cotação'],
    [/nota de pedido|\bpedido\b/, 'pedido'],
    [/ordem de servico/, 'ordem de serviço'],
    [/\bvale\b/, 'vale'],
    [/\bcomanda\b/, 'comanda']
  ];
  for (const [re, nome] of regrasGerenciais) if (re.test(t)) sinaisGerenciais.push(nome);
  const gerencialExplicito = sinaisGerenciais.some((x) =>
    ['sem valor fiscal','gerencial','controle interno','orçamento','pré-venda',
     'cotação','pedido','ordem de serviço'].includes(x));
  /* P29 v47: marca gerencial FORTE (sem valor fiscal, cupom/documento
     gerencial, controle interno, orcamento, pre-venda, cotacao) veta a
     soma automatica MESMO com sinal fiscal junto (documento misto =
     conflito, nao prova fiscal). Gerencial fraco (pedido/ordem de
     servico) com sinal fiscal forte vira revisao, nao soma. Sem sinal
     fiscal forte e sem gerencial explicito = AMBIGUO: revisao
     necessaria, fora do saldo ate confirmacao consciente (nunca soma
     em silencio). Fiscal forte sem marca gerencial = fiscal, sem
     alerta. A captura de QR fiscal nao passa por aqui: QR/chave
     validos nunca viram gerencial (qrFiscalNuncaGerencial). */
  const fiscalForte = sinaisFiscaisFortes.length > 0;
  const gerencialForte = sinaisGerenciais.some((x) =>
    ['sem valor fiscal','gerencial','controle interno','orçamento',
     'pré-venda','cotação'].includes(x));
  const alerta = gerencialForte || (gerencialExplicito && !fiscalForte);
  const revisaoNecessaria = !alerta && (!fiscalForte || gerencialExplicito);
  const tipo = alerta ? sinaisGerenciais[0]
    : revisaoNecessaria ? 'revisão necessária' : 'fiscal';
  return { alerta, fiscalForte, gerencialExplicito, revisaoNecessaria, tipo,
    sinaisFiscaisFortes, temCnpj, sinaisGerenciais };
}
function tocarSirene(segundos = 3) {
  return new Promise((resolve) => {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { resolve(); return; }
      const ctx = new AC();
      const osc = ctx.createOscillator(); const ganho = ctx.createGain();
      osc.type = 'sine'; ganho.gain.value = 0.0001;
      osc.connect(ganho); ganho.connect(ctx.destination);
      const inicio = ctx.currentTime;
      ganho.gain.exponentialRampToValueAtTime(0.25, inicio + 0.1);
      // sirene: sobe e desce entre 650 e 1250 Hz durante 3 segundos
      for (let i = 0; i < segundos * 2; i++) {
        osc.frequency.setValueAtTime(i % 2 ? 650 : 1250, inicio + i * 0.5);
        osc.frequency.exponentialRampToValueAtTime(i % 2 ? 1250 : 650, inicio + (i + 1) * 0.5);
      }
      ganho.gain.setValueAtTime(0.25, inicio + segundos - 0.15);
      ganho.gain.exponentialRampToValueAtTime(0.0001, inicio + segundos);
      osc.start(inicio); osc.stop(inicio + segundos);
      osc.onended = () => { ctx.close().catch(() => {}); resolve(); };
      setTimeout(resolve, segundos * 1000 + 400); // trava de segurança
    } catch { resolve(); }
  });
}
function classificarDocumento(texto){ return analisarDocumento(texto); }
async function alertarDocumentoGerencial(analise){
  const a=analise||{alerta:true,tipo:'gerencial'};
  documentoGerencial=!!a.alerta;
  revisaoNecessariaDocumento=!!a.revisaoNecessaria && !documentoGerencial;
  const caixa=$('#alertaGerencial'), txt=$('#alertaGerencialTexto');
  if(caixa&&(documentoGerencial||revisaoNecessariaDocumento)){
    caixa.classList.remove('oculto'); caixa.style.display='';
    if(txt) txt.textContent=documentoGerencial
      ? '⚠️ '+MSG_GERENCIAL+' Tipo detectado: '+(a.tipo||'gerencial')+'. Confira loja, data e total; ao guardar, o BipNota pede sua confirmação antes de somar.'
      : '⚠️ Revisão necessária: documento sem sinal fiscal claro, fora do saldo até você confirmar conscientemente. Confira loja, data e total; ao guardar, o BipNota pede sua confirmação antes de somar.';
  }
  else if(caixa) caixa.classList.add('oculto');
  return a;
}
function verificarDocumento(texto){
  const a=analisarDocumento(texto);
  // Fiscal forte sem marca gerencial NUNCA vira gerencial/revisao;
  // gerencial forte (mesmo misto) e ambiguo ficam fora do saldo.
  documentoGerencial=!!a.alerta;
  revisaoNecessariaDocumento=!!a.revisaoNecessaria && !documentoGerencial;
  alertarDocumentoGerencial(a);
  return a;
}
function fotografarOutraParte() {
  aguardandoParte = true;
  $('#statusPartes').textContent = 'Fotografe a próxima parte do mesmo documento (continue de onde parou, com uma pequena sobreposição).';
  abrirCamera();
}

function preencherDoOcr(texto, acumular = false) {
  if (!texto) return;
  verificarDocumento(texto); // P29: gerencial nao soma sem confirmacao
  const linhas = texto.split('\n').map((l) => l.trim()).filter(Boolean);
  const candidata = linhas.find((l) => l.length > 2 && !/cnpj|cpf|extrato|cupom fiscal|documento auxiliar/i.test(l));
  if (candidata && !$('#fLoja').value) $('#fLoja').value = candidata.slice(0, 60);
  const data = texto.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (data) $('#fData').value = `${data[3]}-${data[2]}-${data[1]}`;
  const total = texto.match(/(?:total|valor\s*a\s*pagar)[^\d]*([\d.]+,\d{2})/i) ||
    [...texto.matchAll(/([\d.]+,\d{2})/g)].pop();
  if (total) $('#fTotal').value = parseValor(total[1]).toFixed(2);
  const itens = linhas.filter((l) => /[\d.]+,\d{2}\s*$/.test(l) && !/total/i.test(l)).slice(0, 60);
  if (itens.length) {
    $('#fItens').value = acumular && $('#fItens').value.trim()
      ? $('#fItens').value.trim() + '\n' + itens.join('\n')
      : itens.join('\n');
  }
  if (/pix/i.test(texto)) $('#fPagamento').value = 'Pix';
  else if (/cr[eé]dito/i.test(texto)) $('#fPagamento').value = 'Cartão de crédito';
  else if (/d[eé]bito/i.test(texto)) $('#fPagamento').value = 'Cartão de débito';
  else if (/dinheiro|esp[eé]cie/i.test(texto)) $('#fPagamento').value = 'Dinheiro';
}


function registrarParteLida() {
  $('#statusPartes').textContent = partesDocumento > 1
    ? `Parte ${partesDocumento} lida e itens juntados. Se o documento continua, fotografe outra parte; se acabou, confira o total e guarde.`
    : 'Se o documento for extenso e não couber numa foto, use “Adicionar outra parte do mesmo documento”.';
}
const _btnRefotoGer=document.querySelector('#btnRefotografar');
if(_btnRefotoGer) _btnRefotoGer.addEventListener('click', () => { aguardandoParte = false; abrirCamera('#inputFoto'); });
$('#btnContinuarGerencial').addEventListener('click', () => {
  $('#alertaGerencial').classList.add('oculto');
  $('#statusPartes').textContent = 'Confira os campos e guarde. Ao guardar, confirme conscientemente se quiser somar.';
  aviso('Confira os campos e guarde.');
});

/* ---------- Voz (Web Speech pt-BR, com fallback) ---------- */
const Reconhecimento = window.SpeechRecognition || window.webkitSpeechRecognition;
function ouvir(aoOuvir, statusEl) {
  if (!Reconhecimento) {
    const texto = prompt('Este navegador não tem reconhecimento de voz. Digite aqui:');
    if (texto) aoOuvir(texto);
    return;
  }
  const rec = new Reconhecimento();
  rec.lang = 'pt-BR'; rec.interimResults = true; rec.maxAlternatives = 1; rec.continuous = false;
  if (statusEl) statusEl.textContent = '🎙️ Ouvindo… pode falar. Ex.: “gastei 50 reais no mercado no Pix”.';
  aviso('🎙️ Ouvindo… pode falar');
  let entregue = false; let ultimaFala='';
  rec.onresult = (ev) => {
    const r = ev.results[ev.results.length - 1];
    ultimaFala=r[0].transcript; if (statusEl) statusEl.textContent = '🎙️ ' + r[0].transcript;
    if (r.isFinal && !entregue) { entregue = true; aoOuvir(r[0].transcript); }
  };
  rec.onerror = (ev) => {
    const erro = ev && ev.error;
    if (erro === 'not-allowed' || erro === 'service-not-allowed') {
      const msg = 'Microfone bloqueado. Toque no cadeado da barra de endereço, permita o microfone e tente de novo. Ou digite o gasto.';
      if (statusEl) statusEl.textContent = msg;
      aviso(msg);
      return;
    }
    if (erro === 'no-speech') {
      if (statusEl) statusEl.textContent = 'Não ouvi nada. Toque no microfone e fale perto do celular.';
      return;
    }
    if (statusEl) statusEl.textContent = 'Não consegui ouvir agora. Tente de novo ou digite.';
    const texto = prompt('Não consegui ouvir. Digite aqui:');
    if (texto && !entregue) aoOuvir(texto);
  };
  rec.onend = () => { if(!entregue&&ultimaFala.trim()){ entregue=true; aoOuvir(ultimaFala); } else if (statusEl && statusEl.textContent.startsWith('🎙️')) statusEl.textContent = 'Não ouvi. Tente de novo ou digite o gasto abaixo.'; };
  try { rec.start(); } catch { if (statusEl) statusEl.textContent = 'Toque de novo no microfone.'; }
}
function falar(texto) {
  try {
    const u = new SpeechSynthesisUtterance(texto);
    u.lang = 'pt-BR';
    const vozes = speechSynthesis.getVoices().filter((v) => /^pt[-_]BR/i.test(v.lang));
    const feminina = vozes.find((v) => /maria|luciana|camila|fernanda|francisca|female|mulher|vitoria|vitória|helena|joana/i.test(v.name));
    const voz = feminina || vozes[0];
    if (voz) u.voice = voz;
    u.pitch = 1.05; u.rate = 0.98;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch { /* sem voz de saída: a resposta fica na tela */ }
}
const NUMEROS = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, três: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90, cem: 100, cento: 100, duzentos: 200, trezentos: 300, quatrocentos: 400, quinhentos: 500, mil: 1000 };
function extrairValor(texto) {
  const t = texto.toLowerCase().replace('r$', ' ');
  const m = t.match(/(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(reais|real)?/);
  if (m && /\d/.test(m[1])) return parseValor(m[1]);
  let total = 0, atual = 0, achou = false;
  for (const palavra of t.split(/[^a-zà-ÿ]+/)) {
    const n = NUMEROS[palavra];
    if (n == null) continue;
    achou = true;
    if (n === 1000) { total += (atual || 1) * 1000; atual = 0; }
    else atual += n;
  }
  return achou ? total + atual : 0;
}
function interpretarGasto(texto) {
  const t = texto.toLowerCase();
  const valor = extrairValor(t);
  let pagamento = 'Pix';
  if (/cr[eé]dito/.test(t)) pagamento = 'Cartão de crédito';
  else if (/d[eé]bito/.test(t)) pagamento = 'Cartão de débito';
  else if (/dinheiro|esp[eé]cie/.test(t)) pagamento = 'Dinheiro';
  else if (/boleto/.test(t)) pagamento = 'Boleto';
  let categoria = 'Outros', loja = '';
  const regras = [
    [/mercado|supermercado|atacad/, 'Mercado'], [/farm[aá]cia|rem[eé]dio/, 'Farmácia'],
    [/feira/, 'Feira'], [/restaurante|lanche|pizza|ifood|padaria/, 'Restaurante'],
    [/gasolina|posto|[oô]nibus|uber|transporte/, 'Transporte'],
    [/aluguel|condom[ií]nio|luz|[aá]gua|internet/, 'Casa'],
    [/m[eé]dico|consulta|exame/, 'Saúde'], [/cinema|show|lazer/, 'Lazer']
  ];
  for (const [re, cat] of regras) if (re.test(t)) { categoria = cat; break; }
  const mLoja = t.match(/(?:no|na|em)\s+([a-zà-ÿ0-9 ]+?)(?:\s+no\s+pix|\s+no\s+cart[aã]o|\s+em\s+dinheiro|$)/);
  if (mLoja) loja = mLoja[1].trim().replace(/^(o|a)\s+/, '');
  if (!loja) loja = categoria === 'Outros' ? 'Gasto sem cupom' : categoria;
  loja = loja.charAt(0).toUpperCase() + loja.slice(1);
  return { valor, pagamento, categoria, loja };
}
/* P31 AUDITORIA: gasto por voz/texto NUNCA salva direto. Primeiro
   mostra valor/loja/pagamento/categoria e exige confirmacao; cancelar
   nao guarda nada e nao mexe no saldo. */
function textoConfirmacaoGastoVoz(g){
  return 'Confirmar gasto de '+BRL.format(g.valor)+' em '+g.loja+
    ' ('+g.categoria+', '+g.pagamento+')?\n\nToque OK para guardar. Cancelar não guarda nada.';
}
function registrarPorVoz(texto) {
  if (/fotografar|foto do cupom|abrir a c[aâ]mera/.test(texto.toLowerCase())) {
    falar('Abrindo a câmera.'); abrirCamera(); return false;
  }
  const g = interpretarGasto(texto);
  if(!(g.valor>0)){ aviso('Não entendi o valor. Diga ex.: gastei 50 reais no mercado no Pix. Ou digite abaixo.'); mostrarView('inicio'); return false; }
  if(!confirm(textoConfirmacaoGastoVoz(g))){
    aviso('Gasto NÃO guardado. Confira o valor e fale/digite de novo quando quiser.');
    falar('Não guardei. Confira e tente de novo.');
    return false;
  }
  const novaVoz={id:novoId('c'),usuario:(pessoas()[0]||'Titular'),loja:g.loja,
    data:hojeISO(),total:deCentavos(paraCentavos(g.valor)),pagamento:g.pagamento,categoria:g.categoria,itens:[],
    origem:'voz',fonteDados:'consumidor',pendente:false,documentoGerencial:false,partes:1,chaveNfce:'',consultaSefaz:'',statusCaptura:'',foto:''};
  if(detectarDuplicidade(estado.compras,novaVoz)){
    novaVoz.statusCaptura='duplicado'; novaVoz.pendente=true;
    novaVoz.motivoPendente='Possível duplicidade com compra igual de hoje: fora do saldo, sem apagar nenhum registro.';
  }
  estado.compras.push(novaVoz);
  if(!salvar()){ render(); return false; }
  render(); mostrarView('inicio');
  if(novaVoz.statusCaptura==='duplicado'){
    aviso('⏳ Guardado como possível duplicado, fora do saldo. Confira o histórico.');
    falar('Guardado como possível duplicado, fora do saldo.'); return true; }
  aviso('✅ Gasto confirmado e guardado: '+BRL.format(g.valor)+' em '+g.loja+'. Saldo atualizado.');
  falar('Guardado. '+BRL.format(g.valor)+' em '+g.loja+'.');
  return true;
}
const _btnGastoTexto=document.querySelector('#btnGastoTexto');
if(_btnGastoTexto) _btnGastoTexto.addEventListener('click',()=>{ const v=$('#inputGastoTexto').value.trim(); if(v&&registrarPorVoz(v)) $('#inputGastoTexto').value=''; });
$('#btnVozGasto').addEventListener('click', () => ouvir(registrarPorVoz, $('#statusVoz')));
$('#btnVozRapido').addEventListener('click', () => ouvir((texto) => {
  const t = texto.toLowerCase();
  const pergunta = /^(quanto|qual|quais|quantas|como|onde|quem)\b/.test(t) || /total do m[eê]s|maior gasto|por pessoa|por categoria/.test(t);
  if (!pergunta && /fotografar|gastei|comprei|paguei/.test(t)) registrarPorVoz(texto);
  else { mostrarView('registrar'); perguntar(texto); }
}, $('#statusVoz')));

/* ---------- Conversar / pedir ---------- */
function msgChat(texto, quem) {
  const div = document.createElement('div');
  div.className = 'msg ' + quem; div.textContent = texto;
  $('#chat').appendChild(div);
  $('#chat').scrollTop = $('#chat').scrollHeight;
}
function responder(pergunta) {
  const t = pergunta.toLowerCase();
  const lista = comprasConfirmadas(comprasDoMes(mesAtual())); // pendente fora das respostas de saldo
  const total = somar(lista);
  if (/fotografar|c[aâ]mera/.test(t)) { abrirCamera(); return 'Abrindo a câmera para fotografar o cupom.'; }
  if (/gastei|comprei|paguei/.test(t) && extrairValor(t) > 0) {
    return registrarPorVoz(pergunta)
      ? 'Gasto confirmado e guardado.'
      : 'Gasto não guardado: é preciso confirmar valor e loja para guardar.';
  }
  if (/maior gasto|mais caro/.test(t)) {
    if (!lista.length) return 'Ainda não há compras neste mês.';
    const c = [...lista].sort((a, b) => b.total - a.total)[0];
    return `Seu maior gasto do mês foi ${BRL.format(c.total)} em ${c.loja}, dia ${dataBR(c.data)}.`;
  }
  if (/por pessoa|quem gastou|cada um/.test(t)) {
    const pares = agrupar(lista, (c) => c.usuario || 'Titular');
    return pares.length ? 'Neste mês: ' + pares.map(([n, v]) => `${n} ${BRL.format(v)}`).join('; ') + '.' : 'Ainda não há compras neste mês.';
  }
  if (/categoria/.test(t)) {
    const pares = agrupar(lista, (c) => c.categoria);
    return pares.length ? 'Por categoria: ' + pares.map(([n, v]) => `${n} ${BRL.format(v)}`).join('; ') + '.' : 'Ainda não há compras neste mês.';
  }
  const lojas = agrupar(lista, (c) => c.loja);
  const lojaCitada = lojas.find(([nome]) => t.includes(nome.toLowerCase()));
  if (lojaCitada) return `Em ${lojaCitada[0]} vocês gastaram ${BRL.format(lojaCitada[1])} neste mês.`;
  if (/mercado|farm[aá]cia|feira|restaurante/.test(t)) {
    const cat = /mercado/.test(t) ? 'Mercado' : /farm/.test(t) ? 'Farmácia' : /feira/.test(t) ? 'Feira' : 'Restaurante';
    const v = somar(lista.filter((c) => c.categoria === cat));
    return `Em ${cat.toLowerCase()} foram ${BRL.format(v)} neste mês.`;
  }
  if (/quantas compras|n[uú]mero de compras/.test(t)) return `Foram ${lista.length} compra(s) neste mês, totalizando ${BRL.format(total)}.`;
  if (/total|quanto|gast/.test(t)) return `Neste mês vocês gastaram ${BRL.format(total)} em ${lista.length} compra(s).`;
  if (/oi|ol[aá]|bom dia|boa tarde|boa noite/.test(t)) return 'Olá! Pergunte quanto gastaram, peça o maior gasto ou diga “fotografar”.';
  return 'Posso responder: total do mês, maior gasto, gastos por pessoa ou categoria, quanto foi em uma loja — ou registrar dizendo “gastei 50 reais no mercado no Pix”.';
}
function perguntar(texto) {
  msgChat(texto, 'eu');
  const resposta = responder(texto);
  msgChat(resposta, 'bip');
  falar(resposta);
}
$('#formChat').addEventListener('submit', (e) => {
  e.preventDefault();
  const texto = $('#inputChat').value.trim();
  if (!texto) return;
  $('#inputChat').value = '';
  perguntar(texto);
});
$('#btnVozChat').addEventListener('click', () => ouvir(perguntar, null));

/* ---------- Dados: exportar / importar / exemplos ---------- */
/* AUDITORIA Fase 1 (backup): o JSON leva aviso explicito de fotos,
   NUNCA exporta o segredo da licenca (campo segredo removido em
   qualquer nivel) e importar exige confirmacao antes de substituir
   os dados deste aparelho. */
function contarFotosBackup(dados){
  let n = 0;
  for (const c of ((dados && dados.compras) || [])) if (c && c.foto) n++;
  for (const f of ((dados && dados.filaCapturas) || [])) if (f && f.foto) n++;
  return n;
}
function removerSegredosBackup(o){
  if (!o || typeof o !== 'object') return o;
  for (const k of Object.keys(o)) {
    if (/^(segredo|token|senha|password|api[_-]?key|authorization)$/i.test(k)) delete o[k];
    else removerSegredosBackup(o[k]);
  }
  return o;
}
async function blobParaBase64(blob){
  const buf=new Uint8Array(await blob.arrayBuffer()); let bin='';
  for(let i=0;i<buf.length;i+=32768) bin+=String.fromCharCode.apply(null,buf.subarray(i,i+32768));
  return btoa(bin);
}
function base64ParaBlob(b64,tipo){
  const bin=atob(String(b64||'')); const arr=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++) arr[i]=bin.charCodeAt(i);
  return new Blob([arr],{type:tipo||'image/jpeg'});
}
async function sha256HexDeBlob(blob){
  try{ if(!(typeof crypto!=='undefined'&&crypto.subtle)) return '';
    const h=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
    return [...new Uint8Array(h)].map((b)=>b.toString(16).padStart(2,'0')).join('');
  }catch(e){ return ''; }
}
async function coletarFotosOriginaisBackup(){
  // Originais do IndexedDB (nao miniatura): base64 + manifesto com hash.
  // Cache completo dispensa reler o IDB (exportar responde na hora,
  // com o tamanho em MB certo na confirmacao); incompleto coleta tudo.
  if(cacheOriginaisCompleto())
    return [..._idsOriginaisConhecidos].map((id)=>_cacheOriginaisBackup.get(id));
  let lista=[], listaOk=true; try{ lista=await idbListarFotos(); }
  catch(e){ _idsOriginaisConhecidos=null; lista=[]; listaOk=false; }
  const originais=[];
  for(const {id,blob} of lista){
    if(!blob || typeof blob.arrayBuffer!=='function') continue;
    const compra=(estado.compras||[]).find((c)=>c.fotoId===id);
    const fila=(estado.filaCapturas||[]).find((f)=>f.id===id);
    const item={ id, compraId: compra?compra.id:(fila?fila.compraId:''),
      tipo: blob.type||'image/jpeg', tamanho: blob.size||0,
      sha256: await sha256HexDeBlob(blob), base64: await blobParaBase64(blob) };
    originais.push(item); _cacheOriginaisBackup.set(String(id),item);
  }
  if(listaOk) _idsOriginaisConhecidos=new Set(lista.map((f)=>String(f.id)));
  return originais;
}
function montarBackupExportavel(estadoAtual, fotosOriginais){
  const copia = JSON.parse(JSON.stringify(estadoAtual, (k, v) => k === 'arquivo' ? undefined : v));
  removerSegredosBackup(copia);
  // Sem lista explicita: originais do cache de sessao (guardar/ler/
  // coletar alimentam). O botao Exportar passa a lista coletada do
  // IDB quando o cache nao esta completo: backup nunca sai so com
  // miniatura em silencio pelo caminho do botao.
  const fonte=Array.isArray(fotosOriginais)?fotosOriginais
    :[..._cacheOriginaisBackup.values()];
  const originais=fonte.map((f)=>{
    const compra=(copia.compras||[]).find((c)=>c.fotoId===String(f.id));
    const fila=(copia.filaCapturas||[]).find((x)=>x.id===String(f.id));
    return {id:String(f.id),
      compraId:String(f.compraId||(compra?compra.id:(fila?fila.compraId:''))),
      tipo:String(f.tipo||'image/jpeg'),tamanho:Number(f.tamanho)||0,
      sha256:String(f.sha256||''),base64:String(f.base64||'')};});
  copia.fotosOriginais=originais;
  const fotos = contarFotosBackup(copia);
  copia._bipnota_backup = {
    formato:'bipnota-backup', versaoFormato:2,
    exportadoEm: hojeISO(), versao: APP_VERSAO, fotosIncluidas: fotos,
    fotosOriginaisIncluidas: originais.length,
    manifesto: originais.map((f)=>({id:f.id,compraId:f.compraId,tipo:f.tipo,
      tamanho:f.tamanho,sha256:f.sha256})),
    avisoFotos: 'Este arquivo contem ' + fotos + ' miniatura(s) e ' + originais.length +
      ' foto(s) ORIGINAL(is) de cupom: guarde em lugar seguro e nao compartilhe.',
    segredoLicenca: 'O segredo da licenca NAO foi exportado. Ao restaurar em outro aparelho, reative a licenca para recuperar a titularidade/transferencia.'
  };
  return copia;
}
/* Validacao PURA antes de tocar em qualquer dado (T16/T20). */
function validarBackup(dados){
  const erros=[];
  if(!dados||typeof dados!=='object'||Array.isArray(dados)) return {ok:false,erros:['formato']};
  if(!Array.isArray(dados.compras)) erros.push('compras ausentes');
  const compras=[]; const ids=new Set();
  for(const c of (Array.isArray(dados.compras)?dados.compras:[])){
    if(!c||typeof c!=='object'||Array.isArray(c)){ erros.push('compra malformada'); continue; }
    if(!c.id||typeof c.id!=='string') erros.push('compra sem id');
    else if(ids.has(c.id)) erros.push('id duplicado: '+c.id);
    else ids.add(c.id);
    if(c.data!==undefined && !dataValidaISO(c.data)) erros.push('data inválida em '+(c.id||'?'));
    if(c.total!==undefined && !(isFinite(Number(c.total))&&Number(c.total)>=0)) erros.push('total inválido em '+(c.id||'?'));
    if(c.foto && !fotoSegura(c.foto)) erros.push('foto inválida em '+(c.id||'?'));
    const n=normalizarCompra(c); if(n) compras.push(n);
  }
  const originais=Array.isArray(dados.fotosOriginais)?dados.fotosOriginais:[];
  const manifesto=(dados._bipnota_backup&&Array.isArray(dados._bipnota_backup.manifesto))
    ? dados._bipnota_backup.manifesto : null;
  for(const f of originais){
    if(!f||typeof f!=='object'||!f.id||typeof f.base64!=='string'||!f.base64){ erros.push('foto original malformada'); continue; }
    if(!/^image\//.test(String(f.tipo||''))) erros.push('tipo de foto inválido: '+f.id);
    if(!/^[A-Za-z0-9+/=\s]+$/.test(f.base64)) erros.push('base64 inválido: '+f.id);
    else { const bytes=Math.floor(f.base64.replace(/\s/g,'').length*3/4);
      if(f.tamanho && Math.abs(bytes-Number(f.tamanho))>2) erros.push('tamanho diverge do manifesto: '+f.id); }
    if(f.sha256 && !/^[a-f0-9]{64}$/.test(String(f.sha256))) erros.push('hash inválido: '+f.id);
    if(manifesto){ const m=manifesto.find((x)=>x.id===f.id);
      if(!m) erros.push('foto fora do manifesto: '+f.id);
      else if(m.sha256&&f.sha256&&m.sha256!==f.sha256) erros.push('hash diverge do manifesto: '+f.id); }
  }
  if(manifesto && manifesto.length!==originais.length) erros.push('manifesto diverge das fotos originais');
  const pendentes=compras.filter((c)=>!compraConfirmada(c)).length;
  return { ok:erros.length===0, erros, compras, pendentes,
    fotos:contarFotosBackup(dados), originais:originais.length };
}
async function exportarBackup(){
  const originais=await coletarFotosOriginaisBackup();
  const backup=montarBackupExportavel(estado,originais);
  const texto=JSON.stringify(backup,null,2);
  const mb=(new Blob([texto]).size/1048576).toFixed(2);
  if(!confirm('Exportar backup completo ('+mb+' MB)?\n\n⚠️ '+backup._bipnota_backup.avisoFotos+
    '\n\nO segredo da licença NÃO vai no arquivo.')){
    $('#statusDados').textContent='Exportação cancelada. Nenhum arquivo foi gerado.'; return false; }
  const blob=new Blob([texto],{type:'application/json'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob);
  a.download='bipnota-backup-'+hojeISO()+'.json'; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),4000);
  $('#statusDados').textContent='Backup exportado com '+originais.length+' foto(s) original(is). Segredo da licença não exportado.';
  aviso('Backup exportado (com fotos originais, sem o segredo da licença).');
  return true;
}
$('#btnExportar').addEventListener('click',()=>{ exportarBackup().catch(()=>{
  $('#statusDados').textContent='Não consegui exportar agora. Nada foi alterado.'; }); });
const _btnCsv=$('#btnExportarCsv');
if(_btnCsv) _btnCsv.addEventListener('click',()=>{
  const blob=new Blob([gerarCsvCompras(estado.compras)],{type:'text/csv;charset=utf-8'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob);
  a.download='bipnota-compras-'+hojeISO()+'.csv'; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),4000);
  $('#statusDados').textContent='Relatório CSV exportado com a fonte de cada dado.';
});
$('#btnImportar').addEventListener('click', () => $('#inputImportar').click());
$('#inputImportar').addEventListener('change', async (e) => {
  const arquivo = e.target.files[0];
  e.target.value = '';
  if (!arquivo) return; // cancelar nao altera nada
  try {
    const dados = JSON.parse(await arquivo.text());
    const validacao = validarBackup(dados);
    if (!validacao.ok) throw new Error('backup inválido: '+validacao.erros.slice(0,3).join('; '));
    // Hash real das originais, quando o navegador permite, ANTES de tocar.
    await Promise.all((dados.fotosOriginais||[]).map(async (f)=>{
      if(f.sha256){ const h=await sha256HexDeBlob(base64ParaBlob(f.base64,f.tipo));
        if(h && h!==f.sha256) throw new Error('hash da foto '+f.id+' não confere'); }
    }));
    const meta = dados._bipnota_backup || {};
    if (!confirm('Importar este backup e SUBSTITUIR os dados atuais deste aparelho?\n\n' +
      'Arquivo: ' + validacao.compras.length + ' compra(s) (' + validacao.pendentes + ' pendente(s)), ' +
      validacao.fotos + ' miniatura(s), ' + validacao.originais + ' foto(s) original(is)' +
      (meta.exportadoEm ? ', exportado em ' + meta.exportadoEm : '') + '.\n' +
      'Neste aparelho agora: ' + (estado.compras || []).length + ' compra(s).\n\n' +
      '⚠️ ' + (meta.avisoFotos || 'O arquivo pode conter fotos de cupons: só importe backup seu, de origem confiável.') +
      '\n\nCancelar não altera nada.')) {
      $('#statusDados').textContent = 'Importação cancelada. Nada foi alterado neste aparelho.';
      return;
    }
    // Originais primeiro: se faltar espaco, aborta sem tocar no estado.
    try{
      for(const f of (dados.fotosOriginais||[]))
        await idbGuardarFoto(String(f.id), base64ParaBlob(f.base64,f.tipo),
          {base64:f.base64,sha256:f.sha256});
    }catch(err){
      $('#statusDados').textContent='⚠️ Sem espaço para restaurar as fotos originais. Importação abortada: nada foi substituído e nenhuma foto foi apagada.';
      aviso('⚠️ Sem espaço: importação abortada, dados atuais preservados.');
      return;
    }
    const segredoLocal = estado.licencaRegistrada && estado.licencaRegistrada.segredo;
    const licencaLocalId = estado.licencaRegistrada && estado.licencaRegistrada.licencaId;
    const originaisImportadas=dados.fotosOriginais||[];
    delete dados._bipnota_backup; delete dados.fotosOriginais;
    removerSegredosBackup(dados);
    estado = Object.assign(estadoInicial(), dados);
    estado.compras = validacao.compras;
    estado.perfil = Object.assign(estadoInicial().perfil, dados.perfil || {});
    estado.perfil.membros = [...(estado.perfil.membros || []), '', '', '', ''].slice(0, 4);
    if (!Array.isArray(estado.presentes)) estado.presentes = [];
    if (!Array.isArray(estado.filaCapturas)) estado.filaCapturas = [];
    if (!Array.isArray(estado.indicacoes)) estado.indicacoes = [];
    if (!estado.acesso || typeof estado.acesso !== 'object') estado.acesso = null;
    let notaLicenca = '';
    if (estado.licencaRegistrada && !estado.licencaRegistrada.segredo) {
      if (segredoLocal && licencaLocalId === estado.licencaRegistrada.licencaId)
        estado.licencaRegistrada.segredo = segredoLocal;
      else notaLicenca = ' A licença veio sem segredo (como deve ser): reative a licença neste aparelho para titularidade/transferência.';
    }
    const gravou=salvar(); render(); prepararForm(); verificarValidadeAoAbrir();
    $('#statusDados').textContent = (gravou?'Backup importado com sucesso (':'⚠️ Backup lido, mas a memória cheia pode não ter gravado (') +
      validacao.compras.length + ' compra(s), ' + originaisImportadas.length + ' foto(s) original(is)).' + notaLicenca;
    aviso(gravou?'Backup importado.':'⚠️ Memória cheia ao gravar o backup importado.');
  } catch (err) {
    $('#statusDados').textContent = 'Arquivo inválido ('+String(err&&err.message||'formato').slice(0,120)+'). Nada foi alterado neste aparelho.';
  }
});
$('#btnExemplo').addEventListener('click', () => {
  const titular = estado.perfil.titular || 'Titular';
  const mes = mesAtual();
  const dia = Math.min(new Date().getDate(), 28);
  const d = (n) => mes + '-' + String(Math.min(n, dia)).padStart(2, '0');
  const exemplos = [
    { loja: 'Mercado Exemplo', data: d(5), total: 342.80, pagamento: 'Pix', categoria: 'Mercado', itens: [{ nome: 'Arroz 5kg', valor: 24.90 }, { nome: 'Feijão', valor: 8.49 }, { nome: 'Leite', valor: 5.49 }] },
    { loja: 'Farmácia Exemplo', data: d(9), total: 87.50, pagamento: 'Cartão de crédito', categoria: 'Farmácia', itens: [{ nome: 'Vitamina', valor: 49.90 }] },
    { loja: 'Feira do bairro', data: d(12), total: 64.00, pagamento: 'Dinheiro', categoria: 'Feira', itens: [{ nome: 'Frutas', valor: 38.00 }, { nome: 'Verduras', valor: 26.00 }] }
  ];
  exemplos.forEach((x, i) => estado.compras.push(Object.assign({ id: novoId('ex'), usuario: titular, origem: 'exemplo' }, x)));
  salvar(); render(); aviso('Exemplos carregados. Exclua quando quiser.');
});

/* ---------- Filtros ---------- */
$('#filtroMes').addEventListener('change', renderHistorico);
$('#filtroBusca').addEventListener('input', renderHistorico);
for(const sel of ['#filtroCategoria','#filtroPagamento','#filtroStatus']){
  const el=document.querySelector(sel); if(el) el.addEventListener('change',renderHistorico); }
$('#mesRelatorio').addEventListener('change', renderRelatorios);


/* ---------- Acesso e validade (dono / influencer / comum) ----------
   Regras Kleber 2026-12-22:
   a) dono: sem expiração (ad infinitum), atualiza com novas versões;
   b) influencer: licença gratuita até 31/01/2027;
   c) comum: 30 dias da ativação.
   Avisos escrito + sonoro (sirene curta + voz) 3, 2 e 1 dia antes,
   uma vez por dia ao abrir. Expirado: bloqueia uso, sem apagar dados. */
/* Credencial de proprietario removida do cliente (comprometida). Validacao somente no servidor; no debug isolado, indisponivel. */
function ehCodigoDono(codigo) { return false; }
const EXPIRA_INFLUENCER = '2027-01-31';
const URL_ASSINAR_DEFINITIVA = 'https://www.bipnota.com/#fundadores';
const TEXTO_ASSINAR_DEFINITIVA = 'Quando a versão definitiva for lançada oficialmente, assine por aqui para continuar sem interrupção.';
function htmlAssinarDefinitiva() {
  return '<p class="texto-assinar-definitiva">' + escapar(TEXTO_ASSINAR_DEFINITIVA) + '</p>' +
    '<a class="btn grande btn-assinar-definitiva" href="' + URL_ASSINAR_DEFINITIVA +
    '" target="_blank" rel="noopener">Assinar a versão definitiva</a>';
}
function somarDiasISO(iso, dias) {
  const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + dias);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function diasParaExpirar(acesso, hoje = hojeISO()) {
  if (!acesso || !acesso.expiraEm) return null; // dono: nunca expira
  const a = new Date(hoje + 'T12:00:00'), b = new Date(acesso.expiraEm + 'T12:00:00');
  return Math.round((b - a) / 86400000);
}
function acessoExpirado(acesso, hoje = hojeISO()) {
  const d = diasParaExpirar(acesso, hoje);
  return d !== null && d < 0;
}
function deveAvisarValidade(acesso, hoje = hojeISO()) {
  const d = diasParaExpirar(acesso, hoje);
  return d !== null && d >= 1 && d <= 3 && acesso.ultimoAviso !== hoje;
}
function mensagemValidade(acesso, hoje = hojeISO()) {
  const d = diasParaExpirar(acesso, hoje);
  const tipo = acesso.tipo === 'influencer' ? 'Sua licença gratuita de influencer' : 'Seu acesso ao BipNota';
  return `${tipo} expira em ${d} ${d === 1 ? 'dia' : 'dias'}, no dia ${dataBR(acesso.expiraEm)}. Renove para continuar usando sem interrupção.`;
}
function ativarAcesso(tipo, extra = {}) {
  const hoje = hojeISO();
  estado.acesso = {
    tipo, ativadoEm: hoje,
    expiraEm: tipo === 'dono' ? null : tipo === 'influencer' ? EXPIRA_INFLUENCER : tipo === 'fundador' ? somarDiasISO(hoje, 730) : somarDiasISO(hoje, 30),
    ultimoAviso: null, ...extra
  };
  salvar(); renderAcesso(); atualizarVisibilidadeInstalar();
  return estado.acesso;
}
function migrarAcesso() {
  if (estado.acesso) return;
  try {
    const l = JSON.parse(localStorage.getItem('bipnota_licenca') || 'null');
    if (l && l.codigo) {
      estado.acesso = { tipo: 'influencer', ativadoEm: hojeISO(), expiraEm: EXPIRA_INFLUENCER, codigo: l.codigo, email: l.email, ultimoAviso: null };
      salvar();
    }
  } catch (e) { /* sem licença guardada */ }
}
async function avisarValidadeSonoro(acesso) {
  const msg = mensagemValidade(acesso);
  if (navigator.vibrate) navigator.vibrate([300, 100, 300]);
  await tocarSirene(2);
  falar('Atenção! ' + msg);
}
function renderAcesso() {
  migrarAcesso();
  const a = estado.acesso;
  const status = $('#statusAcesso'), banner = $('#bannerValidade'), tela = $('#telaExpirado');
  if (!a) {
    if (status) status.textContent = 'Nenhum acesso ativado ainda neste celular. Ative com código, como influencer, ou o acesso de 30 dias.';
    if (banner) banner.classList.add('oculto');
    if (tela) tela.classList.add('oculto');
    return;
  }
  if (a.tipo === 'dono') {
    if (status) status.textContent = '✅ Acesso do proprietário ativo, sem expiração. Novas versões chegam automaticamente com internet.';
    if (banner) banner.classList.add('oculto');
    if (tela) tela.classList.add('oculto');
    return;
  }
  const d = diasParaExpirar(a);
  if (status) status.textContent = (a.tipo === 'influencer' ? 'Licença de influencer' : a.tipo === 'fundador' ? 'Licença de Fundador Pioneiro (2 anos, titular + 4 pessoas)' : 'Acesso de 30 dias') +
    ` ativo até ${dataBR(a.expiraEm)} (${d} ${d === 1 ? 'dia restante' : 'dias restantes'}).`;
  if (acessoExpirado(a)) {
    if (banner) banner.classList.add('oculto');
    if (tela) {
      $('#textoExpirado').textContent = `Seu acesso expirou em ${dataBR(a.expiraEm)}.`;
      tela.classList.remove('oculto');
    }
    return;
  }
  if (tela) tela.classList.add('oculto');
  if (d >= 1 && d <= 3 && banner) {
    banner.innerHTML = '⚠️ ' + escapar(mensagemValidade(a)) +
      htmlAssinarDefinitiva() +
      '<button class="btn" id="btnOuvirAviso" type="button">🔊 Ouvir o aviso</button>' +
      (avaliacaoJaRespondida(a) ? '' : '<button class="btn" id="btnAvaliarBanner" type="button">⭐ Avaliar minha experiência (menos de 2 minutos)</button>');
    banner.classList.remove('oculto');
    const b = $('#btnOuvirAviso');
    if (b) b.addEventListener('click', () => avisarValidadeSonoro(a));
    const ba = $('#btnAvaliarBanner');
    if (ba) ba.addEventListener('click', () => abrirAvaliacao());
  } else if (banner) banner.classList.add('oculto');
}
function verificarValidadeAoAbrir() {
  renderAcesso();
  reenviarAvaliacaoPendente();
  if (deveConvidarAvaliacao(estado.acesso)) abrirAvaliacao();
  const a = estado.acesso;
  if (a && deveAvisarValidade(a)) {
    a.ultimoAviso = hojeISO(); salvar();
    // Navegadores podem bloquear som antes de um toque: tenta já e,
    // se bloqueado, toca no primeiro toque do usuário.
    avisarValidadeSonoro(a);
    const tocarNoToque = () => { avisarValidadeSonoro(a); document.removeEventListener('pointerdown', tocarNoToque); };
    document.addEventListener('pointerdown', tocarNoToque, { once: true });
  }
}
$('#formAcesso').addEventListener('submit', (e) => {
  e.preventDefault();
  const codigo = $('#acessoCodigo').value.trim().toUpperCase();
  if (ehCodigoDono(codigo)) {
    ativarAcesso('dono');
    aviso('✅ Acesso do proprietário ativo, sem expiração.');
    falar('Acesso do proprietário ativado. Sem expiração.');
  } else {
    aviso('Código não reconhecido. Influencer: use o formulário de licença abaixo.');
  }
});
$('#btnAcessoComum').addEventListener('click', () => {
  if (estado.acesso && estado.acesso.tipo === 'dono') { aviso('Você já tem acesso do proprietário, sem expiração.'); return; }
  const a = ativarAcesso('comum');
  aviso(`Acesso de 30 dias ativo até ${dataBR(a.expiraEm)}.`);
});
$('#btnExpiradoAtivar').addEventListener('click', () => {
  $('#telaExpirado').classList.add('oculto');
  mostrarView('familia');
  setTimeout(() => $('#acessoCodigo').focus(), 60);
});
$('#btnExpiradoExportar').addEventListener('click', () => $('#btnExportar').click());

/* ---------- PWA ----------
   Correção Kleber 2026-12-22: o cartão "Instalar no celular" NÃO aparece
   quando o app já está instalado (aberto pelo ícone: display-mode
   standalone/fullscreen/minimal-ui, navigator.standalone no iPhone, ou
   evento appinstalled — guardado no aparelho) nem depois que a pessoa já
   se cadastrou/ativou (acesso, licença registrada, licença de influencer
   ou presente ativado). Vale também para o botão do topo e para o botão
   de instalar dentro do convite de 30 dias. */
let promptInstalar = window.__promptInstalar || null;
let _appRelacionadoInstalado = false;
function appJaInstalado() {
  // Só é "instalado" quando aberto pelo ícone (standalone). NUNCA usar
  // marca no localStorage: ela fica depois de desinstalar e fazia a tela
  // de instalar sumir na reinstalação (defeito v18, Kleber 2026-12-22).
  try {
    if (window.matchMedia && ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay']
      .some((m) => window.matchMedia('(display-mode: ' + m + ')').matches)) return true;
    if (window.navigator.standalone === true) return true; // iPhone/Safari
    if (document.referrer && document.referrer.startsWith('android-app://')) return true;
    return false;
  } catch (e) { return false; }
}
function jaCadastradoOuAtivado() {
  try {
    return !!(estado.acesso || estado.licencaRegistrada || estado.ativacaoPresente || estado.cadastroInicial ||
      localStorage.getItem('bipnota_licenca'));
  } catch (e) {
    return !!(estado.acesso || estado.licencaRegistrada || estado.ativacaoPresente || estado.cadastroInicial);
  }
}
function atualizarVisibilidadeInstalar() { return aplicarFluxoGuiado().guiado; }
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); promptInstalar = e; window.__promptInstalar = e;
  atualizarVisibilidadeInstalar();
});
/* v28 (Kleber 2026-12-22): pós-instalação em DESTAQUE grande.
   Quem já se cadastrou NÃO cadastra de novo: o cadastro continua guardado
   e basta clicar no ícone. Quem ainda não se cadastrou ouve as
   boas-vindas e faz o cadastro ao abrir pelo ícone. */
/* v32 (Kleber 2026-12-22 22:03): botão verde entra DIRETO no início,
   em qualquer estado (instalado/navegador, cadastrado/novo). Antes,
   quem reinstalou (sem cadastro local) caía de volta na tela de
   instalação — loop. A marca de sessão impede o fluxo guiado de
   devolver a pessoa para a instalação nesta abertura. */
var _entrouDireto=false;
try{_entrouDireto=sessionStorage.getItem('bipnota_entrou')==='1';}catch(e){}
/* AUDITORIA Fase 1 (instalacao): Entrar na 1a abertura (sem cadastro)
   conduz ao CADASTRO, nao pula para o inicio; ja cadastrado entra
   direto. A marca de sessao impede o fluxo guiado de devolver a
   pessoa para a tela de instalacao (sem loop). */
function entrarBipNota(){
  _entrouDireto=true;
  try{sessionStorage.setItem('bipnota_entrou','1');}catch(e){}
  const tela=$('#telaInstalado'); if(tela)tela.classList.add('oculto');
  document.body.classList.remove('fluxo-guiado');
  const ci=$('#cartaoInstalarCadastro'); if(ci)ci.classList.add('oculto');
  const params=new URLSearchParams(location.search);
  if(!jaCadastradoOuAtivado()&&!params.get('transferencia')&&!params.get('codigo')){
    mostrarCadastroInicial(); // 1a abertura: cadastro (cartao visivel, instalar oculto)
    return 'cadastro';
  }
  const cc=$('#cartaoCadastroInicial'); if(cc)cc.classList.add('oculto');
  mostrarView('inicio');
  try{render();}catch(e){}
  return 'inicio';
}
function entrarPeloIconeInstalado(){ return entrarBipNota(); }
/* Logo clicavel (topo e icone grande): instalado/cadastrado entra
   (cadastro na 1a abertura); ainda nao instalado conduz a instalar
   na plataforma certa. Nunca volta para a mesma tela em loop. */
function aoClicarLogo(){
  if(appJaInstalado()||_appRelacionadoInstalado||_entrouDireto||jaCadastradoOuAtivado())
    return entrarBipNota();
  const ua=navigator.userAgent||'';
  if(/iphone|ipad|ipod/i.test(ua)){ instalarIphone(); return 'instalar-iphone'; }
  if(/android/i.test(ua)){ instalarAndroid(); return 'instalar-android'; }
  return entrarBipNota(); // computador/outro: entra (cadastro na 1a abertura)
}
function mostrarInstalado() {
  const nota = $('#telaInstaladoNota');
  if (nota) nota.textContent = jaCadastradoOuAtivado()
    ? 'Seu cadastro continua guardado. Não precisa cadastrar de novo.'
    : 'Ao iniciar, ouça as boas-vindas e faça o cadastro.';
  statusInstalar('BipNota instalado neste celular. Clique no botão acima para iniciar o BipNota.');
  const tela = $('#telaInstalado');
  if (tela) { tela.classList.remove('oculto'); const b = $('#btnIconeInstalado'); if (b) b.focus(); }
  try { falar('BipNota instalado neste celular. Clique no botão acima para iniciar o BipNota.'); } catch (e) {}
}
window.addEventListener('appinstalled', () => {
  promptInstalar = null; _appRelacionadoInstalado = true;
  mostrarInstalado();
});
if (window.matchMedia) {
  ['standalone', 'fullscreen', 'minimal-ui'].forEach((m) => {
    const mq = window.matchMedia('(display-mode: ' + m + ')');
    if (mq.addEventListener) mq.addEventListener('change', atualizarVisibilidadeInstalar);
  });
}
function statusInstalar(msg){['#statusInstalar','#statusInstalarCadastro','#statusConvite30'].forEach(s=>{const e=$(s);if(e)e.textContent=msg;});}
async function instalarAndroid(){
  if(appJaInstalado()) return;
  if(promptInstalar){
    promptInstalar.prompt();
    const escolha=await promptInstalar.userChoice; promptInstalar=null;
    if(escolha&&escolha.outcome==='accepted'){_appRelacionadoInstalado=true; mostrarInstalado();}
    else statusInstalar('Instalação cancelada. Toque no botão Android de novo quando quiser.');
  } else if(_appRelacionadoInstalado){
    mostrarInstalado();
  } else {
    statusInstalar('Preparando a instalação… aguarde alguns segundos nesta tela e toque no botão Android de novo.');
  }
}
function instalarIphone(){
  // AUDITORIA: no iPhone a instalacao e pelo Safari; outro navegador
  // (Chrome/Firefox no iOS) nao adiciona a Tela de Inicio do mesmo jeito.
  const ua=navigator.userAgent||'';
  const noSafari=/safari/i.test(ua)&&!/crios|fxios|edgios|opios/i.test(ua);
  const passos=[
    noSafari
      ? '1️⃣ Você já está no Safari. Toque em Compartilhar ⬆️ (quadrado com seta, embaixo da tela).'
      : '1️⃣ Abra esta página no Safari (copie o endereço e cole no Safari). No iPhone, só o Safari instala o BipNota. Depois toque em Compartilhar ⬆️.',
    '2️⃣ Toque em “Adicionar à Tela de Início”.',
    '3️⃣ Toque em “Adicionar”. Pronto: ícone BipNota na tela! Abra pelo ícone e faça o cadastro na primeira abertura.'];
  ['#passosIphone','#passosIphoneCadastro','#passosIphoneConvite'].forEach(sel=>{const e=$(sel);if(e){e.classList.remove('oculto');e.innerHTML=passos.map(p=>'<p class="passo-iphone">'+p+'</p>').join('');}});
  statusInstalar(noSafari
    ? 'No iPhone é pelo Safari: siga os passos acima, um de cada vez.'
    : '⚠️ Abra esta página no Safari para instalar no iPhone. Siga os passos acima.');
}
async function instalarApp(){ return instalarAndroid(); }
['#btnInstalar','#btnInstalarAndroid','#btnInstalarAndroidCadastro','#btnInstalarAndroidConvite'].forEach(sel=>{const e=$(sel);if(e)e.addEventListener('click',instalarAndroid);});
['#btnInstalarIphone','#btnInstalarIphoneCadastro','#btnInstalarIphoneConvite'].forEach(sel=>{const e=$(sel);if(e)e.addEventListener('click',instalarIphone);});
// Destaque do botão certo pela plataforma (os dois continuam visíveis)
(function(){const ua=navigator.userAgent||'';const iphone=/iphone|ipad|ipod/i.test(ua);
 document.querySelectorAll(iphone?'[id^="btnInstalarIphone"]':'[id^="btnInstalarAndroid"]').forEach(e=>e.classList.add('destaque'));})();
['#btnIconeInstalado','#btnIconeInstalarCadastro','#btnLogoTopo'].forEach(sel=>{const e=$(sel);if(e)e.addEventListener('click',aoClicarLogo);});
atualizarVisibilidadeInstalar();
const _btnEntrar=document.querySelector('#btnEntrarBipNota');
if(_btnEntrar)_btnEntrar.addEventListener('click',()=>entrarBipNota());
if (navigator.getInstalledRelatedApps) {
  navigator.getInstalledRelatedApps().then((apps) => {
    if (apps && apps.length) _appRelacionadoInstalado = true;
  }).catch(() => {});
}
if ('serviceWorker' in navigator) {
  // Força atualização: versões antigas (cache-first) prendiam o aparelho na
  // tela velha. Ao trocar o controlador, recarrega uma única vez.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    try {
      if (sessionStorage.getItem('bipnota_sw_recarregou_'+APP_VERSAO) === '1') return;
      sessionStorage.setItem('bipnota_sw_recarregou_'+APP_VERSAO, '1');
    } catch (e) { /* sem storage */ }
    window.location.reload();
  });
  if(!window.__bipnotaSwRegistrado) navigator.serviceWorker.register('sw.js?v='+APP_VERSAO,{updateViaCache:'none'})
    .then((reg) => { window.__bipnotaSwEstado='registrado'; if (reg && reg.update) reg.update().catch(() => {}); renderDiagnostico(); })
    .catch(() => { window.__bipnotaSwEstado='falhou'; registrarErroDiagnostico('service worker nao registrou'); });
}

/* ---------- Licença de influencer (validada no servidor) ---------- */
function deviceIdLicenca() {
  let id = localStorage.getItem('bipnota_device_id');
  if (!id) {
    id = (crypto.randomUUID ? crypto.randomUUID() : 'dev-' + Date.now() + '-' + Math.random().toString(36).slice(2));
    localStorage.setItem('bipnota_device_id', id);
  }
  return id;
}
function statusLicenca(texto) { const el = $('#statusLicenca'); if (el) el.textContent = texto; }
async function validarLicenca(codigo, email) {
  const url = endpointOficial('/influencers/licenca.php'); bloquearEscritaProducao(url);
  const r = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ codigo, email, device_id: deviceIdLicenca() })
  });
  const dados = await r.json();
  if (dados.ok) {
    localStorage.setItem('bipnota_licenca', JSON.stringify({
      codigo, email, tipo: dados.tipo, validade: dados.validade,
      validado_em: new Date().toISOString()
    }));
    if (!(estado.acesso && estado.acesso.tipo === 'dono'))
      ativarAcesso('influencer', { codigo, email });
  }
  return dados;
}
function mostrarLicencaGuardada() {
  try {
    const l = JSON.parse(localStorage.getItem('bipnota_licenca') || 'null');
    if (!l) return null;
    $('#licencaCodigo').value = l.codigo; $('#licencaEmail').value = l.email;
    const validade = new Date(l.validade.replace(' ', 'T'));
    if (validade >= new Date()) {
      statusLicenca((l.tipo === 'assinatura_1_ano' ? 'Assinatura de 1 ano' : 'Licença de influencer') +
        ' ativa até ' + validade.toLocaleDateString('pt-BR') +
        (navigator.onLine ? '.' : ' (offline: última validação guardada).'));
    } else {
      statusLicenca('Licença expirada em ' + validade.toLocaleDateString('pt-BR') +
        '. Exporte seus dados se quiser guardar o histórico.');
    }
    return l;
  } catch (e) { return null; }
}
$('#formLicenca').addEventListener('submit', async (e) => {
  e.preventDefault();
  const codigo = $('#licencaCodigo').value.trim().toUpperCase();
  const email = $('#licencaEmail').value.trim();
  statusLicenca('Validando no servidor…');
  try {
    const d = await validarLicenca(codigo, email);
    statusLicenca(d.mensagem || (d.ok ? 'Licença ativa.' : 'Não foi possível ativar. Confira código e e-mail.'));
    aviso(d.ok ? 'Licença ativa até ' + d.validade_br + '.' : 'Licença não ativada.');
  } catch (err) {
    // Offline: vale a última validação guardada, até a validade dela
    if (!mostrarLicencaGuardada())
      statusLicenca('Sem internet e sem validação guardada. Conecte-se para ativar a licença.');
  }
});

/* ---------- Atalhos da tela inicial ---------- */
const btnLicencaRapido = $('#btnLicencaRapido');
if (btnLicencaRapido) btnLicencaRapido.addEventListener('click', () => {
  mostrarView('familia');
  setTimeout(() => $('#licencaCodigo').focus(), 60);
});
const btnTransferenciaRapido = $('#btnTransferenciaRapido');
if (btnTransferenciaRapido) btnTransferenciaRapido.addEventListener('click', () => {
  mostrarView('familia');
  setTimeout(() => { const c = $('#cartaoTransferencia'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
});
const btnPresenteRapido = $('#btnPresenteRapido');
if (btnPresenteRapido) btnPresenteRapido.addEventListener('click', () => {
  mostrarView('familia');
  setTimeout(() => { const c = $('#cartaoPresenteNatal'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
});

/* ---------- Início ---------- */
$('#filtroMes').value = mesAtual();
$('#mesRelatorio').value = mesAtual();
// Link/QR do presente pode trazer o código: ?codigo=BIP-XXXX-XXXX
const codigoDaUrl = new URLSearchParams(location.search).get('codigo');
if (codigoDaUrl && !estado.ativacaoPresente) {
  $('#ativacaoCodigo').value = normalizarCodigoPresente(codigoDaUrl);
  mostrarView('familia');
}
render(); prepararForm(); verificarValidadeAoAbrir();
atualizarIdsOriginaisConhecidos(); // so as chaves: cache de backup sabe se esta completo
// Licença: mostra a guardada e revalida no servidor ao abrir com internet
const licencaGuardada = mostrarLicencaGuardada();
if (licencaGuardada && navigator.onLine) {
  validarLicenca(licencaGuardada.codigo, licencaGuardada.email)
    .then((d) => statusLicenca(d.mensagem || ''))
    .catch(() => mostrarLicencaGuardada());
}
msgChat('Olá! Eu sou o BipNota. Diga “fotografar”, registre um gasto por voz ou pergunte quanto gastaram este mês.', 'bip');

/* ---------- Registro central de licenças + transferência amarrada ----------
   Servidor: /influencers/licencas.php (db.json). Titular identificado por
   BIP-TIT + segredo guardado neste aparelho. Transferência só se completa
   quando o novo titular confirma o cadastro pelo link com token. */
const URL_LICENCAS = () => endpointOficial('/influencers/licencas.php');
function cpfValido(cpf) {
  const d = String(cpf || '').replace(/\D/g, '');
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (let t = 9; t < 11; t++) {
    let soma = 0;
    for (let i = 0; i < t; i++) soma += Number(d[i]) * ((t + 1) - i);
    if (Number(d[t]) !== ((10 * soma) % 11) % 10) return false;
  }
  return true;
}
async function chamarLicencas(corpo) { bloquearEscritaProducao(URL_LICENCAS());
  const r = await fetch(URL_LICENCAS(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.ok) throw new Error(d.mensagem || ('Erro ' + (d.erro || r.status)));
  return d;
}
function tipoLicencaAtual() {
  if (estado.acesso) return estado.acesso.tipo === 'dono' ? 'dono' : estado.acesso.tipo;
  if (estado.ativacaoPresente) return 'presente';
  return 'comum';
}
function renderLicencaRegistrada() {
  const el = $('#statusLicencaRegistrada'); if (!el) return;
  const l = estado.licencaRegistrada;
  el.textContent = l
    ? `✅ Licença ${l.licencaId} · titular ${l.titularId} · tipo ${l.tipo}` +
      (l.expiraEm ? ` · expira em ${dataBR(l.expiraEm.slice(0, 10))}` : ' · sem expiração') + '.'
    : 'Nenhuma licença registrada ainda neste aparelho. Preencha seus dados para gerar seu identificador.';
  const form = $('#formRegistroLicenca');
  if (form) form.classList.toggle('oculto', !!l);
}
async function registrarLicencaServidor(dados) {
  const d = await chamarLicencas({ acao: 'registrar', tipo: tipoLicencaAtual(), origem: 'app', ...dados });
  estado.licencaRegistrada = { licencaId: d.licenca_id, titularId: d.titular_id, segredo: d.segredo, tipo: d.tipo, expiraEm: d.expira_em };
  salvar(); renderLicencaRegistrada(); renderFamilia(); atualizarVisibilidadeInstalar();
  aviso(`✅ Licença ${d.licenca_id} registrada. Titular ${d.titular_id}.`);
  return d;
}
async function solicitarTransferenciaServidor(novo) {
  const reg = $('#registroTransferencia');
  try {
    if (!cpfValido(novo.cpf)) throw new Error('CPF do novo titular inválido. Confira os números.');
    if (!estado.licencaRegistrada) throw new Error('Primeiro registre sua licença no cartão "Minha licença registrada", aqui embaixo. Sem identificador, não há transferência amarrada.');
    const l = estado.licencaRegistrada;
    const d = await chamarLicencas({ acao: 'solicitar_transferencia', licenca_id: l.licencaId, segredo: l.segredo,
      novo_nome: novo.nome, novo_cpf: novo.cpf, novo_whatsapp: novo.whatsapp, novo_email: novo.email });
    estado.transferenciaPendente = { para: novo.nome, licencaId: d.licenca_id, solicitadaEm: hojeISO() };
    salvar();
    if (reg) reg.innerHTML = `<p class="ok">⏳ Convite gerado para ${escapar(novo.nome)}. ` +
      `A licença <strong>só passa</strong> quando ele(a) confirmar o cadastro pelo link (válido por 7 dias).</p>` +
      `<p><a class="btn grande" href="${d.whatsapp_link}" target="_blank" rel="noopener">Enviar convite pelo WhatsApp</a></p>` +
      `<p class="suave">Link de confirmação: ${escapar(d.link_confirmacao)}</p>`;
    aviso('⏳ Convite de transferência gerado. Envie pelo WhatsApp ou e-mail.');
    falar('Convite de transferência gerado. A licença só passa quando o novo titular confirmar o cadastro.');
  } catch (err) {
    if (reg) reg.innerHTML = `<p class="erro">${escapar(err.message)}</p>`;
    aviso(err.message);
  }
}
async function confirmarTransferenciaServidor(dados, token, licencaId) {
  const d = await chamarLicencas({ acao: 'confirmar_transferencia', licenca_id: licencaId, token, ...dados });
  estado.licencaRegistrada = { licencaId: d.licenca_id, titularId: d.titular_id, segredo: d.segredo, tipo: d.tipo, expiraEm: d.expira_em };
  estado.perfil.titular = dados.nome;
  estado.transferencia = { de: 'titular anterior', para: dados.nome, data: hojeISO() };
  estado.transferenciaPendente = null;
  if (!estado.acesso) ativarAcesso(d.tipo === 'dono' ? 'dono' : d.tipo === 'influencer' ? 'influencer' : 'comum');
  salvar(); render(); renderLicencaRegistrada();
  return d;
}
const _formRegistro = $('#formRegistroLicenca');
if (_formRegistro) _formRegistro.addEventListener('submit', async (e) => {
  e.preventDefault();
  const dados = { nome: $('#registroNome').value.trim(), cpf: $('#registroCpf').value.trim(),
    whatsapp: $('#registroWhatsApp').value.trim(), email: $('#registroEmail').value.trim() };
  try {
    if (!cpfValido(dados.cpf)) throw new Error('CPF inválido. Confira os números.');
    await registrarLicencaServidor(dados);
  } catch (err) { aviso(err.message); const el = $('#statusLicencaRegistrada'); if (el) el.textContent = err.message; }
});
// Link de confirmação: ?transferencia=TOKEN&licenca=BIP-LIC-XXXX
const _params = new URLSearchParams(location.search);
const _tokenTransf = _params.get('transferencia'), _licTransf = _params.get('licenca');
if (_tokenTransf && _licTransf) {
  const cartao = $('#cartaoConfirmarTransferencia');
  if (cartao) cartao.classList.remove('oculto');
  mostrarView('familia');
  const st = $('#statusConfirmarTransferencia');
  if (st) st.textContent = `Licença ${String(_licTransf).toUpperCase()}: preencha seus dados para confirmar.`;
}
const _formConfirmar = $('#formConfirmarTransferencia');
if (_formConfirmar) _formConfirmar.addEventListener('submit', async (e) => {
  e.preventDefault();
  const dados = { nome: $('#confirmarNome').value.trim(), cpf: $('#confirmarCpf').value.trim(),
    whatsapp: $('#confirmarWhatsApp').value.trim(), email: $('#confirmarEmail').value.trim() };
  const st = $('#statusConfirmarTransferencia');
  try {
    if (!cpfValido(dados.cpf)) throw new Error('CPF inválido. Confira os números.');
    const d = await confirmarTransferenciaServidor(dados, _tokenTransf, String(_licTransf).toUpperCase());
    if (st) st.textContent = `✅ ${d.mensagem} Licença ${d.licenca_id}, titular ${d.titular_id}.`;
    aviso('✅ Licença transferida para você.');
    falar('Cadastro confirmado. A licença agora é sua.');
  } catch (err) { if (st) st.textContent = err.message; aviso(err.message); }
});

/* ---------- Convite 30 dias do Kleber (WhatsApp) ----------
   Link: /app/?convite=30dias ou ?convite=BIP-CONV-XXXX (token por pessoa,
   gerado no admin de licenças, uso único). Abre boas-vindas, instala e
   ativa 30 dias com nome/WhatsApp/e-mail, registrando licença no servidor. */
const _conviteParam = new URLSearchParams(location.search).get('convite');
function mostrarConvite30() {
  if (!_conviteParam) return;
  const cartao = $('#cartaoConvite30'); if (!cartao) return;
  cartao.classList.remove('oculto'); mostrarView('inicio'); atualizarVisibilidadeInstalar();
  const st = $('#statusConvite30');
  if (estado.acesso && estado.acesso.tipo === 'dono') { if (st) st.textContent = 'Você já tem acesso do proprietário, sem expiração. Não precisa ativar o convite.'; return; }
  if (estado.acesso && estado.acesso.origem === 'convite30' && !acessoExpirado(estado.acesso)) {
    if (st) st.textContent = `✅ Seus 30 dias já estão ativos até ${dataBR(estado.acesso.expiraEm)}.`;
    const f = $('#formConvite30'); if (f) f.classList.add('oculto');
  }
}
const _formConvite = $('#formConvite30');
if (_formConvite) _formConvite.addEventListener('submit', async (e) => {
  e.preventDefault();
  const dados = { nome: $('#conviteNome').value.trim(), whatsapp: $('#conviteWhatsApp').value.trim(), email: $('#conviteEmail').value.trim() };
  const st = $('#statusConvite30');
  try {
    if (st) st.textContent = 'Ativando seus 30 dias…';
    const d = await chamarLicencas({ acao: 'ativar_convite', convite: _conviteParam, ...dados });
    estado.licencaRegistrada = { licencaId: d.licenca_id, titularId: d.titular_id, segredo: d.segredo, tipo: d.tipo, expiraEm: d.expira_em };
    estado.perfil.titular = dados.nome;
    const a = ativarAcesso('comum', { origem: 'convite30', licencaId: d.licenca_id });
    if (d.expira_em) { a.expiraEm = d.expira_em.slice(0, 10); salvar(); renderAcesso(); }
    salvar(); render(); renderLicencaRegistrada();
    if (st) st.textContent = `✅ Ativado! Seus 30 dias valem até ${dataBR(a.expiraEm)}. Licença ${d.licenca_id}.`;
    const box = $('#conviteAtivado');
    if (box) box.innerHTML = '<p><strong>Gostou?</strong> Garanta seu lugar entre os 33 Fundadores Pioneiros: R$ 399 por 2 anos, titular + 4 pessoas.</p>' + htmlAssinarDefinitiva();
    _formConvite.classList.add('oculto');
    aviso(`✅ 30 dias ativados até ${dataBR(a.expiraEm)}.`);
    falar('Convite ativado. Você tem trinta dias de BipNota. Bom uso!');
  } catch (err) { if (st) st.textContent = err.message; aviso(err.message); }
});
/* ---------- Cadastramento na primeira abertura (fluxo Kleber 2026-12-22) ----------
   Instalou e abriu pela primeira vez, sem cadastro -> tela de cadastramento
   (nome, WhatsApp, e-mail, tipo de acesso) como próximo passo; concluído,
   entra na home sem cartão de instalar. Quem já é cadastrado/ativado vai
   direto para a home. Sem instalar ainda (navegador), a home mostra o
   cartão de instalar (ou o convite, se veio pelo link). */
const AJUDA_TIPO_CADASTRO = {
  convite: 'Convite do Kleber: 30 dias grátis a partir de hoje, com aviso escrito e sonoro 3, 2 e 1 dia antes de terminar.',
  influencer: 'Você já se cadastrou no site para trabalhar, então aqui não precisa cadastrar de novo: informe só seu código BIP-INF e o mesmo e-mail do cadastro do site e ative. Licença gratuita até 31/01/2027.',
  fundador: 'Fundador Pioneiro que já comprou: sua licença de 2 anos (titular + 4 pessoas) fica registrada no sistema com seu CPF (guardado mascarado).',
  presente: 'Presente: a ativação começa em 25/12/2026. Informe o código do presente que você recebeu.',
  dono: 'Proprietário: informe o código do dono para ativar o acesso sem expiração.'
};
const PRAZO_FALA_CADASTRO = {
  convite: 'Atenção ao prazo: seu convite vale por trinta dias, contados de hoje. Você será avisado três, dois e um dia antes de terminar.',
  influencer: 'Atenção ao prazo: sua licença gratuita de influencer vale até trinta e um de janeiro de dois mil e vinte e sete.',
  fundador: 'Atenção ao prazo: como Fundador Pioneiro, sua licença vale por dois anos, para você e mais quatro pessoas.',
  presente: 'Atenção ao prazo: o presente começa a valer a partir de vinte e cinco de dezembro de dois mil e vinte e seis.',
  dono: 'Como proprietário, seu acesso não tem prazo de validade.'
};
function textoBoasVindasCadastro() {
  const tipo = $('#cadastroTipo').value;
  if (tipo === 'influencer') {
    // Influencer já se cadastrou no site para trabalhar: nada de repetir cadastro.
    return 'Parabéns e seja muito bem-vindo ao BipNota! Que alegria ter você com a gente. ' +
      PRAZO_FALA_CADASTRO.influencer +
      ' Você já fez seu cadastro no site, então aqui é só ativar: informe seu código BIP-INF e o mesmo e-mail que você cadastrou, toque em ativar e já pode começar a usar.';
  }
  return 'Parabéns e seja muito bem-vindo ao BipNota! Que alegria ter você com a gente. ' +
    (PRAZO_FALA_CADASTRO[tipo] || '') +
    ' Agora, preencha o cadastro abaixo e depois pode começar a usar.';
}
function atualizarBoasVindas() {
  const el = $('#textoBoasVindas');
  if (el) el.textContent = textoBoasVindasCadastro();
}
function atualizarCamposCadastro() {
  const tipo = $('#cadastroTipo').value;
  $('#cadastroAjudaTipo').textContent = AJUDA_TIPO_CADASTRO[tipo] || '';
  $('#cadastroCodigoWrap').classList.toggle('oculto', !(tipo === 'influencer' || tipo === 'dono' || tipo === 'presente'));
  $('#cadastroCodigo').placeholder = tipo === 'influencer' ? 'BIP-INF-01' : tipo === 'presente' ? 'BIP-XXXX-XXXX' : 'Código do proprietário';
  $('#cadastroCpfWrap').classList.toggle('oculto', tipo !== 'fundador');
  // Influencer: já cadastrado no site -> sem nome/WhatsApp de novo, só código + e-mail.
  const ehInf = tipo === 'influencer';
  $('#cadastroNomeWrap').classList.toggle('oculto', ehInf);
  $('#cadastroWhatsAppWrap').classList.toggle('oculto', ehInf);
  $('#cadastroNome').required = !ehInf;
  $('#cadastroWhatsApp').required = !ehInf;
  const pp = $('#proximoPassoCadastro');
  if (pp) pp.innerHTML = ehInf
    ? '<strong>Próximo passo: informe seu código BIP-INF e o e-mail já cadastrado no site, ative e comece a usar. Sem cadastro de novo.</strong>'
    : '<strong>Próximo passo: preencha o cadastro abaixo e depois pode começar a usar.</strong>';
  const btn = $('#btnConcluirCadastro');
  if (btn) btn.textContent = ehInf ? '✅ Ativar com meu código e entrar' : '✅ Concluir cadastro e entrar';
  atualizarBoasVindas();
}
function mostrarCadastroInicial() {
  // Aproveita o que a pessoa já digitou no cartão do convite, se houver.
  const nomeConv = $('#conviteNome'), whatsConv = $('#conviteWhatsApp'), emailConv = $('#conviteEmail');
  if (nomeConv && nomeConv.value && !$('#cadastroNome').value) $('#cadastroNome').value = nomeConv.value;
  if (whatsConv && whatsConv.value && !$('#cadastroWhatsApp').value) $('#cadastroWhatsApp').value = whatsConv.value;
  if (emailConv && emailConv.value && !$('#cadastroEmail').value) $('#cadastroEmail').value = emailConv.value;
  if (_conviteParam) $('#cadastroTipo').value = 'convite';
  atualizarCamposCadastro();
  atualizarVisibilidadeInstalar();
  mostrarView('cadastro');
}
function aplicarFluxoGuiado() {
  const params = new URLSearchParams(location.search);
  const excecao = !!(params.get('transferencia') || params.get('codigo'));
  const instalado = appJaInstalado();
  // Regra Kleber 2026-12-22: link aberto no navegador = SÓ os dois botões
  // amarelos (Android/iPhone), mesmo para quem já se cadastrou ou já
  // instalou antes. Nada de saldo, instrução ou cadastro embaixo.
  // App aberto pelo ícone = boas-vindas + cadastro; cadastrado = uso.
  const guiado = !instalado && !excecao && !(typeof _entrouDireto!=='undefined' && _entrouDireto);
  document.body.classList.toggle('fluxo-guiado', guiado);
  const ci = $('#cartaoInstalarCadastro'), cc = $('#cartaoCadastroInicial');
  if (ci) ci.classList.toggle('oculto', !guiado);
  if (cc) cc.classList.toggle('oculto', guiado || jaCadastradoOuAtivado());
  return { guiado, instalado };
}
function decidirTelaInicial() {
  const fluxo = aplicarFluxoGuiado();
  if (fluxo.guiado) { mostrarCadastroInicial(); return 'instalar'; }
  if (jaCadastradoOuAtivado()) {
    if (!_tokenTransf && !codigoDaUrl) mostrarView('inicio');
    return 'home';
  }
  if (_tokenTransf || codigoDaUrl) return 'familia';
  mostrarCadastroInicial(); return 'cadastro';
}
function concluirCadastroInicial(dados, tipo, mensagem) {
  estado.cadastroInicial = { nome: dados.nome, whatsapp: dados.whatsapp, email: dados.email, tipo, data: hojeISO() };
  if (dados.nome) estado.perfil.titular = dados.nome;
  // v20: titular nomeia as 4 pessoas já no cadastro; em branco fica só ele
  estado.perfil.membros = [0, 1, 2, 3].map((i) => { const el = $('#cadastroMembro' + i); return el ? el.value.trim() : ''; });
  salvar(); render(); renderAcesso(); renderLicencaRegistrada();
  const cartaoConv = $('#cartaoConvite30'); if (cartaoConv) cartaoConv.classList.add('oculto');
  aplicarFluxoGuiado();
  mostrarView('inicio');
  aviso(mensagem);
  falar('Cadastro concluído. Bem-vindo ao BipNota!');
}
const _formCadastro = $('#formCadastroInicial');
if (_formCadastro) {
  $('#cadastroTipo').addEventListener('change', atualizarCamposCadastro);
  const _btnBV = $('#btnBoasVindas'); if (_btnBV) _btnBV.addEventListener('click', () => falar(textoBoasVindasCadastro()));
  atualizarCamposCadastro();
  _formCadastro.addEventListener('submit', async (e) => {
    e.preventDefault();
    const dados = { nome: $('#cadastroNome').value.trim(),
      whatsapp: $('#cadastroWhatsApp').value.trim(), email: $('#cadastroEmail').value.trim() };
    const tipo = $('#cadastroTipo').value;
    const codigo = $('#cadastroCodigo').value.trim().toUpperCase();
    const st = $('#statusCadastroInicial');
    try {
      if (tipo !== 'influencer') { // influencer já cadastrou no site
        if (dados.nome.length < 3) throw new Error('Informe seu nome.');
        const whatsDigitos = dados.whatsapp.replace(/\D/g, '');
        if (whatsDigitos.length < 10 || whatsDigitos.length > 13) throw new Error('Informe seu WhatsApp válido, com DDD.');
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dados.email)) throw new Error('Informe um e-mail válido.');
      if (st) st.textContent = tipo === 'influencer' ? 'Ativando sua licença…' : 'Concluindo seu cadastro…';
      if (tipo === 'dono') {
        if (!ehCodigoDono(codigo)) throw new Error('Código do proprietário não reconhecido.');
        ativarAcesso('dono');
        concluirCadastroInicial(dados, tipo, '✅ Cadastro concluído. Acesso do proprietário ativo, sem expiração.');
      } else if (tipo === 'influencer') {
        if (!codigo) throw new Error('Informe seu código de influencer (BIP-INF).');
        const d = await validarLicenca(codigo, dados.email);
        if (!d.ok) throw new Error(d.mensagem || 'Não foi possível ativar. Confira código e e-mail do cadastro.');
        concluirCadastroInicial(dados, tipo, '✅ Licença de influencer ativa até 31/01/2027. Bom trabalho!');
      } else if (tipo === 'fundador') {
        const cpf = $('#cadastroCpf').value.trim();
        if (!cpfValido(cpf)) throw new Error('CPF inválido. Confira os números.');
        const d = await chamarLicencas({ acao: 'registrar', tipo: 'fundador', origem: 'cadastro-inicial', cpf, ...dados });
        estado.licencaRegistrada = { licencaId: d.licenca_id, titularId: d.titular_id, segredo: d.segredo, tipo: d.tipo, expiraEm: d.expira_em };
        const a = ativarAcesso('fundador', { licencaId: d.licenca_id });
        if (d.expira_em) { a.expiraEm = d.expira_em.slice(0, 10); salvar(); renderAcesso(); }
        concluirCadastroInicial(dados, tipo, `✅ Cadastro concluído, Fundador Pioneiro! Licença ${d.licenca_id} válida até ${dataBR(a.expiraEm)}.`);
      } else if (tipo === 'presente') {
        if (!codigo) throw new Error('Informe o código do presente.');
        if (hojeISO() < '2026-12-25') throw new Error('Seu presente ativa a partir de 25/12/2026. Volte nesse dia com seu código.');
        location.href = location.pathname + '?codigo=' + encodeURIComponent(codigo);
        return;
      } else { // convite 30 dias
        try {
          const d = await chamarLicencas({ acao: 'ativar_convite', convite: _conviteParam || '30dias', ...dados });
          estado.licencaRegistrada = { licencaId: d.licenca_id, titularId: d.titular_id, segredo: d.segredo, tipo: d.tipo, expiraEm: d.expira_em };
          const a = ativarAcesso('comum', { origem: 'convite30', licencaId: d.licenca_id });
          if (d.expira_em) { a.expiraEm = d.expira_em.slice(0, 10); salvar(); renderAcesso(); }
          concluirCadastroInicial(dados, tipo, `✅ Cadastro concluído! Seus 30 dias valem até ${dataBR(a.expiraEm)}.`);
        } catch (errConv) {
          // Já tinha convite ativo (ex.: cadastrou no navegador e abriu pelo ícone):
          // reconhece o cadastro existente em vez de travar a pessoa.
          const m = String(errConv.message || '').match(/ativo até (\d{2})\/(\d{2})\/(\d{4})/);
          if (!m) throw errConv;
          const a = ativarAcesso('comum', { origem: 'convite30' });
          a.expiraEm = `${m[3]}-${m[2]}-${m[1]}`; salvar(); renderAcesso();
          concluirCadastroInicial(dados, tipo, `✅ Você já tinha cadastro: seus 30 dias valem até ${dataBR(a.expiraEm)}.`);
        }
      }
    } catch (err) {
      if (st) st.textContent = err.message;
      aviso(err.message);
    }
  });
}
mostrarConvite30();
decidirTelaInicial();

renderLicencaRegistrada();

/* ---------- Avaliação antes de expirar (v14, Kleber 2026-12-22) ----------
   Convite com áudio (voz feminina) + formulário curto (6 perguntas),
   na janela de aviso 3/2/1 dias e acessível manualmente. Não bloqueia
   o uso; "Responder depois" adia para o dia seguinte; uma vez por
   licença. Envio para o servidor; offline fica pendente e reenvia. */
const URL_AVALIACAO=endpointOficial('/influencers/avaliacao.php');
const TEXTO_AUDIO_AVALIACAO = 'Olá! Que bom ter você com a gente no BipNota. Seu acesso está chegando ao fim, e a sua opinião vale muito para nós. Você pode avaliar sua experiência em menos de dois minutos? Conte o que você mais gostou, o que incomodou e o que podemos melhorar. É rapidinho, e ajuda a deixar o BipNota cada vez melhor para você e para a sua família. Muito obrigado!';
function chaveLicencaAvaliacao(acesso) {
  if (!acesso) return 'sem-acesso';
  return [acesso.tipo || '', acesso.expiraEm || '', acesso.codigo || acesso.email || ''].join('|');
}
function avaliacaoJaRespondida(acesso) {
  const av = estado.avaliacao;
  return !!(av && av.respondidaEm && av.licencaChave === chaveLicencaAvaliacao(acesso));
}
function deveConvidarAvaliacao(acesso, hoje = hojeISO()) {
  if (!acesso || !acesso.expiraEm) return false; // dono: sem expiração, sem convite automático
  const d = diasParaExpirar(acesso, hoje);
  if (d === null || d < 1 || d > 3) return false;
  if (avaliacaoJaRespondida(acesso)) return false;
  const av = estado.avaliacao;
  if (av && av.licencaChave === chaveLicencaAvaliacao(acesso) && av.adiadoEm === hoje) return false;
  return true;
}
let notaAvaliacao = 0;
function abrirAvaliacao() {
  const t = $('#textoAudioAvaliacao'); if (t) t.textContent = TEXTO_AUDIO_AVALIACAO;
  const f = $('#formAvaliacao'), o = $('#avaliacaoObrigado');
  if (f) f.classList.remove('oculto');
  if (o) o.classList.add('oculto');
  mostrarView('avaliacao');
}
async function enviarAvaliacaoServidor(dados) { bloquearEscritaProducao(URL_AVALIACAO);
  const r = await fetch(URL_AVALIACAO, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(dados)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.erro || 'falha_envio');
  return j;
}
async function reenviarAvaliacaoPendente() {
  const av = estado.avaliacao;
  if (!av || !av.pendenteEnvio) return;
  try {
    await enviarAvaliacaoServidor(av.pendenteEnvio);
    av.pendenteEnvio = null; salvar();
  } catch (e) { /* continua pendente; tenta de novo na próxima abertura */ }
}
function opcoesSelecionadas(grupo) {
  return [...document.querySelectorAll('.opcoes-avaliacao[data-grupo="' + grupo + '"] button.selecionada')]
    .map((b) => b.textContent.trim());
}
const _btnAudioAval = $('#btnAudioAvaliacao');
if (_btnAudioAval) _btnAudioAval.addEventListener('click', () => {
  const t = $('#textoAudioAvaliacao'); if (t) t.textContent = TEXTO_AUDIO_AVALIACAO;
  falar(TEXTO_AUDIO_AVALIACAO);
});
const _btnAvalRapido = $('#btnAvaliarRapido');
if (_btnAvalRapido) _btnAvalRapido.addEventListener('click', () => abrirAvaliacao());
document.querySelectorAll('#estrelasAvaliacao button').forEach((b) => {
  b.addEventListener('click', () => {
    notaAvaliacao = Number(b.dataset.nota);
    document.querySelectorAll('#estrelasAvaliacao button').forEach((x) => {
      x.textContent = Number(x.dataset.nota) <= notaAvaliacao ? '★' : '☆';
    });
  });
});
document.querySelectorAll('.opcoes-avaliacao').forEach((grupo) => {
  grupo.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => {
      if (grupo.classList.contains('unica')) {
        grupo.querySelectorAll('button').forEach((x) => x.classList.remove('selecionada'));
      }
      b.classList.toggle('selecionada');
    });
  });
});
const _btnAvalDepois = $('#btnAvaliacaoDepois');
if (_btnAvalDepois) _btnAvalDepois.addEventListener('click', () => {
  estado.avaliacao = Object.assign({}, estado.avaliacao, {
    licencaChave: chaveLicencaAvaliacao(estado.acesso), adiadoEm: hojeISO()
  });
  salvar(); mostrarView('inicio');
  aviso('Sem problema! Você pode avaliar depois pelo botão ⭐ na tela inicial.');
});
const _btnAvalVoltar = $('#btnAvaliacaoVoltar');
if (_btnAvalVoltar) _btnAvalVoltar.addEventListener('click', () => mostrarView('inicio'));
const _formAval = $('#formAvaliacao');
if (_formAval) _formAval.addEventListener('submit', async (e) => {
  e.preventDefault();
  const status = $('#statusAvaliacao');
  if (!notaAvaliacao) { if (status) status.textContent = 'Toque nas estrelas para dar sua nota (pergunta 1).'; return; }
  const a = estado.acesso || {};
  const dados = {
    nota: notaAvaliacao,
    gostou: opcoesSelecionadas('gostou'),
    gostou_livre: $('#avalGostouLivre').value.trim(),
    incomodou: opcoesSelecionadas('incomodou'),
    incomodou_livre: $('#avalIncomodouLivre').value.trim(),
    melhoria: $('#avalMelhoria').value.trim(),
    indicaria: (opcoesSelecionadas('indicaria')[0] || ''),
    comentario: $('#avalComentario').value.trim(),
    tipo_acesso: a.tipo || 'sem-acesso',
    expira_em: a.expiraEm || '',
    codigo: a.codigo || '',
    email: a.email || (estado.cadastroInicial && estado.cadastroInicial.email) || '',
    nome: (estado.cadastroInicial && estado.cadastroInicial.nome) || estado.perfil.titular || '',
    enviado_em: new Date().toISOString()
  };
  estado.avaliacao = {
    licencaChave: chaveLicencaAvaliacao(estado.acesso),
    respondidaEm: hojeISO(), adiadoEm: null, pendenteEnvio: dados
  };
  salvar();
  if (status) status.textContent = 'Enviando sua avaliação…';
  try {
    await enviarAvaliacaoServidor(dados);
    estado.avaliacao.pendenteEnvio = null; salvar();
  } catch (err) {
    if (status) status.textContent = 'Sem internet agora: sua avaliação ficou guardada neste celular e será enviada sozinha quando houver conexão.';
  }
  _formAval.classList.add('oculto');
  const o = $('#avaliacaoObrigado'); if (o) o.classList.remove('oculto');
  renderAcesso();
});




/* ---------- v21: Encomendas, alerta loja, Indique e Ganhe ---------- */
function irParaCartao(view,id){ mostrarView(view); const el=document.getElementById(id);
  if(el) setTimeout(()=>el.scrollIntoView({behavior:'smooth',block:'start'}),60); }
const _bEnc=$('#btnEncomendaRapido'); if(_bEnc) _bEnc.addEventListener('click',()=>irParaCartao('registrar','cartaoEncomenda'));
const _bInd=$('#btnIndiqueRapido'); if(_bInd) _bInd.addEventListener('click',()=>irParaCartao('familia','cartaoIndique'));
const _fEnc=$('#formEncomenda');
if(_fEnc) _fEnc.addEventListener('submit',(e)=>{ e.preventDefault();
  const loja=$('#encLoja').value, pedido=$('#encPedido').value.trim(),
        produto=$('#encProduto').value.trim(), total=parseValor($('#encValor').value);
  if(!(total>0)){ aviso('Informe o valor da encomenda.'); return; }
  const novaEnc={id:novoId('c'),usuario:(pessoas()[0]||'Titular'),loja,
    data:hojeISO(),total,pagamento:$('#encPagamento').value,categoria:'Casa',
    itens:produto?[{nome:produto+(pedido?' (pedido '+pedido+')':''),valor:total}]:[],
    origem:'encomenda',documentoGerencial:false,partes:1,pendente:false,statusCaptura:''};
  if(detectarDuplicidade(estado.compras,novaEnc)){
    novaEnc.statusCaptura='duplicado'; novaEnc.pendente=true;
    novaEnc.motivoPendente='Possível duplicidade: fora do saldo, sem apagar nenhum registro.'; }
  estado.compras.push(novaEnc);
  if(!salvar()){ render(); return; }
  render(); e.target.reset();
  $('#statusEncomenda').textContent='✅ Encomenda guardada. Bipou, guardou!';
  aviso('Encomenda guardada.'); mostrarView('inicio'); });
const _inEnc=$('#inputEtiqueta');
if(_inEnc) _inEnc.addEventListener('change',async(e)=>{ const arq=e.target.files[0]; e.target.value='';
  if(!arq) return; // cancelar nao apaga o formulario
  if(arq.type && !/^image\//.test(arq.type)){ $('#statusEncomenda').textContent='Esse arquivo não é imagem. Preencha loja, produto e valor.'; return; }
  const st=$('#statusEncomenda'); st.textContent='Lendo a etiqueta…';
  const qr=await detectarQr(arq,false);
  if(qr){ $('#encPedido').value=qr.texto.slice(0,80);
    st.textContent='Código da etiqueta lido e guardado no campo Pedido. Confira produto e valor — a etiqueta de entrega normalmente NÃO traz o conteúdo nem o preço.'; }
  else st.textContent='Não li código na etiqueta. Preencha loja, produto e valor (pode falar por voz no botão Falar). A etiqueta normalmente não traz conteúdo nem preço.'; });
/* Alerta loja: opt-in, só com app aberto (PWA não roda em segundo plano
   de forma confiável). Sem API de lugares, não dá para saber se é loja:
   lembrete genérico ao parar de se mover, no máximo 1x/2h. */
let watchLoja=null, ultimoAlertaLoja=0;
function lembreteCupom(){ const agora=Date.now();
  if(agora-ultimoAlertaLoja<2*60*60*1000) return; ultimoAlertaLoja=agora;
  const msg='Lembre-se de solicitar e fotografar seu cupom fiscal! 📷';
  aviso(msg); falar(msg);
  if('Notification' in window && Notification.permission==='granted')
    try{ new Notification('BipNota',{body:msg}); }catch(e){} }
async function alternarAlertaLoja(ligar){
  const st=$('#statusAlertaLoja');
  estado.alertaLoja=!!ligar; salvar();
  if(!ligar){ if(watchLoja!==null&&navigator.geolocation) navigator.geolocation.clearWatch(watchLoja);
    watchLoja=null; if(st) st.textContent='Lembrete desligado.'; return; }
  if(!navigator.geolocation){ if(st) st.textContent='Este aparelho não oferece localização.'; return; }
  if('Notification' in window && Notification.permission==='default')
    try{ await Notification.requestPermission(); }catch(e){}
  let ultima=null;
  watchLoja=navigator.geolocation.watchPosition((pos)=>{
    const v=pos.coords.speed;
    if(ultima && v!==null && v<0.5 && ultima.v!==null && ultima.v>2) lembreteCupom();
    ultima={v,lat:pos.coords.latitude,lon:pos.coords.longitude};
  },()=>{ if(st) st.textContent='Localização não autorizada. Ative a permissão para o lembrete funcionar.'; },
  {enableHighAccuracy:false,maximumAge:120000,timeout:20000});
  if(st) st.textContent='✅ Lembrete ligado (experimental): com o BipNota aberto, ao você parar de se mover ele lembra do cupom, no máximo 1 vez a cada 2 horas. Gasta um pouco de bateria. Não identifica a loja sozinho.';
}
const _chkAlerta=$('#chkAlertaLoja');
if(_chkAlerta){ _chkAlerta.checked=!!estado.alertaLoja;
  _chkAlerta.addEventListener('change',()=>alternarAlertaLoja(_chkAlerta.checked));
  if(estado.alertaLoja) alternarAlertaLoja(true); }
/* Indique e Ganhe: 5 convertidos = 1 mês grátis (conversão confirmada
   no servidor/admin; aqui só registro, sem inventar conversão). */
const URL_INDICACOES=endpointOficial('/influencers/indicacoes.php');
function renderIndicacoes(){ const el=$('#listaIndicacoes'); if(!el) return;
  const lista=estado.indicacoes||[];
  const convertidos=lista.filter(i=>i.status==='convertido').length;
  const meses=Math.floor(convertidos/5);
  $('#resumoIndicacoes').textContent=lista.length
    ? `${lista.length} indicado(s) · ${convertidos} convertido(s) · faltam ${5-(convertidos%5)} para o próximo mês grátis${meses?' · '+meses+' mês(es) grátis conquistado(s)':''}.`
    : 'Nenhum indicado ainda. A cada 5 indicados que virarem clientes, você ganha 1 mês grátis.';
  el.innerHTML=lista.map(i=>`<div class="compra"><div class="info"><div class="loja">${escapar(i.nome)}</div>
    <div class="detalhe">${escapar(i.whatsapp)} · ${dataBR(i.data)} · ${i.status==='convertido'?'✅ convertido':'⏳ aguardando conversão'}</div></div></div>`).join(''); }
async function enviarIndicacao(ind){ bloquearEscritaProducao(URL_INDICACOES);
  const r=await fetch(URL_INDICACOES,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({indicado_nome:ind.nome,indicado_whatsapp:ind.whatsapp,
      indicador_nome:(estado.cadastroInicial&&estado.cadastroInicial.nome)||estado.perfil.titular||'',
      indicador_email:(estado.cadastroInicial&&estado.cadastroInicial.email)||'',
      indicador_whatsapp:(estado.cadastroInicial&&estado.cadastroInicial.whatsapp)||''})});
  const j=await r.json().catch(()=>({})); if(!r.ok||!j.ok) throw new Error(j.erro||'falha'); return j; }
const _fInd=$('#formIndique');
if(_fInd) _fInd.addEventListener('submit',async(e)=>{ e.preventDefault();
  const nome=$('#indNome').value.trim(), whats=$('#indWhatsApp').value.trim();
  if(!nome||whats.replace(/\D/g,'').length<10){ aviso('Informe nome e WhatsApp com DDD do indicado.'); return; }
  if((estado.indicacoes||[]).some(i=>i.whatsapp.replace(/\D/g,'')===whats.replace(/\D/g,''))){
    aviso('Esse WhatsApp já foi indicado por você.'); return; }
  const ind={nome,whatsapp:whats,data:hojeISO(),status:'aguardando',pendenteEnvio:true};
  estado.indicacoes=estado.indicacoes||[]; estado.indicacoes.push(ind); salvar(); renderIndicacoes();
  e.target.reset();
  const st=$('#statusIndique'); st.textContent='Registrando indicação…';
  try{ await enviarIndicacao(ind); ind.pendenteEnvio=false; salvar();
    st.textContent='✅ Indicação registrada! Quando ela virar cliente, conta para o seu mês grátis.'; }
  catch(err){ st.textContent='Guardada neste celular; será enviada sozinha quando houver internet/servidor.'; } });
renderIndicacoes();

/* ---------- Aviso de atualização instalada (v15, Kleber 2026-12-22) ----------
   A versão nova baixa em silêncio (service worker) e entra na abertura
   seguinte. Aqui comparamos APP_VERSAO com a última versão vista neste
   aparelho: se mudou e a pessoa já usava o app, mostramos uma única vez
   "Atualização instalada" + novidades + botão Entendi. Não bloqueia o
   uso e não mexe em cadastro/dados. Quem está chegando agora não vê
   aviso de atualização — só registramos a versão. */
function verificarAvisoAtualizacao() {
  const vista = estado.ultimaVersaoVista;
  if (vista === APP_VERSAO) return;
  const jaUsava = !!(estado.cadastroInicial || estado.acesso || (estado.compras && estado.compras.length));
  if (!jaUsava) { estado.ultimaVersaoVista = APP_VERSAO; salvar(); return; }
  const caixa = $('#avisoAtualizacao');
  if (!caixa) { estado.ultimaVersaoVista = APP_VERSAO; salvar(); return; }
  const txt = $('#avisoAtualizacaoNovidades');
  if (txt) txt.textContent = NOVIDADES_VERSAO;
  caixa.classList.remove('oculto');
  const btn = $('#btnAvisoAtualizacaoEntendi');
  if (btn) btn.onclick = () => {
    estado.ultimaVersaoVista = APP_VERSAO; salvar();
    caixa.classList.add('oculto');
  };
}
verificarAvisoAtualizacao();
recuperarFilaAntiga(); render();
(function(){ const pend=renderPendentes();
  if(pend.length){ mostrarView('inicio'); renderPendentes();
    const cp=$('#cartaoPendentes'); if(cp) setTimeout(()=>cp.scrollIntoView({block:'start'}),300); }
})();
document.addEventListener('visibilitychange',()=>{ if(!document.hidden){ renderPendentes(); } });
window.addEventListener('pageshow',()=>{ renderPendentes(); });
window.addEventListener('focus',()=>{ renderPendentes(); });
setTimeout(()=>{ if((estado.filaCapturas||[]).length) agendarProcessamentoFila(); },400);
document.addEventListener('visibilitychange',()=>{ if(!document.hidden&&(estado.filaCapturas||[]).length) agendarProcessamentoFila(); });
window.addEventListener('offline',()=>{ atualizarEstadoConexao(); renderPendentes();
  aviso('📴 Sem conexão — aguardando conexão. Cupons guardados pendentes, fora do saldo.'); });
window.addEventListener('online',()=>{ atualizarEstadoConexao();
  let aguardando=0;
  for(const c of (estado.compras||[])) if(c.statusCaptura==='aguardando-conexao'){ c.statusCaptura=''; aguardando++; }
  if(aguardando){ salvar(); render();
    aviso(detectarAndroidWebView()
      ? '✅ Conexão voltou. Toque em Abrir a Secretaria da Fazenda no cupom pendente para validar.'
      : '✅ Conexão voltou. Tentando os cupons pendentes de novo…'); }
  if((estado.filaCapturas||[]).length) agendarProcessamentoFila(); aquecerTesseract(); setTimeout(()=>tentarPendentesAutomaticos().catch(()=>{}),800); });
aquecerTesseract(); // v35: idle, online, sem bloquear a abertura
const _btnVozQr=document.querySelector('#btnOuvirInstrucaoQr');
if(_btnVozQr) _btnVozQr.addEventListener('click',()=>falar('Fotografe o QR Code do cupom. Depois toque em Abrir a Secretaria da Fazenda, valide as caixinhas de segurança e compartilhe a lista de produtos para o BipNota. Até conferir, a compra fica pendente, fora do saldo.'));


/* Pendente com QR fiscal: reprocessa localmente (OCR/assistido) ao
   abrir o app / voltar online / tocar no botao: recoloca na fila com
   a foto original guardada e o processo inteiro roda (SEFAZ com
   sessao -> OCR da foto). Teto de tentativas para nao gastar dados:
   automatico ate 6 vezes, no minimo 5 min entre tentativas; o botao
   manual forca na hora. */
async function retentarPendenteAutomatico(compra,forcar){
  if(!compra) return false;
  if(estaOffline()){
    // Estado aguardando conexao: nao tenta, nao perde, nao confirma.
    if((compra.pendente||compra.itensPendentes)&&compra.statusCaptura!=='duplicado'&&!compra.divergenciaSoma){
      compra.statusCaptura='aguardando-conexao';
      compra.motivoPendente='Sem conexão agora. Cupom guardado pendente, fora do saldo: quando a internet voltar, abra a Secretaria da Fazenda e valide pelo fluxo assistido.';
      salvar(); render();
    }
    return false;
  }
  // Fase 1: dentro do app a SEFAZ exige validacao manual; nunca abrir
  // sozinho ao iniciar/retornar. O botao do pendente chama o nativo.
  if(detectarAndroidWebView()) return false;
  if(Number(compra.total)>0&&!compra.itensPendentes) return false;
  if(!compra.pendente&&!compra.itensPendentes) return false;
  if(!compra.consultaSefaz) compra.consultaSefaz=urlConsultaDaChave(compra.chaveNfce);
  if(!compra.consultaSefaz&&!compra.fotoId) return false;
  if(!compra.fotoId&&compra.consultaSefaz){
    // v42: sem foto guardada, consulta direto pela URL do QR; nunca
    // recoloca na fila para virar erro-foto e perder a Fazenda.
    if(!forcar){
      if((compra.tentativasAutomaticas||0)>=6) return false;
      if(compra.ultimaTentativaAutomatica&&Date.now()-compra.ultimaTentativaAutomatica<5*60*1000) return false;
    }
    compra.tentativasAutomaticas=(compra.tentativasAutomaticas||0)+1;
    compra.ultimaTentativaAutomatica=Date.now();
    const sefaz=await consultarSefaz(compra.consultaSefaz,22000);
    const ok=!!(sefaz&&Number(sefaz.total)>0&&aplicarDanfeNaCompra(compra,sefaz));
    salvar(); render();
    return ok&&!compra.itensPendentes;
  }
  if((estado.filaCapturas||[]).some(i=>i.compraId===compra.id)) return false;
  if(!forcar){
    if((compra.tentativasAutomaticas||0)>=6) return false;
    if(compra.ultimaTentativaAutomatica&&Date.now()-compra.ultimaTentativaAutomatica<5*60*1000) return false;
  }
  const id=compra.fotoId||novoId('cap');
  compra.statusCaptura='processando';
  estado.filaCapturas=estado.filaCapturas||[];
  estado.filaCapturas.push({id,compraId:compra.id,data:compra.data,status:'guardado',foto:''});
  salvar(); render();
  await processarFilaCapturas().catch(()=>{});
  return !compra.pendente&&Number(compra.total)>0;
}
async function tentarPendentesAutomaticos(){
  for(const c of [...(estado.compras||[])])
    await retentarPendenteAutomatico(c,false).catch(()=>{});
}
setTimeout(()=>tentarPendentesAutomaticos().catch(()=>{}),1500);

/* ===== v37: retorno da Fazenda sem copiar/colar =====
   Web Share Target: na pagina da DANFE, Compartilhar -> BipNota.
   O service worker guarda texto/arquivo em IndexedDB
   'bipnota-share' e redireciona para ?compartilhado=1. Aqui o app
   le, casa com o pendente pela chave (ou o pendente mais recente),
   extrai produtos/total com parseDanfeSefaz e totaliza.
   Reserva: print da lista de produtos (OCR) pelo botao do pendente. */
function idbShare(){return new Promise((res,rej)=>{try{const r=indexedDB.open('bipnota-share',1);
  r.onupgradeneeded=()=>r.result.createObjectStore('inbox');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);}catch(e){rej(e);}});}
/* v50.8 [HISTORICO] ANTI-PERDA: cada recebimento tem id unico e estado
   RECEBIDO -> EM_PROCESSAMENTO -> CONCLUIDO | ERRO_RECUPERAVEL.
   Blob/MIME/nome/erro preservados; exclusao da inbox SO apos
   persistencia confirmada na compra. Reprocessar nao duplica
   compra (aplicarDanfe mescla itens) nem sobrescreve outro envio. */
const SHARE_ESTADOS=['RECEBIDO','EM_PROCESSAMENTO','CONCLUIDO','ERRO_RECUPERAVEL'];
function sharePodeExcluir(estado){return estado==='CONCLUIDO';}
function shareTransicaoValida(de,para){
  const ok={RECEBIDO:['EM_PROCESSAMENTO','ERRO_RECUPERAVEL'],
    EM_PROCESSAMENTO:['CONCLUIDO','ERRO_RECUPERAVEL'],
    ERRO_RECUPERAVEL:['EM_PROCESSAMENTO'],CONCLUIDO:[]};
  return !!(ok[de]&&ok[de].includes(para));}
function novoShareId(){try{return 'share-'+crypto.randomUUID();}catch(e){}
  return 'share-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);}
function idbReq(rq){return new Promise((res,rej)=>{rq.onsuccess=()=>res(rq.result);rq.onerror=()=>rej(rq.error);});}
async function shareListar(){
  const db=await idbShare(); const store=db.transaction('inbox').objectStore('inbox');
  const [chaves,valores]=await Promise.all([idbReq(store.getAllKeys()),idbReq(store.getAll())]);
  const lista=[];
  for(let i=0;i<chaves.length;i++){ const v=valores[i]; if(!v) continue;
    if(chaves[i]==='ultimo'&&!v.id){ v.id=novoShareId(); v.estado=v.estado||'RECEBIDO';
      const db2=await idbShare(); const tx=db2.transaction('inbox','readwrite');
      tx.objectStore('inbox').put(v,v.id); tx.objectStore('inbox').delete('ultimo');
      await new Promise((res,rej)=>{tx.oncomplete=res;tx.onerror=()=>rej(tx.error);}); }
    lista.push(v); }
  return lista.sort((a,b)=>(a.em||0)-(b.em||0));}
async function shareAtualizar(rec){
  const db=await idbShare();
  await new Promise((res,rej)=>{const tx=db.transaction('inbox','readwrite');
    tx.objectStore('inbox').put(rec,rec.id); tx.oncomplete=res; tx.onerror=()=>rej(tx.error);});}
async function shareExcluir(rec){
  if(!sharePodeExcluir(rec.estado)) return false; // nunca apaga nao concluido
  const db=await idbShare();
  await new Promise((res,rej)=>{const tx=db.transaction('inbox','readwrite');
    tx.objectStore('inbox').delete(rec.id); tx.oncomplete=res; tx.onerror=()=>rej(tx.error);});
  return true;}
async function lerCompartilhado(){
  // NAO exclui: marca EM_PROCESSAMENTO e devolve o mais antigo pendente.
  try{ const lista=await shareListar();
    const rec=lista.find(r=>r.estado==='RECEBIDO'||r.estado==='ERRO_RECUPERAVEL'||!r.estado);
    if(!rec) return null;
    rec.estado='EM_PROCESSAMENTO'; rec.tentativas=(rec.tentativas||0)+1;
    await shareAtualizar(rec); return rec;
  }catch(e){ return null; }
}
async function shareFallbackListar(){
  try{ if(typeof caches==='undefined') return [];
    const cache=await caches.open('bipnota-share-fallback');
    const chaves=await cache.keys(); const lista=[];
    for(const chave of chaves){ const resp=await cache.match(chave); if(!resp) continue;
      let meta={}; try{ meta=JSON.parse(decodeURIComponent(resp.headers.get('x-bipnota-meta')||'')); }catch(e){}
      const dec=v=>{try{return decodeURIComponent(v||'')}catch(e){return v||''}};
      const blob=await resp.clone().blob();
      const nome=meta.nome||dec(resp.headers.get('x-bipnota-nome'))||'compartilhado';
      const mime=meta.mime||resp.headers.get('x-bipnota-mime')||blob.type||'';
      lista.push({id:meta.id||resp.headers.get('x-bipnota-id')||novoShareId(),
        estado:meta.estado||'RECEBIDO',title:meta.title??dec(resp.headers.get('x-bipnota-title')),
        text:meta.text??dec(resp.headers.get('x-bipnota-text')),url:meta.url??dec(resp.headers.get('x-bipnota-url')),
        file:blob.size?new File([blob],nome,{type:mime}):null,nome,mime,
        tamanho:meta.tamanho??blob.size,em:meta.em||0,origem:meta.origem||'web-share-target-fallback',
        tentativas:meta.tentativas||0,erro:meta.erro||'',_cacheKey:chave.url}); }
    return lista.sort((a,b)=>(a.em||0)-(b.em||0));
  }catch(e){ return []; }
}
async function shareFallbackAtualizar(rec){
  const cache=await caches.open('bipnota-share-fallback');
  const meta={id:rec.id,url:rec.url||'',title:rec.title||'',text:rec.text||'',nome:rec.nome||'',
    mime:rec.mime||'',tamanho:rec.tamanho??(rec.file?rec.file.size:0),em:rec.em||Date.now(),
    origem:rec.origem||'web-share-target-fallback',estado:rec.estado,tentativas:rec.tentativas||0,erro:rec.erro||''};
  await cache.put(new Request(rec._cacheKey),new Response(rec.file||new Blob([''],{type:'text/plain'}),
    {headers:{'x-bipnota-meta':encodeURIComponent(JSON.stringify(meta)),'x-bipnota-id':rec.id,
      'x-bipnota-url':encodeURIComponent(rec.url||''),'x-bipnota-nome':encodeURIComponent(rec.nome||'compartilhado'),
      'x-bipnota-mime':rec.mime||'','x-bipnota-title':encodeURIComponent(rec.title||''),
      'x-bipnota-text':encodeURIComponent(rec.text||'')}}));
}
async function shareFallbackCache(){
  const lista=await shareFallbackListar();
  const rec=lista.find(r=>r.estado!=='CONCLUIDO'); if(!rec) return null;
  rec.estado='EM_PROCESSAMENTO'; rec.tentativas=(rec.tentativas||0)+1;
  await shareFallbackAtualizar(rec); return rec;
}
async function shareConcluir(rec){
  rec.estado='CONCLUIDO'; rec.erro='';
  if(rec._cacheKey){ try{ const cache=await caches.open('bipnota-share-fallback');
    await cache.delete(rec._cacheKey); }catch(e){} return true; }
  await shareAtualizar(rec); return shareExcluir(rec);
}
async function shareFalhar(rec,erro){
  rec.estado='ERRO_RECUPERAVEL'; rec.erro=String(erro&&erro.message||erro||'sem_produtos_total');
  try{ if(rec._cacheKey) await shareFallbackAtualizar(rec); else await shareAtualizar(rec); }catch(e){}
  mostrarReprocessarShare();
}
function mostrarReprocessarShare(){
  try{ let b=document.querySelector('#btnReprocessarShare');
    if(!b){ b=document.createElement('button'); b.id='btnReprocessarShare'; b.type='button';
      b.textContent='Documento guardado: tentar ler de novo / importar manualmente';
      b.style.cssText='position:fixed;left:12px;right:12px;bottom:12px;z-index:9999;padding:14px;font-size:16px';
      document.body.appendChild(b); }
    b.onclick=async()=>{ const ok=await processarCompartilhado();
      if(!ok){ const inp=document.querySelector('#inputPrintSefaz'); if(inp) inp.click(); } };
    b.classList.remove('oculto');
  }catch(e){}
}
function pendenteParaDanfe(dados){
  const lista=(estado.compras||[]).filter(c=>(c.pendente||c.itensPendentes)&&c.statusCaptura!=='duplicado');
  if(dados&&dados.chave){
    const m=lista.find(c=>c.chaveNfce===dados.chave); if(m) return m;
    // v42 AUDITORIA: print de OUTRO cupom nao pode totalizar o pendente
    // mais recente. Chave presente e divergente = nao aplica.
    if(lista.some(c=>c.chaveNfce)) return null;
  }
  // ATLAS: sem chave, so associa se houver UM unico pendente (sem ambiguidade).
  return lista.length===1 ? lista[0] : null;
}
async function aplicarRetornoFazenda(texto,arquivo){
  const classe=texto?classificarDocumento(texto):null;
  if(classe&&classe.alerta){
    const compra=pendenteParaDanfe(null);
    if(compra){ compra.documentoGerencial=true; compra.tipoDocumento=classe.tipo;
      compra.pendente=true; compra.confirmadoGerencial=false;
      compra.motivoPendente='Documento gerencial/não fiscal ('+classe.tipo+') recebido: fora do saldo até você confirmar conscientemente o total.';
      salvar(); render(); }
    aviso('⚠️ Documento gerencial/não fiscal: guardado pendente, fora do saldo, até você confirmar.');
    return 'preservar'; // v50.8 [HISTORICO] anti-perda: sem total confirmado, documento fica na inbox
  }
  if(classe&&classe.revisaoNecessaria){
    // P29 ambiguo: sem sinal fiscal claro nao confirma automaticamente.
    const compra=pendenteParaDanfe(null);
    if(compra){ compra.revisaoNecessaria=true; compra.pendente=true;
      compra.confirmadoGerencial=false;
      compra.motivoPendente='Revisão necessária: documento recebido sem sinal fiscal claro, fora do saldo até você confirmar conscientemente o total.';
      salvar(); render(); }
    aviso('⚠️ Revisão necessária: guardado pendente, fora do saldo, até você confirmar.');
    return 'preservar'; // v50.8 [HISTORICO] anti-perda
  }
  let dados=null;
  if(texto&&String(texto).trim()) dados=parseDanfeSefaz(texto);
  if((!dados||!(dados.total>0))&&arquivo){
    const t=await lerTextoRapido(arquivo);
    if(t.trim()){ dados=parseDanfeSefaz(t); dados.origem='ocr-print-compartilhado'; }
  }
  if(!dados||!(dados.total>0)) return false;
  const compra=pendenteParaDanfe(dados);
  if(!compra) return false;
  if(!aplicarDanfeNaCompra(compra,dados)){
    // P14: divergencia/falta de total = pendente visivel, nao confirma.
    salvar(); render();
    aviso('⚠️ '+(compra.motivoPendente||'Produtos recebidos, mas não confirmados. Cupom mantido pendente, fora do saldo.'));
    return true; // tratado: nao mostrar o aviso generico de compartilhamento
  }
  if(compra.fonteDados!=='ocr') compra.origem='qr-sefaz-validado-compartilhado';
  salvar(); render();
  aviso('✅ Produtos da Fazenda recebidos e totalizados: '+BRL.format(compra.total)+'. Bipou, guardou!');
  return true;
}
async function processarCompartilhado(){
  let rec=await lerCompartilhado();
  if(!rec) rec=await shareFallbackCache();
  if(!rec){
    if(typeof location!=='undefined'&&/[?&]compartilhado=erro/.test(location.search)){
      aviso('Não consegui guardar o compartilhamento neste aparelho. Importe o print manualmente: nada foi totalizado.');
      mostrarReprocessarShare(); }
    return false; }
  const texto=[rec.title,rec.text,rec.url].filter(Boolean).join('\n');
  try{
    const ok=await aplicarRetornoFazenda(texto,rec.file||null);
    if(ok===true){ await shareConcluir(rec); // so agora sai da inbox
      const b=document.querySelector('#btnReprocessarShare'); if(b) b.classList.add('oculto');
      return true; }
    await shareFalhar(rec,ok==='preservar'?'documento_sem_total_confirmado_preservado':'sem_produtos_total_ou_sem_pendente_compativel');
    aviso('Recebi e GUARDEI o documento, mas sem produtos/total ainda. Ele não foi apagado: toque no botão abaixo para tentar de novo ou importar manualmente.');
    return false;
  }catch(e){
    await shareFalhar(rec,e);
    aviso('Erro ao ler o documento compartilhado. Ele ficou GUARDADO para tentar de novo, sem duplicar a compra.');
    return false;
  }
}
const _inputPrint=document.querySelector('#inputPrintSefaz');
if(_inputPrint) _inputPrint.addEventListener('change',async(e)=>{
  const arquivos=[...(e.target.files||[])]; e.target.value=''; if(!arquivos.length) return;
  aviso('Lendo a lista de produtos da Fazenda ('+arquivos.length+' print(s))…');
  // v42: lista longa nao cabe num print: le todos e mescla os itens.
  let compra=(alvoPrintId&&estado.compras.find(c=>c.id===alvoPrintId))||null;
  alvoPrintId=''; let aplicou=false;
  for(const arquivo of arquivos){
    const texto=await lerTextoRapido(arquivo);
    const classePrint=texto.trim()?classificarDocumento(texto):null;
    if(classePrint&&classePrint.alerta){
      const alvo=(alvoPrintId&&estado.compras.find(c=>c.id===alvoPrintId))||pendenteParaDanfe(null);
      if(alvo){ alvo.documentoGerencial=true; alvo.tipoDocumento=classePrint.tipo;
        alvo.pendente=true; alvo.confirmadoGerencial=false;
        alvo.motivoPendente='Documento gerencial/não fiscal ('+classePrint.tipo+'): fora do saldo até você confirmar conscientemente o total.';
        salvar(); render(); }
      aviso('⚠️ Documento gerencial/não fiscal: guardado pendente, fora do saldo, até você confirmar.');
      continue;
    }
    if(classePrint&&classePrint.revisaoNecessaria){
      const alvo=(alvoPrintId&&estado.compras.find(c=>c.id===alvoPrintId))||pendenteParaDanfe(null);
      if(alvo){ alvo.revisaoNecessaria=true; alvo.pendente=true;
        alvo.confirmadoGerencial=false;
        alvo.motivoPendente='Revisão necessária: print sem sinal fiscal claro, fora do saldo até você confirmar conscientemente o total.';
        salvar(); render(); }
      aviso('⚠️ Revisão necessária: guardado pendente, fora do saldo, até você confirmar.');
      continue;
    }
    const dados=texto.trim()?parseDanfeSefaz(texto):null; if(dados) dados.origem='ocr-print-sefaz';
    if(!dados) continue;
    if(!compra) compra=pendenteParaDanfe(dados);
    if(!compra) break;
    if(dados.chave&&compra.chaveNfce&&dados.chave!==compra.chaveNfce) continue;
    if(!(dados.total>0)&&dados.itens&&dados.itens.length){
      // P14: soma dos itens do print nao substitui o total do cupom.
      dados.total=Math.round(dados.itens.reduce((a,i)=>a+i.valor,0)*100)/100;
      dados.totalEhSomaItens=true;
    }
    if(dados.total>0&&aplicarDanfeNaCompra(compra,dados)) aplicou=true;
  }
  if(compra&&(aplicou||compra.divergenciaSoma)){
    if(aplicou&&compra.fonteDados!=='ocr') compra.origem='qr-sefaz-validado-print';
    salvar(); render();
    aviso(compra.divergenciaSoma
      ? '⚠️ '+compra.motivoPendente
      : compra.itensPendentes
      ? 'Total guardado: '+BRL.format(compra.total)+'. Falta a lista de produtos: envie o print com os itens.'
      : '✅ Produtos da Fazenda totalizados: '+BRL.format(compra.total)+' ('+(compra.itens||[]).length+' itens). Bipou, guardou!');
  }else aviso('Não consegui ler produtos/total neste(s) print(s). Tire outro print com lista e total visíveis ou complete o total manualmente no registro pendente — chave e data foram preservadas.');
});
if(typeof location!=='undefined'&&/[?&]compartilhado=(1|erro)/.test(location.search)){
  setTimeout(()=>processarCompartilhado().catch(()=>{}),300);
}


/* v47: funcoes puras exportaveis p/ testes headless T01-T20.
   No browser: window.BipNotaPuro. Em Node/vm com stubs de DOM:
   module.exports. Require direto sem stubs nao e suportado porque o
   restante do arquivo liga a interface ao carregar. */
const BipNotaPuro={APP_VERSAO,paraCentavos,deCentavos,somar,agrupar,parseValor,parseItens,
  compraConfirmada,elegivelTotal,comprasConfirmadas,conferirSomaItens,detectarDuplicidade,
  aplicarDedupChave,normalizarCompra,filtrarHistorico,aplicarEdicaoCompra,completarTotalPendente,
  analisarDocumento,classificarDocumento,escapar,fotoSegura,dataValidaISO,
  chaveNfceValida,chaveAtlasScValida,UF_NFCE_27,ufDaChave,urlConsultaDaChave,shareFallbackListar,consultarSefaz,parseQrNfce,processarEntradaQr,extrairTextoQrDeTextoLivre,extrairTextoDePdfBytes,listarImagensPdf,imagemPdfParaRgba,extrairQrsDePdfBytes,listarStreamsConteudoPdf,rasterizarVetorPdf,extrairQrsVetoriaisPdfBytes,parseDanfeSefaz,aplicarDanfeNaCompra,aplicarOcrNaCompra,extrairValor,fonteDadosValida,rotuloFonteDados,reconciliarFonteDados,completarTotalPendente,aplicarEdicaoCompra,recuperarProcessamentosInterrompidos,gerarCsvCompras,registrarHistorico,resolverConfigBuild,urlEscritaPermitida,BUILD_CONFIG,DEBUG_ISOLADO,bloquearEscritaProducao,endpointOficial,validarLicenca,chamarLicencas,enviarAvaliacaoServidor,enviarIndicacao,
  interpretarGasto,textoConfirmacaoGastoVoz,contarFotosBackup,montarBackupExportavel,
  validarBackup,removerSegredosBackup,resumoSaldo,qrFiscalNuncaGerencial,novoId,sharePodeExcluir,shareTransicaoValida,SHARE_ESTADOS};
if(typeof window!=='undefined') window.BipNotaPuro=BipNotaPuro;
if(typeof module!=='undefined'&&module.exports) module.exports=BipNotaPuro;
