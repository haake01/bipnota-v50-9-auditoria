'use strict';
/* Mini-DOM zero-dependencia, suficiente para executar o app.js da PWA
   em Node vm: parse de index.html e de innerHTML, seletores simples
   (#id, .classe, tag, [attr], [attr="v"], descendente), eventos,
   classList, dataset, formularios (value/reset/options). NAO e um
   navegador: sem layout, sem CSS aplicado, sem canvas real. */
const VOID = new Set(['input','img','br','hr','meta','link','source','area','base','col','embed','track','wbr']);

function camel(s){ return s.replace(/-([a-z])/g, (_,c)=>c.toUpperCase()); }
function parseAttrs(str){
  const attrs = {};
  const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m; while((m = re.exec(str))) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  return attrs;
}

class Element {
  constructor(tag, attrs = {}){
    this.tagName = String(tag).toUpperCase();
    this._attrs = { ...attrs };
    this.children = []; this.parentNode = null;
    this._text = ''; this._innerHTML = null;
    this._listeners = {}; this.style = {};
    this.files = []; this.checked = 'checked' in attrs;
    this._value = attrs.value !== undefined ? attrs.value : '';
    this.dataset = {};
    for(const [k,v] of Object.entries(attrs))
      if(k.startsWith('data-')) this.dataset[camel(k.slice(5))] = v;
    if(attrs.style) for(const p of attrs.style.split(';')){
      const [k,v] = p.split(':'); if(k && v) this.style[k.trim()] = v.trim();
    }
    const self = this;
    this.classList = {
      _set(){ return new Set((self._attrs.class||'').split(/\s+/).filter(Boolean)); },
      _save(s){ self._attrs.class = [...s].join(' '); },
      add(...cs){ const s=this._set(); cs.forEach(c=>s.add(c)); this._save(s); },
      remove(...cs){ const s=this._set(); cs.forEach(c=>s.delete(c)); this._save(s); },
      toggle(c, force){ const s=this._set();
        const on = force === undefined ? !s.has(c) : !!force;
        if(on) s.add(c); else s.delete(c); this._save(s); return on; },
      contains(c){ return this._set().has(c); },
    };
  }
  get id(){ return this._attrs.id || ''; }
  set id(v){ this._attrs.id = v; }
  get className(){ return this._attrs.class || ''; }
  set className(v){ this._attrs.class = v; }
  getAttribute(n){ return n in this._attrs ? this._attrs[n] : null; }
  setAttribute(n,v){ this._attrs[n.toLowerCase()] = String(v);
    if(n.startsWith('data-')) this.dataset[camel(n.slice(5))] = String(v); }
  removeAttribute(n){ delete this._attrs[n.toLowerCase()]; }
  hasAttribute(n){ return n.toLowerCase() in this._attrs; }
  get value(){
    if(this.tagName === 'SELECT'){
      const opts = this.children.filter(c=>c.tagName==='OPTION');
      if(this._value !== '' && opts.some(o=>optVal(o)===this._value)) return this._value;
      if(this._value !== '' && !opts.length) return this._value;
      return opts.length ? optVal(opts[0]) : (this._value || '');
    }
    return this._value;
  }
  set value(v){ this._value = v === null || v === undefined ? '' : String(v); }
  get textContent(){
    if(this.children.length) return this._text + this.children.map(c=>c.textContent).join('');
    return this._text;
  }
  set textContent(v){ this._text = String(v ?? ''); this.children = []; this._innerHTML = null; }
  get innerHTML(){ return this._innerHTML !== null ? this._innerHTML
    : this.children.map(serialize).join('') + this._text; }
  set innerHTML(html){
    this._innerHTML = String(html ?? '');
    this.children = []; this._text = '';
    for(const n of parseFragment(this._innerHTML)) this.appendChild(n);
  }
  appendChild(n){ n.parentNode = this; this.children.push(n); return n; }
  insertBefore(n, ref){ n.parentNode = this;
    const i = ref ? this.children.indexOf(ref) : -1;
    if(i < 0) this.children.push(n); else this.children.splice(i,0,n); return n; }
  removeChild(n){ this.children = this.children.filter(c=>c!==n); n.parentNode=null; return n; }
  remove(){ if(this.parentNode) this.parentNode.removeChild(this); }
  replaceChildren(...ns){ this.children=[]; ns.forEach(n=>this.appendChild(n)); }
  insertAdjacentHTML(pos, html){
    const ns = parseFragment(String(html));
    if(pos === 'beforeend') ns.forEach(n=>this.appendChild(n));
    else if(pos === 'afterbegin') ns.reverse().forEach(n=>this.insertBefore(n, this.children[0]));
    else if(this.parentNode){ const i=this.parentNode.children.indexOf(this);
      ns.forEach((n,j)=>{ n.parentNode=this.parentNode;
        this.parentNode.children.splice(pos==='beforebegin'?i+j:i+1+j,0,n); }); }
  }
  addEventListener(t, fn){ (this._listeners[t] ||= []).push(fn); }
  removeEventListener(t, fn){ this._listeners[t] = (this._listeners[t]||[]).filter(f=>f!==fn); }
  dispatchEvent(ev){
    ev.target = ev.target || this; ev.currentTarget = this;
    ev.preventDefault ||= ()=>{ ev.defaultPrevented = true; };
    ev.stopPropagation ||= ()=>{};
    const r = [];
    for(const fn of [...(this._listeners[ev.type]||[])]) r.push(fn.call(this, ev));
    const prop = this['on'+ev.type];
    if(typeof prop === 'function') r.push(prop.call(this, ev));
    return r;
  }
  click(){ this._clicado = (this._clicado||0)+1;
    return this.dispatchEvent({ type:'click' }); }
  focus(){ this._focado = true; } select(){} blur(){}
  scrollIntoView(){ this._scroll = true; }
  reset(){ // form.reset()
    for(const el of walk(this)){
      if(el.tagName==='SELECT') el._value = '';
      else if(['INPUT','TEXTAREA'].includes(el.tagName))
        el._value = el._attrs.value !== undefined ? el._attrs.value : '';
      if(el.tagName==='INPUT' && ['checkbox','radio'].includes(el._attrs.type))
        el.checked = 'checked' in el._attrs;
    }
  }
  matches(sel){ return matchSimple(this, sel.trim()); }
  closest(sel){ let n = this;
    while(n){ if(n instanceof Element && matchSimple(n, sel.trim())) return n; n = n.parentNode; }
    return null; }
  querySelector(sel){ return queryAll(this, sel)[0] || null; }
  querySelectorAll(sel){ return queryAll(this, sel); }
  get options(){ return this.children.filter(c=>c.tagName==='OPTION'); }
  get src(){ return this._attrs.src || ''; } set src(v){ this._attrs.src = String(v); }
  get href(){ return this._attrs.href || ''; } set href(v){ this._attrs.href = String(v); }
  get download(){ return this._attrs.download || ''; }
  set download(v){ this._attrs.download = String(v); }
  get disabled(){ return 'disabled' in this._attrs; }
  set disabled(v){ if(v) this._attrs.disabled=''; else delete this._attrs.disabled; }
  get hidden(){ return 'hidden' in this._attrs; }
  set hidden(v){ if(v) this._attrs.hidden=''; else delete this._attrs.hidden; }
  getContext(){ // canvas headless: contexto inerte, sem pixels reais
    if(!this._ctx) this._ctx = { canvas:this, filter:'', fillStyle:'',
      drawImage(){}, fillRect(){}, clearRect(){}, putImageData(){},
      getImageData:(x,y,w,h)=>({ data:new Uint8ClampedArray(
        Math.max(1,w)*Math.max(1,h)*4), width:w, height:h }),
      measureText:()=>({ width:0 }), save(){}, restore(){},
      translate(){}, scale(){}, rotate(){} };
    return this._ctx; }
  toBlob(cb){ if(cb) cb(new Blob([], { type:'image/png' })); }
  toDataURL(){ return 'data:image/png;base64,'; }
}
function optVal(o){ return o._attrs.value !== undefined ? o._attrs.value : o.textContent.trim(); }
function serialize(el){
  const attrs = Object.entries(el._attrs).map(([k,v])=>` ${k}="${v}"`).join('');
  if(VOID.has(el.tagName.toLowerCase())) return `<${el.tagName.toLowerCase()}${attrs}>`;
  return `<${el.tagName.toLowerCase()}${attrs}>${el._text}${el.children.map(serialize).join('')}</${el.tagName.toLowerCase()}>`;
}
function* walk(root){
  for(const c of root.children || []){ yield c; yield* walk(c); }
}
function matchSimple(el, sel){
  // tag#id.classe[attr][attr="v"] em qualquer combinacao simples
  const re = /(^[a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([^\]=]+)(?:\s*=\s*"?([^"\]]*)"?)?\]/g;
  let m, algum = false;
  while((m = re.exec(sel))){
    algum = true;
    if(m[1] && el.tagName !== m[1].toUpperCase()) return false;
    if(m[2] && el.id !== m[2]) return false;
    if(m[3] && !el.classList.contains(m[3])) return false;
    if(m[4]){
      const nome = m[4].trim().toLowerCase();
      if(!(nome in el._attrs)) return false;
      if(m[5] !== undefined && el._attrs[nome] !== m[5]) return false;
    }
  }
  return algum;
}
function queryAll(root, sel){
  const partes = String(sel).split(',').map(s=>s.trim()).filter(Boolean);
  const achados = [];
  for(const parte of partes){
    const passos = parte.split(/\s+/).filter(Boolean);
    let atuais = [root];
    for(const passo of passos){
      const prox = [];
      for(const base of atuais)
        for(const el of walk(base)) if(matchSimple(el, passo)) prox.push(el);
      atuais = prox;
    }
    for(const el of atuais) if(!achados.includes(el)) achados.push(el);
  }
  return achados;
}
function parseFragment(html){
  const raiz = new Element('#fragment');
  const pilha = [raiz];
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/g;
  let m;
  while((m = re.exec(html))){
    if(m[5] !== undefined){ // texto
      const t = m[5];
      if(t.trim()) pilha[pilha.length-1]._text += t;
      continue;
    }
    if(!m[2]) continue; // comentario/doctype
    const tag = m[2].toLowerCase();
    if(m[1] === '/'){ // fecha
      for(let i = pilha.length-1; i > 0; i--)
        if(pilha[i].tagName === tag.toUpperCase()){ pilha.length = i; break; }
      continue;
    }
    const el = new Element(tag, parseAttrs(m[3] || ''));
    pilha[pilha.length-1].appendChild(el);
    if(tag === 'script' || tag === 'style'){
      const fim = html.toLowerCase().indexOf('</'+tag, re.lastIndex);
      if(fim >= 0){ el._text = html.slice(re.lastIndex, fim);
        const fecha = html.indexOf('>', fim);
        re.lastIndex = fecha >= 0 ? fecha+1 : html.length; }
      continue;
    }
    if(tag === 'textarea'){
      const fim = html.toLowerCase().indexOf('</textarea', re.lastIndex);
      if(fim >= 0){ el._value = html.slice(re.lastIndex, fim);
        const fecha = html.indexOf('>', fim);
        re.lastIndex = fecha >= 0 ? fecha+1 : html.length; }
      continue;
    }
    if(!VOID.has(tag) && m[4] !== '/') pilha.push(el);
  }
  const filhos = raiz.children;
  filhos.forEach(f=>{ f.parentNode = null; });
  return filhos;
}

class Document {
  constructor(html){
    this._raiz = new Element('#document');
    for(const n of parseFragment(html)) this._raiz.appendChild(n);
    this.documentElement = this._raiz.children.find(c=>c.tagName==='HTML') || this._raiz;
    this.body = queryAll(this._raiz, 'body')[0] || this.documentElement;
    this.head = queryAll(this._raiz, 'head')[0] || this.documentElement;
    this.hidden = false; this.cookie = ''; this.referrer = '';
    this._listeners = {};
  }
  querySelector(sel){ return queryAll(this._raiz, sel)[0] || null; }
  querySelectorAll(sel){ return queryAll(this._raiz, sel); }
  getElementById(id){ for(const el of walk(this._raiz)) if(el.id === id) return el; return null; }
  createElement(tag){ return new Element(tag); }
  createTextNode(t){ const e = new Element('#text'); e._text = String(t); return e; }
  addEventListener(t, fn){ (this._listeners[t] ||= []).push(fn); }
  removeEventListener(t, fn){ this._listeners[t] = (this._listeners[t]||[]).filter(f=>f!==fn); }
  dispatchEvent(ev){ ev.target = ev.target || this;
    ev.preventDefault ||= ()=>{}; ev.stopPropagation ||= ()=>{};
    return (this._listeners[ev.type]||[]).map(fn=>fn.call(this, ev)); }
}
module.exports = { Element, Document, parseFragment, walk, queryAll };
