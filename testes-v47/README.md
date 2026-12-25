# BipNota v47 — harness headless T01–T20

Matriz de testes do `PLANO_EXECUCAO_MUSE_CORRECAO_COMPLETA_BIPNOTA_V47.md`
(secção 6), reutilizável contra qualquer pasta PWA (v46, v47, futuras).
**Zero dependências**: Node ≥ 18 apenas (jsdom/playwright/puppeteer não
estavam instalados; não foi instalado nada pesado).

## Comando

```bash
cd ~/workspace/bibliotecas/BipNota/v47-trabalho/testes-v47
node run.js <pasta-pwa> [--json saida.json] [--md saida.md]
# exemplos
node run.js /tmp/bipnota-v46-baseline            # acha pwa/app sozinho
node run.js ~/workspace/bibliotecas/BipNota/v47-trabalho/pwa
```

Saída: uma linha `Txx PASS|FAIL|BLOCKED` por cenário, com sub-verificações
`✓/✗/·` (evidência), resumo final e código de saída `1` se houver FAIL
(BLOCKED não falha o processo). `--json`/`--md` gravam o relatório.

## Como funciona

- **HTTP local**: serve a pasta PWA em `127.0.0.1` (porta efémera) e
  verifica `/`, `index.html`, `app.js`, `styles.css`, `sw.js`,
  `manifest.webmanifest` e ícones (T01).
- **Execução real do `app.js`** em Node `vm` (`lib/env.js`) com stubs:
  mini-DOM construído do `index.html` real e dos `innerHTML` gerados
  (`lib/dom.js`: seletores `#id/.classe/tag/[attr]`, eventos, `classList`,
  `dataset`, formulários), `localStorage`, `IndexedDB`
  (open/put/get/delete/getAll…), `navigator`, `fetch` bloqueado e
  registado, `confirm`/`prompt` controláveis, timers falsos.
- `localStorage`/`IndexedDB` podem ser partilhados entre ambientes para
  simular **fechar/reabrir** (T05) e **backup → restauração** (T16, ciclo
  real: exporta pelo botão, importa noutro ambiente, compara bytes).
- Fixtures anonimizadas em `fixtures.js`: chave NFC-e SC 44 com DV válido,
  DANFE (soma confere / divergente P14 / sem total), documentos P29
  (orçamento, pedido/pré-venda, sem valor fiscal, ambíguo, misto),
  PNG real + "original" distinguível da miniatura, quota, XSS.
- Os testes dirigem a UI (submit do formulário, cliques nas abas,
  `change`/`cancel` do input de foto, importar/exportar) e as funções
  internas quando o fluxo é interno (P14/P29/dedup). Não repetem a
  implementação: os valores esperados vêm das fixtures.

## Baseline v46 (2026-12-23)

Base: `MUSE - BipNota - Pacote Correcao Auditoria v46 - 2026-12-23.zip`
(SHA-256 `34896c1728051c36dc3a90763f95032760191184510b3e7643fbebd4078b5380`),
extraída em `/tmp/bipnota-v46-baseline` (PWA em `pwa/app`,
`APP_VERSAO=v46-atlas-seguro-local`). Resultado completo em
`baseline-v46.md` / `baseline-v46.json`. **11 PASS, 8 FAIL, 1 BLOCKED**
(determinístico em duas corridas, ~3 s):

| ID | Resultado | Motivo (resumo) |
|---|---|---|
| T01–T03 | PASS | abre, navega sem loop, despesa manual |
| T04 | **FAIL** | sem controle de edição no histórico (só excluir) |
| T05 | PASS | reabrir mantém registros + original no IndexedDB |
| T06 | **FAIL** | só `#inputFoto` com `capture="environment"` (sem caminho de galeria); original no IndexedDB ✓ |
| T07 | BLOCKED | pré-criação + cancelamento ✓ headless; câmara física = aparelho |
| T08 | **FAIL** | P29: orçamento/pedido/sem-valor-fiscal/ambíguo/misto somam sem revisão (classificação descartada) |
| T09–T11 | PASS | fiscal confirma após conferência; P14 pendente; P31 cancelar não grava |
| T12 | **FAIL** | dedup por chave44 ✓; manual idêntico (loja+data+total) soma 2× sem alerta |
| T13–T14 | PASS | histórico/filtros; relatórios = saldo = 150 no conjunto conhecido |
| T15 | **FAIL** | backup leva miniatura e não leva segredo ✓, mas **não** leva o original do IndexedDB |
| T16 | **FAIL** | registos/estados/miniatura restauram, cancelar/malformado ✓; original não restaurado |
| T17 | PASS | precache completo; banner offline; manual offline; SEFAZ → aguardando-conexão sem fetch |
| T18 | **FAIL** | assets `?v=v45-…` no HTML/manifest vs `APP_VERSAO` v46 (cache SW ✓, sem apagar dados ✓) |
| T19 | PASS | quota avisa, não apaga miniatura/original, `salvar()` devolve `false` |
| T20 | **FAIL** | loja/item escapados ✓, JSON corrompido preservado ✓; mas `foto` quebra atributo `src` (onerror) e registo sem `data` trava a abertura (`startsWith`) |

## O que a v47 precisa para passar (contrato do harness)

- **T04**: botão de editar no histórico (`[data-editar]` ou texto "Editar")
  que preencha `#formCompra`; cancelar (`[data-cancelar-edicao]` ou texto
  "Cancelar") sem alterar; confirmar sem duplicar. Fluxo não dirigível
  headless → BLOCKED, nunca PASS simulado.
- **T06**: input de imagem sem `capture` para galeria (`#inputFoto` sem
  capture, ou input com "galeria" no id), mantendo original no IndexedDB.
- **T08**: documento gerencial/ambíguo/misto fica pendente/revisão fora do
  saldo, ou pede confirmação consciente (o harness responde "cancelar").
- **T12**: duplicidade manual por combinação de campos alerta ou impede a
  segunda soma, sem apagar registos.
- **T15/T16**: backup contém os bytes originais (base64) e a restauração
  repõe o original no IndexedDB do destino; segredos continuam fora.
- **T18**: `?v=` de HTML/manifest, `CACHE` do SW e `APP_VERSAO` na mesma
  versão.
- **T20**: escapar também `foto` no `src`; registos malformados não
  derrubam a abertura/render.

## Limitações headless vs físico (não provado aqui)

- Sem navegador real: sem layout/CSS aplicado, sem canvas/decode de imagem
  (`createImageBitmap` rejeita), sem leitura de QR da foto, sem OCR.
- Câmara, permissão negada, microfone/reconhecimento de voz, instalação
  PWA, abertura offline pós-cache e atualização real do SW exigem
  navegador/aparelho (Samsung) — T07 fica BLOCKED e T11/T17/T18 têm nota
  explícita; nenhum é dado como provado fisicamente.
- SEFAZ/Cloudflare nunca são simulados: T09 usa fixture DANFE local e o
  `fetch` do harness está bloqueado/registado.
- O mini-DOM cobre os seletores/eventos que o `app.js` usa; se a v47 usar
  APIs novas de DOM, o harness pode precisar de extensão em `lib/dom.js`
  (a falha aparece como exceção nomeada no teste, não como PASS falso).
