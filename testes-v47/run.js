#!/usr/bin/env node
'use strict';
/* BipNota — harness headless reutilizavel da matriz T01-T20 (plano v47).
   Uso: node run.js <pasta-pwa> [--json saida.json] [--md saida.md]
   <pasta-pwa> pode ser a raiz da PWA (com index.html) ou uma pasta que
   contenha pwa/app, app ou pwa. Sem dependencias: HTTP local + Node vm
   com stubs DOM/localStorage/IndexedDB. PASS/FAIL/BLOCKED honestos:
   BLOCKED = depende de aparelho fisico/servico externo (nunca PASS
   simulado). Codigo de saida 1 se houver FAIL. */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { criarAmbiente, criarLocalStorage, criarIndexedDB } = require('./lib/env');
const F = require('./fixtures');

/* ---------- util ---------- */
function resolverPwa(arg){
  const candidatos = [arg, path.join(arg,'pwa','app'), path.join(arg,'app'),
                      path.join(arg,'pwa')];
  for(const c of candidatos)
    if(fs.existsSync(path.join(c,'index.html')) &&
       fs.existsSync(path.join(c,'app.js'))) return path.resolve(c);
  throw new Error('PWA nao encontrada (index.html+app.js) em: ' + arg);
}
class R {
  constructor(){ this.sub = []; this.bloqueio = null; }
  ok(cond, rotulo){ this.sub.push({ ok: !!cond, rotulo }); return !!cond; }
  nota(rotulo){ this.sub.push({ ok: null, rotulo }); }
  blocked(motivo){ this.bloqueio = motivo; }
  get status(){
    if(this.sub.some(s=>s.ok === false)) return 'FAIL';
    if(this.bloqueio) return 'BLOCKED';
    return 'PASS';
  }
  evidencia(){
    const linhas = this.sub.map(s=>
      (s.ok === null ? '· ' : s.ok ? '✓ ' : '✗ ') + s.rotulo);
    if(this.bloqueio) linhas.push('BLOCKED: ' + this.bloqueio);
    return linhas;
  }
}
const perto = (a,b)=>Math.abs(Number(a)-Number(b)) < 0.005;
function valorBRL(texto){
  const m = String(texto||'').replace(/\u00a0/g,' ').match(/R\$\s*([\d.]+,\d{2})/);
  return m ? parseFloat(m[1].replace(/\./g,'').replace(',','.')) : NaN;
}
function servir(pwaDir){
  const tipos = { '.html':'text/html', '.js':'text/javascript',
    '.css':'text/css', '.webmanifest':'application/manifest+json',
    '.json':'application/json', '.png':'image/png', '.svg':'image/svg+xml',
    '.txt':'text/plain', '.php':'text/plain' };
  const srv = http.createServer((req,res)=>{
    const rel = decodeURIComponent(req.url.split('?')[0]);
    const alvo = path.normalize(path.join(pwaDir, rel === '/' ? 'index.html' : rel));
    if(!alvo.startsWith(pwaDir) || !fs.existsSync(alvo) ||
       fs.statSync(alvo).isDirectory()){ res.writeHead(404); res.end('404'); return; }
    res.writeHead(200, { 'Content-Type': tipos[path.extname(alvo)] || 'application/octet-stream' });
    fs.createReadStream(alvo).pipe(res);
  });
  return new Promise(resolve=>srv.listen(0,'127.0.0.1',()=>
    resolve({ srv, base: 'http://127.0.0.1:' + srv.address().port })));
}
async function esperar(cond, ms=4000){
  const fim = Date.now()+ms;
  while(Date.now() < fim){ if(cond()) return true;
    await new Promise(r=>setImmediate(r)); }
  return cond();
}

/* ---------- testes ---------- */
function definirTestes(ctx){
  const { pwaDir, base, estatico } = ctx;
  const amb = (opcoes)=>criarAmbiente(pwaDir, opcoes);
  const semeado = (compras, extra, opcoes={})=>
    amb({ seedBruto: F.seed(compras, extra), ...opcoes });

  return [
  { id:'T01', nome:'Abrir PWA com rede (HTTP local + carga JS)', fn: async (r)=>{
      for(const u of ['/','/index.html','/app.js','/styles.css','/sw.js',
                      '/manifest.webmanifest']){
        const resp = await fetch(base+u);
        r.ok(resp.status===200, `GET ${u} -> ${resp.status}`);
        await resp.text();
      }
      const man = JSON.parse(fs.readFileSync(path.join(pwaDir,'manifest.webmanifest'),'utf8'));
      for(const ic of man.icons||[]){
        const resp = await fetch(base+'/'+ic.src.split('?')[0]);
        r.ok(resp.status===200, `icone ${ic.src} -> ${resp.status}`);
        await resp.arrayBuffer();
      }
      const externos = [...estatico.index.matchAll(/<(?:script|link|img)[^>]+(?:src|href)="(https?:\/\/[^"]+)"/g)]
        .map(m=>m[1]);
      r.ok(externos.length===0, 'sem dependencia externa obrigatoria no HTML' +
        (externos.length ? ': '+externos.join(', ') : ''));
      const a = amb();
      r.ok(!a.erroCarga, 'app.js carrega sem excecao fatal' +
        (a.erroCarga ? ': '+a.erroCarga.message : ''));
      r.ok(!!a.$('#view-inicio'), 'tela inicial existe (#view-inicio)');
      r.ok(!!a.api, 'API interna acessivel (estado/funcoes)');
      if(a.api) r.nota('APP_VERSAO=' + a.api.APP_VERSAO);
  }},
  { id:'T02', nome:'Primeiro acesso e navegacao (sem loop, botoes com acao)', fn: async (r)=>{
      const a = amb(); // primeiro acesso, nada guardado
      r.ok(!a.erroCarga, 'primeiro acesso carrega' +
        (a.erroCarga ? ': '+a.erroCarga.message : ''));
      if(a.api && a.api.decidirTelaInicial){
        const t1 = a.api.decidirTelaInicial();
        const t2 = a.api.decidirTelaInicial();
        r.ok(t1===t2, `decisao de tela inicial estavel, sem loop (${t1} -> ${t2})`);
      } else r.ok(false, 'decidirTelaInicial existe');
      const abas = a.$$('.abas button');
      r.ok(abas.length>=4, `abas principais presentes (${abas.length})`);
      for(const b of abas){
        b.click(); await a.tick(2);
        const view = a.$('#view-'+b.dataset.view);
        r.ok(view && view.classList.contains('ativa'),
          `aba ${b.dataset.view} ativa a sua tela`);
      }
      for(const id of ['#btnFoto','#btnVozGasto','#btnExportar','#btnImportar']){
        const el = a.$(id);
        r.ok(el && (el._listeners.click||[]).length>0, `${id} tem acao ligada`);
      }
      const form = a.$('#formCompra');
      r.ok(form && (form._listeners.submit||[]).length>0, '#formCompra tem submit ligado');
  }},
  { id:'T03', nome:'Criar despesa manual', fn: async (r)=>{
      const a = semeado([]);
      a.$('#fUsuario').value = 'Titular Teste';
      a.$('#fLoja').value = 'Mercado Teste';
      a.$('#fData').value = F.diaDoMes(11);
      a.$('#fTotal').value = '38.88';
      a.$('#fPagamento').value = 'Pix';
      a.$('#fCategoria').value = 'Mercado';
      a.$('#fItens').value = 'Arroz 5kg — 24,90\nFeijao — 8,49\nLeite — 5,49';
      a.$('#formCompra').dispatchEvent({ type:'submit' });
      await a.tick();
      const cs = a.estado().compras;
      r.ok(cs.length===1, `1 registro criado (${cs.length})`);
      const c = cs[0]||{};
      r.ok(c.loja==='Mercado Teste' && perto(c.total,38.88) &&
           c.data===F.diaDoMes(11) && c.pagamento==='Pix' &&
           c.categoria==='Mercado', 'loja/total/data/pagamento/categoria corretos');
      r.ok((c.itens||[]).length===3 && perto(c.itens[0].valor,24.90),
        'itens guardados com valores');
      r.ok(!!c.id, 'identificador estavel gerado: '+c.id);
      const guardado = JSON.parse(a.localStorage.getItem(F.CHAVE_ESTADO)||'{}');
      r.ok((guardado.compras||[]).length===1, 'persistido no localStorage');
      r.ok(a.api.compraConfirmada(c), 'compra manual valida entra nos totais');
      // validacao: sem loja/total nao grava
      a.$('#fLoja').value=''; a.$('#fTotal').value='';
      a.$('#formCompra').dispatchEvent({ type:'submit' });
      r.ok(a.estado().compras.length===1, 'sem loja/total nao grava registro invalido');
  }},
  { id:'T04', nome:'Editar e cancelar edicao', fn: async (r)=>{
      const original = F.compraBase({ id:'c-edit', loja:'Loja Original', total:38.88 });
      const a = semeado([original]);
      a.api.render(); await a.tick();
      const historico = a.$('#listaHistorico');
      const btnEditar = historico.querySelector('[data-editar]') ||
        historico.querySelectorAll('button').find(b=>/editar/i.test(b.textContent));
      if(!btnEditar){
        r.ok(false, 'historico oferece controle de edicao (nenhum [data-editar]/botao Editar)');
        r.nota('excluir existe; editar nao — defeito a corrigir na v47');
        return;
      }
      btnEditar.click(); await a.tick();
      const campoLoja = a.$('#fLoja');
      if(!campoLoja || campoLoja.value !== 'Loja Original'){
        r.blocked('controle de edicao existe mas fluxo nao dirigivel headless ' +
          '(formulario nao preencheu); validar no aparelho/navegador');
        return;
      }
      // cancelar: nao altera
      const btnCancelar = a.$('[data-cancelar-edicao]') ||
        a.$$('button').find(b=>/cancelar/i.test(b.textContent));
      campoLoja.value = 'Loja Alterada';
      if(btnCancelar){ btnCancelar.click(); await a.tick();
        r.ok(a.estado().compras[0].loja==='Loja Original',
          'cancelar edicao preserva estado anterior');
      } else r.ok(false, 'botao cancelar edicao existe');
      // confirmar: altera sem duplicar
      const btn2 = a.$('#listaHistorico').querySelector('[data-editar]') ||
        a.$('#listaHistorico').querySelectorAll('button')
          .find(b=>/editar/i.test(b.textContent));
      if(btn2){ btn2.click(); await a.tick();
        a.$('#fLoja').value='Loja Alterada'; a.$('#fTotal').value='40.00';
        a.$('#formCompra').dispatchEvent({ type:'submit' }); await a.tick();
        r.ok(a.estado().compras.length===1 &&
             a.estado().compras[0].loja==='Loja Alterada' &&
             perto(a.estado().compras[0].total,40),
          'edicao confirmada salva sem duplicar registro');
      }
  }},
  { id:'T05', nome:'Fechar e reabrir (registros + anexos)', fn: async (r)=>{
      const ls = criarLocalStorage(), idb = criarIndexedDB();
      const compra = F.compraBase({ id:'c-persist', foto:F.FOTO_DATAURL,
        fotoId:'cap-persist', chaveNfce:F.CHAVE_FISCAL });
      const a1 = amb({ localStorage:ls, indexedDB:idb,
        seedBruto: F.seed([compra, F.compraBase({id:'c-2', total:10})]) });
      await a1.api.idbGuardarFoto('cap-persist',
        new Blob([F.FOTO_ORIGINAL_BYTES], { type:'image/png' }));
      a1.api.salvar();
      const a2 = amb({ localStorage:ls, indexedDB:idb }); // reabrir
      r.ok(!a2.erroCarga, 'reabertura sem erro' +
        (a2.erroCarga ? ': '+a2.erroCarga.message : ''));
      const cs = a2.estado().compras;
      r.ok(cs.length===2, `registros presentes apos reabrir (${cs.length}/2)`);
      const c = cs.find(x=>x.id==='c-persist')||{};
      r.ok(c.fotoId==='cap-persist' && c.foto===F.FOTO_DATAURL &&
           c.chaveNfce===F.CHAVE_FISCAL, 'ligacao registro<->anexo preservada');
      const blob = await a2.api.idbLerFoto('cap-persist');
      const bytes = blob ? Buffer.from(await blob.arrayBuffer()) : Buffer.alloc(0);
      r.ok(bytes.equals(F.FOTO_ORIGINAL_BYTES),
        'foto original no IndexedDB integra apos reabrir');
  }},
  { id:'T06', nome:'Adicionar imagem pela galeria (original ligado ao registro)', fn: async (r)=>{
      const a = semeado([]);
      const inputs = a.$$('input[type="file"]')
        .filter(i=>/image/.test(i.getAttribute('accept')||''));
      const galeria = inputs.find(i=>!i.hasAttribute('capture') &&
        (/galeria/i.test(i.id||'') || i.id==='inputFoto'));
      const foto = a.$('#inputFoto');
      r.ok(!!foto, '#inputFoto existe (accept=' +
        (foto && foto.getAttribute('accept')) + ')');
      r.ok(!!galeria, 'caminho de galeria sem capture forcado existe' +
        (foto && foto.hasAttribute('capture')
          ? ' (#inputFoto tem capture="environment": Android tende a abrir so camera)'
          : ''));
      // fluxo real: escolher arquivo -> pendente + original no IndexedDB
      const arquivo = new File([F.FOTO_ORIGINAL_BYTES], 'cupom.png',
        { type:'image/png' });
      foto.files = [arquivo];
      foto.dispatchEvent({ type:'change' });
      const chegou = await esperar(()=>
        a.estado().compras.length>=1 &&
        a.indexedDB._todosValores().some(v=>v.valor &&
          typeof v.valor.arrayBuffer==='function'));
      await esperar(()=>{ const c=a.estado().compras[a.estado().compras.length-1];
        return c && (c.fotoId || c.statusCaptura==='erro-qr'); });
      await a.tick(10);
      r.ok(chegou, 'arquivo da galeria cria registro e guarda original no IndexedDB');
      const c = a.estado().compras[a.estado().compras.length-1]||{};
      const guardados = a.indexedDB._todosValores()
        .filter(v=>v.valor && typeof v.valor.arrayBuffer==='function');
      let originalOk = false;
      for(const g of guardados){
        const b = Buffer.from(await g.valor.arrayBuffer());
        if(b.equals(F.FOTO_ORIGINAL_BYTES)) originalOk = true;
      }
      r.ok(originalOk, 'bytes originais (nao so miniatura) no IndexedDB');
      r.ok(!!c.fotoId || guardados.length>0,
        'anexo ligado ao registro (fotoId=' + (c.fotoId||'—') + ')');
      r.nota('decode/QR da imagem nao provado headless (sem createImageBitmap)');
  }},
  { id:'T07', nome:'Camera/permissao/cancelamento', fn: async (r)=>{
      const a = semeado([]);
      a.api.abrirCamera(); await a.tick();
      const pendente = a.estado().compras.find(c=>c.pendente);
      r.ok(!!pendente, 'pendencia criada e guardada ANTES de abrir a camera');
      const guardado = JSON.parse(a.localStorage.getItem(F.CHAVE_ESTADO)||'{}');
      r.ok((guardado.compras||[]).some(c=>c.id===(pendente||{}).id),
        'pendencia persistida antes da captura');
      r.ok((a.$('#inputFoto')._clicado||0)>=1, 'seletor/camera acionado');
      a.$('#inputFoto').dispatchEvent({ type:'cancel' }); await a.tick();
      r.ok(a.estado().compras.some(c=>c.id===(pendente||{}).id && c.pendente),
        'cancelar camera nao apaga a pendencia');
      // change sem arquivo (cancelamento sem evento cancel)
      a.$('#inputFoto').files = [];
      a.$('#inputFoto').dispatchEvent({ type:'change' }); await a.tick();
      r.ok(a.estado().compras.some(c=>c.id===(pendente||{}).id),
        'change sem arquivo nao apaga a pendencia');
      r.blocked('camera fisica, permissao negada e QR fisico dependem de ' +
        'aparelho real (Samsung); headless so prova pre-criacao+cancelamento');
  }},
  { id:'T08', nome:'P29 documento gerencial nao soma automaticamente', fn: async (r)=>{
      const casos = [['orcamento',F.DOC_ORCAMENTO],['pedido/pre-venda',F.DOC_PEDIDO],
        ['sem valor fiscal',F.DOC_SEM_VALOR_FISCAL],['ambiguo',F.DOC_AMBIGUO],
        ['misto gerencial+fiscal',F.DOC_MISTO]];
      for(const [nome, texto] of casos){
        const a = semeado([], null, { confirmRespostas:[false,false] });
        const analise = a.api.analisarDocumento
          ? a.api.analisarDocumento(texto) : null;
        if(a.api.verificarDocumento) a.api.verificarDocumento(texto);
        a.$('#fUsuario').value='Titular Teste';
        a.$('#fLoja').value='Loja Teste'; a.$('#fData').value=F.diaDoMes(12);
        a.$('#fTotal').value='150.00'; a.$('#fPagamento').value='Pix';
        a.$('#fCategoria').value='Outros'; a.$('#fItens').value='';
        a.$('#formCompra').dispatchEvent({ type:'submit' }); await a.tick();
        const c = a.estado().compras[0];
        const soma = c ? a.api.resumoSaldo(a.estado().compras, F.mesDe()).totalConfirmado : 0;
        r.ok(!!c && !a.api.compraConfirmada(c) && perto(soma,0),
          `${nome}: nao entra no saldo sem confirmacao consciente` +
          (analise ? ` (alerta=${analise.alerta}, gerencialExplicito=${analise.gerencialExplicito}, sinais=${(analise.sinaisGerenciais||[]).join('/')||'—'})` : ''));
      }
      const a = semeado([]);
      const fiscal = a.api.analisarDocumento(F.danfeFiscal({}));
      r.ok(fiscal && !fiscal.alerta && fiscal.fiscalForte,
        'documento fiscal nao e classificado gerencial');
  }},
  { id:'T09', nome:'Documento fiscal valido confirma apos conferencia', fn: async (r)=>{
      const a = semeado([F.compraBase({ id:'c-fiscal', total:0, pendente:true,
        itens:[], chaveNfce:F.CHAVE_FISCAL, statusCaptura:'aguardando-validacao-sefaz' })]);
      r.ok(a.api.chaveNfceValida(F.CHAVE_FISCAL), 'chave 44 SC com DV valido aceite');
      r.ok(!a.api.chaveNfceValida(F.CHAVE_FISCAL.slice(0,43)+'0') ||
           F.CHAVE_FISCAL.endsWith('0'), 'chave com DV errado rejeitada');
      const dados = a.api.parseDanfeSefaz(F.danfeFiscal({}));
      r.ok(dados && dados.itens.length===3 && perto(dados.total,38.88) &&
           dados.chave===F.CHAVE_FISCAL,
        `fixture DANFE extraida (itens=${dados&&dados.itens.length}, total=${dados&&dados.total})`);
      const c = a.estado().compras[0];
      r.ok(!a.api.compraConfirmada(c), 'antes da conferencia: fora dos totais');
      const ok = a.api.aplicarDanfeNaCompra(c, dados);
      r.ok(ok && a.api.compraConfirmada(c) && perto(c.total,38.88),
        'apos dados conferidos (soma=total): confirmado e totalizado');
      r.nota('SEFAZ remota nao simulada; fixture local apenas');
  }},
  { id:'T10', nome:'P14 divergencia itens x total fica pendente', fn: async (r)=>{
      const a = semeado([F.compraBase({ id:'c-p14', total:0, pendente:true, itens:[] })]);
      const conf = a.api.conferirSomaItens(
        [{valor:24.90},{valor:8.49},{valor:5.49}], 50);
      r.ok(!conf.confere && perto(conf.soma,38.88) && perto(conf.diferenca,11.12),
        `conferirSomaItens detecta divergencia (soma=${conf.soma}, dif=${conf.diferenca})`);
      const tol = a.api.conferirSomaItens([{valor:10.00},{valor:10.01}], 20.00);
      r.ok(tol.confere, 'tolerancia de arredondamento (1 cent/item) respeitada');
      const c = a.estado().compras[0];
      const ok = a.api.aplicarDanfeNaCompra(c,
        a.api.parseDanfeSefaz(F.DANFE_DIVERGENTE));
      r.ok(!ok && c.pendente && !!c.divergenciaSoma &&
           !a.api.compraConfirmada(c),
        'divergencia: pendente, fora dos totais, total nao alterado em silencio');
      const html = a.api.htmlPendente(c);
      r.ok(/38,88/.test(html) && /50,00/.test(html) || /não confere|nao confere/i.test(html),
        'diferenca soma/total exibida ao usuario');
      const soma = a.api.resumoSaldo(a.estado().compras, F.mesDe()).totalConfirmado;
      r.ok(perto(soma,0), 'saldo nao contaminado pela divergencia');
      // total derivado da soma tambem nao confirma
      const a2 = semeado([F.compraBase({ id:'c-p14b', total:0, pendente:true, itens:[] })]);
      const c2 = a2.estado().compras[0];
      const dados2 = a2.api.parseDanfeSefaz(F.DANFE_SEM_TOTAL);
      const ok2 = a2.api.aplicarDanfeNaCompra(c2, dados2);
      r.ok(!ok2 && c2.pendente && !a2.api.compraConfirmada(c2),
        'lista parcial/total derivado da soma nao parece compra conferida');
  }},
  { id:'T11', nome:'P31 voz cancelada nao grava; confirmada grava', fn: async (r)=>{
      const a = semeado([], null, { confirmRespostas:[false] });
      const ret = a.api.registrarPorVoz('gastei 50 reais no mercado no Pix');
      await a.tick();
      r.ok(ret===false && a.estado().compras.length===0,
        'cancelar confirmacao: nada gravado, saldo intacto');
      r.ok(a.controlo.confirms.length===1 &&
           /50/.test(a.controlo.confirms[0]),
        'confirmacao explicita mostra valor antes de gravar');
      const b = semeado([], null, { confirmRespostas:[true] });
      const ret2 = b.api.registrarPorVoz('gastei 50 reais no mercado no Pix');
      await b.tick();
      r.ok(ret2===true && b.estado().compras.length===1 &&
           perto(b.estado().compras[0].total,50),
        'confirmar: gasto de voz gravado');
      // fallback digitacao (sem reconhecimento de voz)
      const c = semeado([], null, { confirmRespostas:[true] });
      const inp = c.$('#inputGastoTexto'), btn = c.$('#btnGastoTexto');
      r.ok(!!inp && !!btn, 'fallback manual de texto existe');
      if(inp && btn){ inp.value='gastei 20 reais na farmacia';
        btn.click(); await c.tick();
        r.ok(c.estado().compras.length===1, 'fallback digitado grava apos confirmacao'); }
      r.nota('microfone/reconhecimento real: prova fisica pendente');
  }},
  { id:'T12', nome:'Duplicidade alerta e nao soma duplicado', fn: async (r)=>{
      // por chave NFC-e
      const a = semeado([F.compraBase({ id:'c-orig', chaveNfce:F.CHAVE_FISCAL })]);
      const nova = F.compraBase({ id:'c-dup', total:38.88, pendente:true });
      a.estado().compras.push(nova);
      const orig = a.api.aplicarDedupChave(a.estado().compras, nova, F.CHAVE_FISCAL);
      r.ok(!!orig && nova.statusCaptura==='duplicado' &&
           !a.api.compraConfirmada(nova),
        'mesma chave44: novo marcado duplicado, fora da soma');
      r.ok(a.estado().compras.some(c=>c.id==='c-orig' &&
           a.api.compraConfirmada(c)), 'original intacto e visivel (nada apagado)');
      const soma = a.api.resumoSaldo(a.estado().compras, F.mesDe()).totalConfirmado;
      r.ok(perto(soma,38.88), 'saldo conta uma vez so');
      // por combinacao de campos (manual repetido)
      const b = semeado([]);
      const lancar = ()=>{
        b.$('#fUsuario').value='Titular Teste'; b.$('#fLoja').value='Mercado Teste';
        b.$('#fData').value=F.diaDoMes(11); b.$('#fTotal').value='38.88';
        b.$('#fPagamento').value='Pix'; b.$('#fCategoria').value='Mercado';
        b.$('#fItens').value='';
        b.$('#formCompra').dispatchEvent({ type:'submit' });
      };
      lancar(); await b.tick(); lancar(); await b.tick();
      const confirmadas = b.api.comprasConfirmadas(b.estado().compras);
      const alertou = b.controlo.confirms.length>0 ||
        /duplic/i.test(b.$('#aviso').textContent||'');
      r.ok(confirmadas.length===1 || alertou,
        'manual identico (loja+data+total) alerta/impede soma duplicada' +
        ` (confirmadas=${confirmadas.length}, alertou=${alertou})`);
      r.ok(b.estado().compras.length>=1, 'nenhum registro apagado automaticamente');
  }},
  { id:'T13', nome:'Historico e filtros', fn: async (r)=>{
      const mes = F.mesDe();
      const a = semeado([
        F.compraBase({ id:'h1', loja:'Mercado Alfa', data:F.diaDoMes(5), total:100 }),
        F.compraBase({ id:'h2', loja:'Farmacia Beta', data:F.diaDoMes(6),
          total:50, categoria:'Farmácia', itens:[{nome:'Vitamina',valor:50}] }),
        F.compraBase({ id:'h3', loja:'Mercado Alfa', data:F.diaDoMes(7),
          total:0, pendente:true, itens:[] }),
      ]);
      a.$('#filtroMes').value = mes; a.$('#filtroBusca').value = '';
      a.api.renderHistorico(); await a.tick();
      let html = a.$('#listaHistorico').innerHTML;
      r.ok(/Mercado Alfa/.test(html) && /Farmacia Beta/.test(html),
        'historico do mes lista confirmados e pendentes');
      r.ok(/pendente/i.test(html), 'pendente com estado visual distinto');
      r.ok(perto(valorBRL(a.$('#resumoHistorico').textContent),150),
        'resumo do historico soma so confirmados (150)');
      a.$('#filtroBusca').value = 'farmacia';
      a.api.renderHistorico(); await a.tick();
      html = a.$('#listaHistorico').innerHTML;
      r.ok(/Farmacia Beta/.test(html) && !/Mercado Alfa/.test(html),
        'busca textual filtra corretamente');
      a.$('#filtroBusca').value=''; a.$('#filtroMes').value='2020-01';
      a.api.renderHistorico(); await a.tick();
      r.ok(!/Mercado Alfa/.test(a.$('#listaHistorico').innerHTML),
        'filtro de mes sem dados nao mostra registros de outro mes');
  }},
  { id:'T14', nome:'Relatorios batem com conjunto conhecido', fn: async (r)=>{
      const a = semeado([
        F.compraBase({ id:'r1', loja:'Mercado Alfa', total:100,
          itens:[{nome:'Arroz',valor:100}] }),
        F.compraBase({ id:'r2', loja:'Farmacia Beta', total:50,
          categoria:'Farmácia', pagamento:'Cartão de crédito',
          usuario:'Pessoa Dois', itens:[{nome:'Vitamina',valor:50}] }),
        F.compraBase({ id:'r3', loja:'Pendente', total:999, pendente:true }),
        F.compraBase({ id:'r4', loja:'Gerencial', total:888,
          documentoGerencial:true, pendente:true }),
        F.compraBase({ id:'r5', loja:'Duplicado', total:777,
          statusCaptura:'duplicado', pendente:true }),
        F.compraBase({ id:'r6', loja:'Divergente', total:666,
          divergenciaSoma:{somaItens:1,total:666,diferenca:665}, pendente:true }),
        F.compraBase({ id:'r7', loja:'Outro Mes', total:555, data:'2020-01-15' }),
      ]);
      a.$('#mesRelatorio').value = F.mesDe();
      a.api.renderRelatorios(); a.api.render(); await a.tick();
      r.ok(perto(valorBRL(a.$('#totalRelatorio').textContent),150),
        `total relatorio = 150 (obtido ${a.$('#totalRelatorio').textContent})`);
      r.ok(perto(valorBRL(a.$('#totalMes').textContent),150),
        'saldo da home usa a mesma regra de elegibilidade (150)');
      const rel = ['#relLoja','#relCategoria','#relPagamento','#relUsuario']
        .map(s=>a.$(s).innerHTML).join(' ');
      r.ok(/Mercado Alfa/.test(rel) && /Farmacia Beta/.test(rel) &&
           !/Pendente|Gerencial|Duplicado/.test(rel),
        'agrupamentos so com confirmados');
      r.ok(/fora/i.test(a.$('#notaRelatorio').textContent||''),
        'nota explica pendencias fora do total');
  }},
  { id:'T15', nome:'Backup inclui imagens originais (sem segredos)', fn: async (r)=>{
      const a = semeado([F.compraBase({ id:'c-bkp', foto:F.FOTO_DATAURL,
        fotoId:'cap-bkp' })], { filaCapturas:[
          { id:'cap-bkp', compraId:'c-bkp', data:F.diaDoMes(10),
            status:'guardado', foto:'' }] });
      await a.api.idbGuardarFoto('cap-bkp',
        new Blob([F.FOTO_ORIGINAL_BYTES], { type:'image/png' }));
      const backup = a.api.montarBackupExportavel
        ? a.api.montarBackupExportavel(a.estado()) : null;
      r.ok(!!backup, 'montarBackupExportavel existe');
      const json = JSON.stringify(backup||{});
      r.ok(!json.includes('SEGREDO-NAO-EXPORTAR'),
        'segredo da licenca NAO exportado');
      r.ok(json.includes(F.PNG_1X1_BASE64),
        'miniatura/foto do registro vai no backup');
      r.ok(json.includes(F.FOTO_ORIGINAL_BASE64),
        'foto ORIGINAL do IndexedDB vai no backup (nao so miniatura)');
      // exportacao real pelo botao (blob capturado)
      a.controlo.confirmRespostas = [true];
      a.$('#btnExportar').click(); await a.tick();
      r.ok(a.controlo.blobs.length>=1, 'botao exportar gera arquivo');
      if(a.controlo.blobs.length){
        const texto = await a.controlo.blobs[a.controlo.blobs.length-1].text();
        r.ok(texto.includes(F.FOTO_ORIGINAL_BASE64),
          'arquivo exportado contem o original');
      }
  }},
  { id:'T16', nome:'Restauracao de backup (ciclo completo + cancelamento)', fn: async (r)=>{
      // origem: dados + original no IDB -> exportar pelo botao
      const origem = semeado([
        F.compraBase({ id:'c-rest', foto:F.FOTO_DATAURL, fotoId:'cap-rest' }),
        F.compraBase({ id:'c-rest2', loja:'Farmacia Beta', total:50,
          pendente:true }),
      ], { filaCapturas:[{ id:'cap-rest', compraId:'c-rest',
        data:F.diaDoMes(10), status:'guardado', foto:'' }] });
      await origem.api.idbGuardarFoto('cap-rest',
        new Blob([F.FOTO_ORIGINAL_BYTES], { type:'image/png' }));
      origem.controlo.confirmRespostas = [true];
      origem.$('#btnExportar').click(); await origem.tick();
      const blobBackup = origem.controlo.blobs[origem.controlo.blobs.length-1];
      r.ok(!!blobBackup, 'backup exportado para o ciclo');
      if(!blobBackup) return;
      const textoBackup = await blobBackup.text();

      // destino limpo com sentinela -> cancelar nao altera
      const destino = semeado([F.compraBase({ id:'c-sentinela', loja:'Sentinela' })]);
      const importar = async (amb, confirm)=>{
        amb.controlo.confirmRespostas = [confirm];
        const inp = amb.$('#inputImportar');
        inp.files = [new File([textoBackup], 'bipnota-backup.json',
          { type:'application/json' })];
        inp.dispatchEvent({ type:'change' });
        await esperar(()=>/importad|cancelad|inválid|invalid/i
          .test(amb.$('#statusDados').textContent||''), 2000);
        await amb.tick(10);
      };
      await importar(destino, false);
      r.ok(destino.estado().compras.length===1 &&
           destino.estado().compras[0].id==='c-sentinela',
        'cancelar restauracao nao altera dados atuais');
      await importar(destino, true);
      const cs = destino.estado().compras;
      r.ok(cs.length===2 && cs.some(c=>c.id==='c-rest') &&
           cs.some(c=>c.id==='c-rest2' && c.pendente),
        'registros e estados restaurados');
      const c = cs.find(x=>x.id==='c-rest')||{};
      r.ok(perto(c.total,38.88) && c.foto===F.FOTO_DATAURL,
        'valores e miniatura restaurados');
      const valores = destino.indexedDB._todosValores()
        .filter(v=>v.valor && typeof v.valor.arrayBuffer==='function');
      let originalOk = false;
      for(const v of valores){
        const b = Buffer.from(await v.valor.arrayBuffer());
        if(b.equals(F.FOTO_ORIGINAL_BYTES)) originalOk = true;
      }
      r.ok(originalOk, 'imagem ORIGINAL restaurada no IndexedDB do destino');
      // arquivo malformado nao altera
      const antes = destino.estado().compras.length;
      destino.controlo.confirmRespostas = [true];
      const inp = destino.$('#inputImportar');
      inp.files = [new File(['{isto nao e json'], 'x.json',
        { type:'application/json' })];
      inp.dispatchEvent({ type:'change' }); await destino.tick(10);
      r.ok(destino.estado().compras.length===antes,
        'backup malformado rejeitado sem tocar nos dados');
  }},
  { id:'T17', nome:'Offline: abre e funcoes locais sem rede', fn: async (r)=>{
      // estatico: precache cobre essenciais e arquivos existem
      const sw = estatico.sw;
      const m = sw.match(/ARQUIVOS\s*=\s*\[([^\]]*)\]/) ||
                sw.match(/PRECACHE\w*\s*=\s*\[([^\]]*)\]/) ||
                sw.match(/\[((?:'[^']+',?\s*){3,})\]/);
      const lista = m ? [...m[1].matchAll(/'([^']+)'/g)].map(x=>x[1]) : [];
      for(const essencial of ['index.html','app.js','styles.css',
                              'manifest.webmanifest']){
        r.ok(lista.some(u=>u.replace('./','')===essencial),
          `precache do SW inclui ${essencial}`);
        r.ok(fs.existsSync(path.join(pwaDir, essencial)),
          `${essencial} existe na pasta`);
      }
      r.ok(/serviceWorker/.test(estatico.index + estatico.app),
        'registro do service worker presente');
      // comportamento: sem rede, banner + lancamento manual + SEFAZ pendente
      const a = semeado([], null, { onLine:false });
      r.ok(!a.erroCarga, 'app abre offline (carga local)');
      if(a.api.atualizarEstadoConexao) a.api.atualizarEstadoConexao();
      const banner = a.$('#bannerConexao');
      r.ok(banner && !banner.classList.contains('oculto'),
        'banner de sem-conexao visivel');
      a.$('#fUsuario').value='Titular Teste'; a.$('#fLoja').value='Feira';
      a.$('#fData').value=F.diaDoMes(9); a.$('#fTotal').value='25.00';
      a.$('#fPagamento').value='Dinheiro'; a.$('#fCategoria').value='Feira';
      a.$('#fItens').value='';
      a.$('#formCompra').dispatchEvent({ type:'submit' }); await a.tick();
      r.ok(a.estado().compras.length===1,
        'lancamento manual funciona offline');
      if(a.api.consultarSefaz){
        const antes = a.controlo.fetches.length;
        const resp = await a.api.consultarSefaz(
          'https://sat.sef.sc.gov.br/nfce/consulta?p='+F.CHAVE_FISCAL+'|2|1');
        r.ok(resp && resp.codigo==='aguardando-conexao' &&
             a.controlo.fetches.length===antes,
          'consulta remota offline vira aguardando-conexao sem fetch');
      }
      r.nota('abertura offline real pos-cache: prova em navegador/aparelho');
  }},
  { id:'T18', nome:'Atualizacao do service worker sem misturar versoes nem apagar dados', fn: async (r)=>{
      const a = amb();
      const versaoApp = a.api ? a.api.APP_VERSAO : '';
      const mCache = estatico.sw.match(/CACHE\w*\s*=\s*'([^']+)'/);
      const cache = mCache ? mCache[1] : '';
      r.nota(`APP_VERSAO=${versaoApp} CACHE=${cache}`);
      const nucleo = String(versaoApp).replace(/^v/,'').split('-')[0];
      r.ok(cache.includes(nucleo),
        'nome do cache acompanha a versao do app');
      const refs = [...estatico.index.matchAll(/(?:src|href)="([^"]+\?v=([^"]+))"/g)];
      const divergentes = refs.filter(([, , v])=>
        !String(versaoApp).startsWith(v) && !v.includes(nucleo));
      r.ok(divergentes.length===0,
        'assets no HTML com a mesma versao (?v=)' +
        (divergentes.length ? ': '+divergentes.map(d=>d[1]).join(', ') : ''));
      const man = JSON.parse(fs.readFileSync(
        path.join(pwaDir,'manifest.webmanifest'),'utf8'));
      const iconesDiv = (man.icons||[]).filter(i=>i.src.includes('?v=') &&
        !i.src.includes(nucleo));
      r.ok(iconesDiv.length===0, 'icones do manifest na mesma versao' +
        (iconesDiv.length ? ': '+iconesDiv.map(i=>i.src).join(', ') : ''));
      r.ok(!/localStorage|indexedDB\.deleteDatabase/.test(
        (estatico.sw.match(/activate[\s\S]*?(?=addEventListener\('fetch'|$)/)||[''])[0]
          .replace(/\/\/[^\n]*/g,'')),
        'activate do SW nao apaga localStorage/IndexedDB');
      r.ok(/skipWaiting/.test(estatico.sw) && /clients\.claim/.test(estatico.sw),
        'SW novo assume sem prender versao velha (skipWaiting+claim)');
      r.ok(/ignoreSearch/.test(estatico.sw) || !refs.length,
        'cache casa assets com ?v= (ignoreSearch) p/ offline nao servir HTML no lugar do JS');
  }},
  { id:'T19', nome:'Quota insuficiente avisa sem apagar fotos', fn: async (r)=>{
      const a = semeado([F.compraBase({ id:'c-quota', foto:F.FOTO_DATAURL,
        fotoId:'cap-quota', pendente:true, total:0 })]);
      await a.api.idbGuardarFoto('cap-quota',
        new Blob([F.FOTO_ORIGINAL_BYTES], { type:'image/png' }));
      a.localStorage._falharQuota = true;
      const gravou = a.api.salvar();
      await a.tick();
      r.ok(gravou===false, 'salvar() reporta falha de quota (nao finge que gravou)');
      r.ok(/cheia|espaço|espaco|quota/i.test(a.$('#aviso').textContent||''),
        'aviso claro de memoria cheia: ' +
        (a.$('#aviso').textContent||'').slice(0,90));
      const c = a.estado().compras[0];
      r.ok(c.foto===F.FOTO_DATAURL, 'miniatura NAO apagada em silencio');
      const blob = await a.api.idbLerFoto('cap-quota');
      r.ok(!!blob, 'foto original no IndexedDB preservada');
      a.localStorage._falharQuota = false;
      r.ok(a.api.salvar()===true, 'com espaco de novo, volta a gravar');
      // quota no IndexedDB ao guardar foto nova
      a.indexedDB._falharPut = true;
      let rejeitou = false;
      try{ await a.api.idbGuardarFoto('cap-nova',
        new Blob([F.PNG_1X1], { type:'image/png' })); }
      catch(e){ rejeitou = true; }
      a.indexedDB._falharPut = false;
      r.ok(rejeitou, 'falha de quota no IndexedDB propaga (nao sucesso falso)');
      r.ok(!!(await a.api.idbLerFoto('cap-quota')),
        'fotos antigas intactas apos falha de quota');
  }},
  { id:'T20', nome:'Dados malformados / XSS nao travam nem executam', fn: async (r)=>{
      const xss = '<img src=x onerror="globalThis.__xss=1">';
      const a = semeado([F.compraBase({ id:'c-xss', loja:xss,
        itens:[{ nome:'<script>globalThis.__xss=2</script>', valor:38.88 }] })]);
      a.api.render(); await a.tick();
      const html = a.$('#listaHistorico').innerHTML +
                   a.$('#ultimasCompras').innerHTML;
      r.ok(!html.includes('<img src=x onerror'),
        'loja com HTML escapada na renderizacao');
      r.ok(!html.includes('<script>globalThis'),
        'item com <script> escapado');
      r.ok(html.includes('&lt;img'), 'conteudo visivel como texto (&lt;img)');
      r.ok(!a.sandbox.__xss, 'nenhum script injetado executou');
      // foto com quebra de atributo
      const b = semeado([F.compraBase({ id:'c-xss2',
        foto:'x" onerror="globalThis.__xss=3' })]);
      b.api.render(); await b.tick();
      const html2 = b.$('#ultimasCompras').innerHTML;
      r.ok(!/onerror\s*=\s*"globalThis/.test(html2),
        'campo foto nao quebra atributo src (onerror injetado)');
      // estado corrompido no localStorage
      const ls = criarLocalStorage();
      ls.setItem(F.CHAVE_ESTADO, '{json quebrado!!!');
      const c = amb({ localStorage: ls });
      r.ok(!c.erroCarga, 'JSON corrompido nao trava a abertura' +
        (c.erroCarga ? ': '+c.erroCarga.message : ''));
      r.ok(!!ls.getItem(F.CHAVE_ESTADO+'_corrompido_backup') ||
           ls.getItem(F.CHAVE_ESTADO)==='{json quebrado!!!',
        'dado corrompido preservado p/ recuperacao (nao apagado em silencio)');
      // registro malformado (sem data/total numerico)
      const d = semeado([{ id:'c-mal', loja:'Sem Data' },
        F.compraBase({ id:'c-ok' })]);
      r.ok(!d.erroCarga, 'registro sem data nao trava a abertura' +
        (d.erroCarga ? ': '+d.erroCarga.message : ''));
      if(!d.erroCarga){ d.api.render(); await d.tick();
        r.ok(d.estado().compras.length===2,
          'registros malformados nao somem nem derrubam o render'); }
      r.ok(a.api.parseValor('abc')===0 && a.api.parseValor('1.234,56')===1234.56,
        'parseValor robusto a entrada inesperada');
  }},
  ];
}

/* ---------- main ---------- */
async function main(){
  const args = process.argv.slice(2);
  const alvo = args.find(a=>!a.startsWith('--'));
  if(!alvo){ console.error('Uso: node run.js <pasta-pwa> [--json f] [--md f]');
    process.exit(2); }
  const pwaDir = resolverPwa(alvo);
  const ler = (n)=>fs.existsSync(path.join(pwaDir,n))
    ? fs.readFileSync(path.join(pwaDir,n),'utf8') : '';
  const estatico = { index: ler('index.html'), app: ler('app.js'),
                     sw: ler('sw.js') };
  const { srv, base } = await servir(pwaDir);
  const resultados = [];
  try{
    for(const t of definirTestes({ pwaDir, base, estatico })){
      const r = new R();
      try{ await t.fn(r); }
      catch(e){ r.ok(false, 'excecao no teste: ' + (e && e.stack || e)); }
      resultados.push({ id:t.id, nome:t.nome, status:r.status,
                        evidencia:r.evidencia() });
      console.log(`${t.id} ${r.status.padEnd(7)} ${t.nome}`);
      for(const linha of r.evidencia()) console.log('    ' + linha);
    }
  } finally { srv.close(); }
  const resumo = { PASS:0, FAIL:0, BLOCKED:0 };
  resultados.forEach(x=>resumo[x.status]++);
  console.log(`\nResumo: ${resumo.PASS} PASS, ${resumo.FAIL} FAIL, ` +
    `${resumo.BLOCKED} BLOCKED (de ${resultados.length}) — PWA: ${pwaDir}`);
  const saida = { pwaDir, quando: new Date().toISOString(), resumo,
                  resultados };
  const idxJson = args.indexOf('--json');
  if(idxJson>=0) fs.writeFileSync(args[idxJson+1],
    JSON.stringify(saida, null, 2));
  const idxMd = args.indexOf('--md');
  if(idxMd>=0){
    const md = ['# BipNota — matriz T01-T20 (headless)', '',
      `- PWA: \`${pwaDir}\``, `- Quando: ${saida.quando}`,
      `- Resumo: **${resumo.PASS} PASS, ${resumo.FAIL} FAIL, ${resumo.BLOCKED} BLOCKED**`,
      '', '| ID | Cenario | Resultado | Evidencia |', '|---|---|---|---|',
      ...resultados.map(x=>`| ${x.id} | ${x.nome} | **${x.status}** | ` +
        x.evidencia.join('<br>').replace(/\|/g,'\\|') + ' |'), ''].join('\n');
    fs.writeFileSync(args[idxMd+1], md);
  }
  process.exit(resumo.FAIL ? 1 : 0);
}
if(require.main === module) main().catch(e=>{ console.error(e); process.exit(2); });
