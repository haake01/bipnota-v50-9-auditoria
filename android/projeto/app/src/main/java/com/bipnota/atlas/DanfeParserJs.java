package com.bipnota.atlas;

/**
 * Parser DOM DANFE/NFC-e SOMENTE LEITURA, executado via evaluateJavascript
 * APÓS o usuário concluir a validação humana (Turnstile/captcha) na página
 * oficial e tocar "Já validei — ler itens". Nunca burla validação, nunca
 * extrai cookies/sessão, nunca envia nada. Retorna JSON string:
 * {ok, chave, loja, cnpj, data, total, itens:[{descricao,qtd,un,valorUnit,valorTotal}], erros:[]}
 * Defensivo: portais variam por UF; se estrutura não bater, ok=false e o
 * registro continua PENDENTE (nunca inventar total).
 */
public final class DanfeParserJs {
    private DanfeParserJs() {}

    public static String script(String chaveEsperada) {
        // chaveEsperada já validada (44 dígitos) — interpolação segura.
        return "(function(){try{"
        + "var chave='" + chaveEsperada + "';"
        + "function txt(e){return e?(e.innerText||e.textContent||'').replace(/\\s+/g,' ').trim():'';}"
        + "function num(s){if(!s)return null;s=String(s).replace(/[^0-9,\\.]/g,'');"
        + " if(s.indexOf(',')>-1){s=s.replace(/\\./g,'').replace(',','.');}"
        + " var v=parseFloat(s);return isNaN(v)?null:v;}"
        + "var body=txt(document.body);var erros=[];"
        // Loja/CNPJ/data: heurísticas com fallback vazio (não inventar)
        + "var cnpjM=body.match(/\\d{2}\\.\\d{3}\\.\\d{3}\\/\\d{4}-\\d{2}/);"
        + "var dataM=body.match(/(\\d{2}\\/\\d{2}\\/\\d{4})(?:\\s+(\\d{2}:\\d{2}(?::\\d{2})?))?/);"
        + "var loja='';var h=document.querySelector('h1,h2,.nomeEmitente,#nomeEmitente,[class*=emitente i]');"
        + " if(h)loja=txt(h).slice(0,120);"
        // Itens: linhas de tabela com >=3 células e algum valor monetário
        + "var itens=[];var rows=document.querySelectorAll('table tr');"
        + "rows.forEach(function(tr){var c=tr.querySelectorAll('td');if(c.length<3)return;"
        + " var cells=[];c.forEach(function(td){cells.push(txt(td));});"
        + " var joined=cells.join(' | ');"
        + " if(/total|tributo|desconto|forma de pagamento/i.test(cells[0]))return;"
        + " var vals=cells.map(num).filter(function(v){return v!==null&&v>0;});"
        + " if(!cells[0]||cells[0].length<2||vals.length===0)return;"
        + " itens.push({descricao:cells[0].slice(0,160),celulas:cells.slice(0,8),"
        + "   valorTotal:vals[vals.length-1]});});"
        // Total: procura rótulo explícito; senão null (não somar chutando)
        + "var total=null;var tm=body.match(/valor\\s*(?:total|a pagar)[^0-9]{0,30}([0-9]{1,3}(?:\\.[0-9]{3})*,[0-9]{2}|[0-9]+,[0-9]{2})/i);"
        + " if(tm)total=num(tm[1]);"
        + "if(itens.length===0)erros.push('sem_itens_no_dom');"
        + "if(total===null)erros.push('total_nao_encontrado');"
        + "if(body.indexOf(chave)===-1 && body.replace(/\\D/g,'').indexOf(chave)===-1)"
        + " erros.push('chave_nao_conferida_na_pagina');"
        + "return JSON.stringify({ok:erros.length===0,chave:chave,loja:loja,"
        + "cnpj:cnpjM?cnpjM[0]:'',data:dataM?(dataM[1]+(dataM[2]?' '+dataM[2]:'')):'',"
        + "total:total,itens:itens,erros:erros,url:location.href});"
        + "}catch(e){return JSON.stringify({ok:false,erros:['excecao_parser:'+String(e)]});}})();";
    }
}
