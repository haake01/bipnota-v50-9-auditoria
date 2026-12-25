'use strict';
/* Fixtures anonimizadas da matriz T01-T20 (plano v47). */

/* Chave NFC-e SC (UF 42) com digito verificador mod-11 valido. */
function chaveComDV(base43){
  let soma = 0, peso = 2;
  for(let i = 42; i >= 0; i--){ soma += Number(base43[i]) * peso; peso = peso === 9 ? 2 : peso + 1; }
  let dv = 11 - (soma % 11); if(dv >= 10) dv = 0;
  return base43 + dv;
}
const CHAVE_FISCAL = chaveComDV('4226121234567800019565001000001234100001234');
const CHAVE_FISCAL_2 = chaveComDV('4226129876543200011065001000009876100009876');

/* DANFE SC: itens 24,90 + 8,49 + 5,49 = 38,88 = total (P14 confere). */
function danfeFiscal({ total = '38,88', itens = true } = {}){
  return [
    'MERCADO TESTE LTDA',
    'CNPJ: 12.345.678/0001-95',
    'Documento Auxiliar da Nota Fiscal de Consumidor Eletronica',
    ...(itens ? [
      'ARROZ 5KG (Codigo: 001) Total Vl. 24,90',
      'FEIJAO 1KG (Codigo: 002) Total Vl. 8,49',
      'LEITE 1L (Codigo: 003) Total Vl. 5,49',
    ] : []),
    'Valor total da nota: ' + total,
    'Forma de pagamento: Pix',
    'Consulte pela chave de acesso',
    CHAVE_FISCAL,
  ].join('\n');
}
/* P14: soma itens 38,88 x total 50,00 -> divergencia 11,12. */
const DANFE_DIVERGENTE = danfeFiscal({ total: '50,00' });
/* P14: itens sem total rotulado -> total derivado da soma nao confirma. */
const DANFE_SEM_TOTAL = danfeFiscal({}).replace(/Valor total da nota:.*\n/, '');

/* P29: gerenciais explicitos e ambiguos. */
const DOC_ORCAMENTO = [
  'ORCAMENTO', 'Loja Teste Materiais', 'CNPJ: 12.345.678/0001-95',
  'Item A 100,00', 'Item B 50,00', 'Total do orcamento: 150,00',
  'Validade da proposta: 7 dias',
].join('\n');
const DOC_PEDIDO = [
  'PEDIDO DE VENDA N. 123', 'PRE-VENDA', 'Cliente: Teste',
  'Produto X 80,00', 'Total do pedido: 80,00',
].join('\n');
const DOC_SEM_VALOR_FISCAL = [
  'CUPOM GERENCIAL', 'SEM VALOR FISCAL', 'Controle interno',
  'Mercadoria 33,30', 'Total: 33,30',
].join('\n');
const DOC_AMBIGUO = [
  'Loja Teste', 'Produto Y 10,00', 'Total: 10,00', 'Obrigado pela preferencia',
].join('\n');
const DOC_MISTO = [ // gerencial explicito + sinal fiscal: revisao, nao soma automatica
  'ORCAMENTO', 'SEM VALOR FISCAL', 'Consulte pela chave de acesso',
  CHAVE_FISCAL, 'Total: 150,00',
].join('\n');

/* PNG 1x1 transparente (bytes reais) p/ galeria/backup/quota. */
const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
const PNG_1X1 = Buffer.from(PNG_1X1_BASE64, 'base64');
const FOTO_DATAURL = 'data:image/png;base64,' + PNG_1X1_BASE64;
/* "Original" distinguivel da miniatura: PNG + marcador no fim. */
const FOTO_ORIGINAL_BYTES = Buffer.concat([PNG_1X1, Buffer.from('BIPNOTA-ORIGINAL-TESTE')]);
const FOTO_ORIGINAL_BASE64 = FOTO_ORIGINAL_BYTES.toString('base64');

function mesDe(d = new Date()){
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0');
}
function diaDoMes(dia, base = new Date()){
  const ultimo = new Date(base.getFullYear(), base.getMonth()+1, 0).getDate();
  return mesDe(base) + '-' + String(Math.min(dia, ultimo)).padStart(2,'0');
}
function compraBase(extra = {}){
  return Object.assign({
    id: 'c-teste-' + Math.random().toString(36).slice(2,8),
    usuario: 'Titular Teste', loja: 'Mercado Teste', data: diaDoMes(10),
    total: 38.88, pagamento: 'Pix', categoria: 'Mercado',
    itens: [{ nome:'Arroz 5kg', valor:24.90 }, { nome:'Feijao', valor:8.49 },
            { nome:'Leite', valor:5.49 }],
    origem: 'manual', documentoGerencial: false, partes: 1,
    chaveNfce: '', consultaSefaz: '', statusCaptura: '', foto: '',
  }, extra);
}
function estadoBase(compras = [], extra = {}){
  return Object.assign({
    perfil: { titular: 'Titular Teste', membros: ['Pessoa Dois','','',''],
              dataAtivacao: diaDoMes(1) },
    transferencia: null, ativacaoPresente: null, presentes: [],
    compras, acesso: { tipo:'comum', ativadoEm: diaDoMes(1), expiraEm: null },
    licencaRegistrada: { licencaId:'lic-teste', titularId:'tit-teste',
                         segredo:'SEGREDO-NAO-EXPORTAR', tipo:'comum', expiraEm:null },
    cadastroInicial: { nome:'Titular Teste', whatsapp:'', email:'', tipo:'comum',
                       data: diaDoMes(1) },
    avaliacao: null, ultimaVersaoVista: null, indicacoes: [],
    alertaLoja: false, filaCapturas: [], recuperacaoV25: true,
    ultimoErroDiagnostico: '',
  }, extra);
}
const CHAVE_ESTADO = 'bipnota-mvp-v1';
function seed(compras, extra){ return { [CHAVE_ESTADO]: estadoBase(compras, extra) }; }

module.exports = {
  CHAVE_FISCAL, CHAVE_FISCAL_2, danfeFiscal, DANFE_DIVERGENTE, DANFE_SEM_TOTAL,
  DOC_ORCAMENTO, DOC_PEDIDO, DOC_SEM_VALOR_FISCAL, DOC_AMBIGUO, DOC_MISTO,
  PNG_1X1, PNG_1X1_BASE64, FOTO_DATAURL, FOTO_ORIGINAL_BYTES,
  FOTO_ORIGINAL_BASE64, mesDe, diaDoMes, compraBase, estadoBase, seed,
  CHAVE_ESTADO,
};
