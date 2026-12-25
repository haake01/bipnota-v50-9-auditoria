'use strict';
/* Ambiente headless: executa o app.js real da PWA em Node vm com
   stubs de localStorage / IndexedDB / navigator / fetch / confirm.
   localStorage e IndexedDB podem ser PARTILHADOS entre ambientes
   para simular fechar/reabrir e backup->restauracao. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { Document } = require('./dom');

function criarLocalStorage(){
  const mapa = new Map();
  return {
    _mapa: mapa, _falharQuota: false,
    getItem(k){ return mapa.has(k) ? mapa.get(k) : null; },
    setItem(k, v){
      if(this._falharQuota){
        const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e;
      }
      mapa.set(String(k), String(v));
    },
    removeItem(k){ mapa.delete(k); },
    clear(){ mapa.clear(); },
    key(i){ return [...mapa.keys()][i] ?? null; },
    get length(){ return mapa.size; },
  };
}

/* IndexedDB minimo: open/upgrade, transaction, put/get/delete/
   getAll/getAllKeys/count/clear. Valores guardados por referencia
   (Blob incluido), como no navegador para fins de comparacao. */
function criarIndexedDB(){
  const bancos = new Map(); // nome -> Map(store -> Map(chave->valor))
  const api = {
    _bancos: bancos, _falharPut: false,
    open(nome, versao){
      const req = {};
      queueMicrotask(()=>{
        let novo = false;
        if(!bancos.has(nome)){ bancos.set(nome, new Map()); novo = true; }
        const stores = bancos.get(nome);
        const db = {
          name: nome,
          objectStoreNames: { contains: (s)=>stores.has(s) },
          createObjectStore(s){ if(!stores.has(s)) stores.set(s, new Map()); return {}; },
          transaction(storeNome){
            if(!stores.has(storeNome)) stores.set(storeNome, new Map());
            const dados = stores.get(storeNome);
            const tx = { oncomplete:null, onerror:null, error:null };
            const concluir = ()=>queueMicrotask(()=>{ if(tx.oncomplete) tx.oncomplete(); });
            tx.objectStore = ()=>({
              put(valor, chave){
                const r = {};
                queueMicrotask(()=>{
                  if(api._falharPut){
                    const e = new Error('quota'); e.name='QuotaExceededError';
                    r.error = e; tx.error = e;
                    if(r.onerror) r.onerror(); if(tx.onerror) tx.onerror();
                    return;
                  }
                  dados.set(chave, valor); r.result = chave;
                  if(r.onsuccess) r.onsuccess(); concluir();
                });
                return r;
              },
              add(valor, chave){ return this.put(valor, chave); },
              get(chave){ const r={};
                queueMicrotask(()=>{ r.result = dados.has(chave)?dados.get(chave):undefined;
                  if(r.onsuccess) r.onsuccess(); concluir(); }); return r; },
              delete(chave){ const r={};
                queueMicrotask(()=>{ dados.delete(chave);
                  if(r.onsuccess) r.onsuccess(); concluir(); }); return r; },
              getAll(){ const r={};
                queueMicrotask(()=>{ r.result=[...dados.values()];
                  if(r.onsuccess) r.onsuccess(); concluir(); }); return r; },
              getAllKeys(){ const r={};
                queueMicrotask(()=>{ r.result=[...dados.keys()];
                  if(r.onsuccess) r.onsuccess(); concluir(); }); return r; },
              count(){ const r={};
                queueMicrotask(()=>{ r.result=dados.size;
                  if(r.onsuccess) r.onsuccess(); concluir(); }); return r; },
              clear(){ const r={};
                queueMicrotask(()=>{ dados.clear();
                  if(r.onsuccess) r.onsuccess(); concluir(); }); return r; },
            });
            return tx;
          },
          close(){},
        };
        req.result = db;
        if(novo && req.onupgradeneeded) req.onupgradeneeded({ target: req });
        if(req.onsuccess) req.onsuccess({ target: req });
      });
      return req;
    },
    deleteDatabase(nome){ const r={};
      queueMicrotask(()=>{ bancos.delete(nome); if(r.onsuccess) r.onsuccess(); });
      return r; },
    /* leitura directa p/ assercoes do harness */
    _ler(banco, store, chave){
      const b = bancos.get(banco); if(!b) return undefined;
      const s = b.get(store); if(!s) return undefined;
      return s.get(chave);
    },
    _chaves(banco, store){
      const b = bancos.get(banco); if(!b) return [];
      const s = b.get(store); return s ? [...s.keys()] : [];
    },
    _todosValores(){
      const out = [];
      for(const [banco, stores] of bancos)
        for(const [store, dados] of stores)
          for(const [chave, valor] of dados) out.push({ banco, store, chave, valor });
      return out;
    },
  };
  return api;
}

const EXPORTAR = [
  'estado','APP_VERSAO','CHAVE','salvar','carregar','render','mostrarView',
  'decidirTelaInicial','aplicarFluxoGuiado','prepararForm','abrirCamera',
  'analisarDocumento','verificarDocumento','conferirSomaItens',
  'compraConfirmada','comprasConfirmadas','resumoSaldo','somar',
  'aplicarDedupChave','parseDanfeSefaz','aplicarDanfeNaCompra','aplicarOcrNaCompra',
  'registrarPorVoz','interpretarGasto','textoConfirmacaoGastoVoz',
  'montarBackupExportavel','contarFotosBackup','escapar','parseValor',
  'parseItens','idbGuardarFoto','idbLerFoto','idbApagarFoto',
  'atualizarEstadoConexao','estaOffline','consultarSefaz','parseQrNfce','chaveAtlasScValida','chaveNfceValida',
  'resolverConfigBuild','urlEscritaPermitida','BUILD_CONFIG','DEBUG_ISOLADO','bloquearEscritaProducao','endpointOficial','validarLicenca','chamarLicencas','enviarAvaliacaoServidor','enviarIndicacao','detectarDuplicidade','validarBackup','renderHistorico','renderRelatorios','renderPendentes','htmlCompra',
  'htmlPendente','completarTotalPendente','chaveNfceValida','hojeISO',
  'mesAtual','salvarComFoto','processarFilaCapturas','estadoInicial','fonteDadosValida','rotuloFonteDados','recuperarProcessamentosInterrompidos','gerarCsvCompras','registrarHistorico','filtrarHistorico',
];

/* Cria ambiente, carrega index.html (DOM) + scripts locais da PWA.
   opcoes: { localStorage, indexedDB, seed (objecto -> chave principal
   se conhecida via CHAVE_DEPOIS nao; usar seedBruto {chave:valor}),
   onLine, search, confirmRespostas:[bool], promptResposta } */
function criarAmbiente(pwaDir, opcoes = {}){
  const indexHtml = fs.readFileSync(path.join(pwaDir, 'index.html'), 'utf8');
  const document = new Document(indexHtml);
  const localStorage = opcoes.localStorage || criarLocalStorage();
  const indexedDB = opcoes.indexedDB || criarIndexedDB();
  if(opcoes.seedBruto) for(const [k,v] of Object.entries(opcoes.seedBruto))
    localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));

  const controlo = {
    confirmRespostas: [...(opcoes.confirmRespostas || [])],
    confirmPadrao: opcoes.confirmPadrao !== false,
    confirms: [], prompts: [], alerts: [], fetches: [], blobs: [],
    promptResposta: opcoes.promptResposta ?? null,
    erros: [],
  };
  const timers = [];
  let timerSeq = 0;
  const ouvintesJanela = {};

  const urlCaptura = URL;
  const sandbox = {
    console, document, localStorage, indexedDB, performance,
    sessionStorage: criarLocalStorage(),
    navigator: {
      onLine: opcoes.onLine !== false,
      userAgent: opcoes.userAgent ||
        'Mozilla/5.0 (Linux; Android 13; SM-G990E) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36',
      language: 'pt-BR', languages: ['pt-BR'],
      vibrate: ()=>true,
      clipboard: { writeText: async ()=>{} },
      connection: { saveData: false, effectiveType: '4g' },
      standalone: false,
      serviceWorker: { controller: null, addEventListener(){},
        removeEventListener(){},
        register: async ()=>({ addEventListener(){}, update: async ()=>{} }),
        getRegistration: async ()=>undefined, ready: Promise.resolve({}) },
    },
    location: {
      search: opcoes.search || '', pathname: '/app/index.html',
      href: 'http://127.0.0.1/app/index.html' + (opcoes.search || ''),
      protocol: 'http:', origin: 'http://127.0.0.1', hash: '',
      reload(){}, assign(){}, replace(){},
    },
    history: { pushState(){}, replaceState(){}, back(){} },
    fetch: (...args)=>{ controlo.fetches.push(args);
      if(opcoes.fetchHandler) return opcoes.fetchHandler(...args);
      return Promise.reject(new TypeError('fetch bloqueado no harness (sem rede)')); },
    confirm: (msg)=>{ controlo.confirms.push(String(msg));
      return controlo.confirmRespostas.length
        ? controlo.confirmRespostas.shift() : controlo.confirmPadrao; },
    prompt: (msg)=>{ controlo.prompts.push(String(msg)); return controlo.promptResposta; },
    alert: (msg)=>{ controlo.alerts.push(String(msg)); },
    setTimeout: (fn, ms, ...a)=>{ const id = ++timerSeq;
      timers.push({ id, fn, ms: ms||0, args:a, feito:false }); return id; },
    clearTimeout: (id)=>{ const t = timers.find(t=>t.id===id); if(t) t.feito = true; },
    setInterval: (fn, ms, ...a)=>{ const id = ++timerSeq;
      timers.push({ id, fn, ms: ms||0, args:a, feito:false, intervalo:true }); return id; },
    clearInterval: (id)=>{ const t = timers.find(t=>t.id===id); if(t) t.feito = true; },
    requestIdleCallback: ()=>0, cancelIdleCallback: ()=>{},
    requestAnimationFrame: (fn)=>{ queueMicrotask(()=>fn(Date.now())); return 1; },
    matchMedia: (q)=>({ matches:false, media:q,
      addEventListener(){}, removeEventListener(){}, addListener(){} }),
    getComputedStyle: ()=>({ getPropertyValue: ()=>'' }),
    scrollTo(){}, scrollBy(){}, print(){},
    innerWidth: 390, innerHeight: 844, devicePixelRatio: 2,
    addEventListener: (t, fn)=>{ (ouvintesJanela[t] ||= []).push(fn); },
    removeEventListener: (t, fn)=>{
      ouvintesJanela[t] = (ouvintesJanela[t]||[]).filter(f=>f!==fn); },
    dispatchEvent: (ev)=>{ (ouvintesJanela[ev.type]||[]).forEach(fn=>fn(ev)); return true; },
    Blob, File, FormData, TextEncoder, TextDecoder, URLSearchParams,
    AbortController, crypto, atob, btoa, structuredClone,
    SpeechSynthesisUtterance: class { constructor(t){ this.text = t; } },
    speechSynthesis: { getVoices: ()=>[], cancel(){}, speak(){} },
    Image: class { constructor(){ this.width=0; this.height=0; } },
    HTMLCanvasElement: class {}, HTMLImageElement: class {},
    HTMLElement: class {}, HTMLInputElement: class {},
    createImageBitmap: async ()=>{ throw new Error('createImageBitmap indisponivel headless'); },
    Event: class { constructor(t){ this.type=t; }
      preventDefault(){} stopPropagation(){} },
    CustomEvent: class { constructor(t, o){ this.type=t; this.detail=o&&o.detail; }
      preventDefault(){} stopPropagation(){} },
  };
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.globalThis = sandbox;
  // URL com createObjectURL capturado (export de backup)
  const URLStub = function(...a){ return new urlCaptura(...a); };
  URLStub.createObjectURL = (blob)=>{ controlo.blobs.push(blob);
    return 'blob:harness-' + controlo.blobs.length; };
  URLStub.revokeObjectURL = ()=>{};
  sandbox.URL = URLStub;

  const contexto = vm.createContext(sandbox);

  // scripts locais referenciados no index.html, por ordem
  const scripts = [...indexHtml.matchAll(/<script[^>]+src="([^"]+)"/g)]
    .map(m=>m[1].split('?')[0])
    .filter(s=>!/^https?:\/\//.test(s));
  let erroCarga = null;
  for(const s of scripts){
    const ficheiro = path.join(pwaDir, s);
    if(!fs.existsSync(ficheiro)){ erroCarga = new Error('script em falta: '+s); break; }
    let codigo = fs.readFileSync(ficheiro, 'utf8');
    if(/\blet estado\b|\bvar estado\b|const estado\b/.test(codigo)){
      codigo += '\n;globalThis.__api = {' + EXPORTAR.map(n=>
        n === 'estado'
          ? 'get estado(){ return estado; }, set estado(v){ estado = v; }'
          : `${n}: (typeof ${n} !== 'undefined' ? ${n} : undefined)`
      ).join(',') + '};';
    }
    try{ vm.runInContext(codigo, contexto, { filename: s }); }
    catch(e){ erroCarga = e; break; }
  }

  const tick = async (n=6)=>{ for(let i=0;i<n;i++)
    await new Promise(r=>setImmediate(r)); };
  const flushTimers = async (ateMs=1000)=>{
    for(const t of timers.filter(t=>!t.feito && t.ms<=ateMs)){
      t.feito = true; try{ t.fn(...t.args); }catch(e){ controlo.erros.push(e); }
    }
    await tick();
  };

  return {
    pwaDir, document, localStorage, indexedDB, controlo, sandbox,
    api: sandbox.__api || null, erroCarga, scripts, timers, tick, flushTimers,
    $: (s)=>document.querySelector(s),
    $$: (s)=>document.querySelectorAll(s),
    estado(){ return this.api ? this.api.estado : null; },
    dispararJanela(tipo){ (ouvintesJanela[tipo]||[]).forEach(fn=>fn({ type:tipo })); },
  };
}

module.exports = { criarAmbiente, criarLocalStorage, criarIndexedDB };
