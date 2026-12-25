const CACHE = 'bipnota-v50.9-SC'; // release de auditoria publicado; nao comercial
const ARQUIVOS = ['./', 'index.html', 'styles.css', 'app.js','build-config.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-192.png', 'icon-maskable-512.png', 'qrcode.min.js', 'jsQR.min.js', 'LICENSE-jsQR.txt'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(ARQUIVOS.map((u)=>fetch(u,{cache:'reload'}).then((r)=>{ if(r&&r.ok) return c.put(u,r); }).catch(()=>{})))).then(() => self.skipWaiting()));
});
const CACHES_DOCUMENTOS_USUARIO = ['bipnota-share-fallback'];
const CACHES_ESTATICOS_ANTIGOS = ['bipnota-v50.8-SC','bipnota-v50.7-SC','bipnota-v50.6-SC']; // HISTORICO: caches estaticos antigos apagaveis
function cachePodeApagarNoActivate(nome){
  if(CACHES_DOCUMENTOS_USUARIO.includes(nome)) return false; // NUNCA documentos pendentes/fallback
  return CACHES_ESTATICOS_ANTIGOS.includes(nome) && nome !== CACHE; // allowlist explicita, sem prefixo generico
}
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter(cachePodeApagarNoActivate).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// v37 Web Share Target: recebe Compartilhar -> BipNota vindo da
// pagina da DANFE na Secretaria da Fazenda (texto e/ou print),
// guarda em IndexedDB e volta para o app totalizar. Sem servidor.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.pathname.endsWith('/compartilhar')) {
    e.respondWith((async () => {
      // v50.8 [HISTORICO] ANTI-PERDA: id unico + estado RECEBIDO; nunca sobrescreve
      // outro envio ('ultimo' abolido) e nunca finge sucesso.
      const id = 'share-' + (self.crypto && crypto.randomUUID ? crypto.randomUUID()
        : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10));
      let dados;
      try {
        const fd = await e.request.formData();
        const file = fd.get('file') || null;
        dados = { id, estado: 'RECEBIDO', title: fd.get('title') || '',
          text: fd.get('text') || '', url: fd.get('url') || '', file,
          nome: file && file.name ? file.name : '', mime: file && file.type ? file.type : '',
          tamanho: file && file.size ? file.size : 0, origem: 'web-share-target',
          em: Date.now(), tentativas: 0, erro: '' };
      } catch (err) {
        return Response.redirect(new URL('./index.html?compartilhado=erro', self.location.href).href, 303);
      }
      try {
        const db = await new Promise((res, rej) => {
          const r = indexedDB.open('bipnota-share', 1);
          r.onupgradeneeded = () => r.result.createObjectStore('inbox');
          r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
        });
        await new Promise((res, rej) => {
          const tx = db.transaction('inbox', 'readwrite');
          tx.objectStore('inbox').put(dados, id);
          tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
        });
        return Response.redirect(new URL('./index.html?compartilhado=1', self.location.href).href, 303);
      } catch (errIdb) {
        // Plano B: Cache API guarda Blob+metadados p/ o app recuperar.
        try {
          const cache = await caches.open('bipnota-share-fallback');
          const corpo = dados.file || new Blob([''], { type: 'text/plain' });
          const meta = {id:dados.id,url:dados.url||'',title:dados.title||'',text:dados.text||'',
            nome:dados.nome||'',mime:dados.mime||'',tamanho:dados.tamanho||0,em:dados.em,
            origem:dados.origem||'web-share-target',estado:dados.estado,tentativas:dados.tentativas||0,erro:dados.erro||''};
          await cache.put(new Request(new URL('./share-fallback/' + id, self.location.href).href),
            new Response(corpo, { headers: {
              'x-bipnota-meta': encodeURIComponent(JSON.stringify(meta)),
              'x-bipnota-id': id, 'x-bipnota-url': encodeURIComponent(dados.url || ''),
              'x-bipnota-nome': encodeURIComponent(dados.nome || 'compartilhado'),
              'x-bipnota-mime': dados.mime || '', 'x-bipnota-title': encodeURIComponent(dados.title || ''),
              'x-bipnota-text': encodeURIComponent(dados.text || '') } }));
          return Response.redirect(new URL('./index.html?compartilhado=1&fallback=cache', self.location.href).href, 303);
        } catch (errCache) {
          // Erro recuperavel explicito: app mostra retentativa/importacao manual.
          return Response.redirect(new URL('./index.html?compartilhado=erro', self.location.href).href, 303);
        }
      }
    })());
  }
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return; // OCR/licença: rede direta
  // Abertura rápida: entrega do cache na hora e atualiza em segundo plano
  // (stale-while-revalidate). A versão nova entra na abertura seguinte;
  // troca de versão do SW continua forçando atualização imediata.
  // v38: rede primeiro para HTML/JS/CSS (atualização entra na hora,
  // sem prender o aparelho na versão velha); cache só de reserva.
  const critico = e.request.mode === 'navigate' || /\.(?:html|js|css|webmanifest)(?:\?|$)/.test(url.pathname + url.search);
  e.respondWith(
    // v50.9-SC: app.js?v=42 nao casa com precache app.js; sem
    // ignoreSearch o offline devolvia index.html no lugar do JS.
    caches.match(e.request,{ignoreSearch:true}).then((hit) => {
      // ATLAS: critico = network-first com cache:'reload' (nao mistura
      // versao velha); offline cai para o cache desta versao.
      const pedidoRede = critico
        ? (e.request.mode==='navigate' ? fetch(e.request.url,{cache:'reload',credentials:'same-origin'}) : fetch(e.request,{cache:'reload'}))
        : fetch(e.request);
      const rede = pedidoRede.then((resp) => {
        if (resp && resp.ok) {
          const copia = resp.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copia));
        }
        return resp;
      }).catch(() => hit || (e.request.mode === 'navigate' ? caches.match('index.html') : new Response('offline', {status: 504})));
      return critico ? rede : (hit || rede);
    })
  );
});
