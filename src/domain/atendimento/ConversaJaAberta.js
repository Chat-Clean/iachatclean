// =============================================================
//  CONVERSA JA ABERTA PELA AUTOMACAO (spec 0009)
//
//  Antes da primeira resposta da IA, a automacao ja falou com o lead:
//  - o ClickMetrics manda "Oi {nome}. Vi que voce chamou a gente pelo
//    anuncio. Como posso te ajudar?" para todo lead de anuncio, da LP ou do
//    clique no WhatsApp;
//  - a funcao lp-forms-crm (Supabase) manda o template do formulario da LP:
//    "ficou parado... continuar de onde parou?" (parcial) ou "aguardando
//    retorno" (completo).
//
//  Essas mensagens entram no historico como falas nossas, marcadas como
//  automaticas. A IA continua a conversa a partir delas, sem cumprimentar de
//  novo. O texto e o que a automacao manda, sem o nome (ela as vezes usa o
//  telefone no lugar dele).
//
//  Modulo puro: sem I/O, sem process.env.
// =============================================================

const AUTOR = 'automacao';
const JANELA_DO_FORMULARIO_MS = 24 * 60 * 60 * 1000;

const SAUDACAO_DO_ANUNCIO = 'Oi. Vi que você chamou a gente pelo anúncio. Como posso te ajudar?';
const TEMPLATE_PARCIAL = 'Olá. Notamos que seu atendimento com a ChatClean pelo formulário do site ficou parado.\nDeseja continuar de onde parou?';
const TEMPLATE_COMPLETO = 'Olá. Sua solicitação sobre a ChatClean pelo formulário do site ainda está aguardando retorno.\nNosso time está disponível para continuar o atendimento quando você quiser.';

// Formulario da LP preenchido ha menos de 24h: a saudacao e o template sairam
// agora ha pouco. Mais antigo (ou sem data), nao da para saber o que o lead viu
// por ultimo.
function formularioRecenteDaLP(form, agora) {
    if (!form || form.fonte !== 'lp') return false;
    if (form.caminho !== 'completo' && form.caminho !== 'parcial') return false;
    const quando = Date.parse(form.quando || '');
    return Number.isFinite(quando) && agora - quando >= 0 && agora - quando <= JANELA_DO_FORMULARIO_MS;
}

/**
 * O que a automacao ja mandou ao lead antes da primeira resposta da IA, na
 * ordem em que costuma chegar.
 * @param {{ formulario?: any, veioDeAnuncio?: boolean, agora: number }} p
 * @returns {string[]}
 */
function mensagensJaEnviadas({ formulario, veioDeAnuncio = false, agora }) {
    const daLP = formularioRecenteDaLP(formulario, agora);
    if (!daLP && !veioDeAnuncio) return [];
    const mensagens = [SAUDACAO_DO_ANUNCIO];
    if (daLP) mensagens.push(formulario.caminho === 'completo' ? TEMPLATE_COMPLETO : TEMPLATE_PARCIAL);
    return mensagens;
}

// Poe as mensagens no historico, antes da fala do lead. So na conversa vazia.
function abrirConversa(leadData, mensagens) {
    if (!leadData || !Array.isArray(leadData.conversationHistory)) return 0;
    if (leadData.conversationHistory.length || !mensagens || !mensagens.length) return 0;
    for (const content of mensagens) leadData.conversationHistory.push({ role: 'assistant', content, autor: AUTOR });
    return mensagens.length;
}

const ehAutomatica = (h) => Boolean(h && h.autor === AUTOR);

// A IA ja respondeu nesta conversa? Mensagem automatica nao conta.
function iaJaFalou(historico) {
    return (historico || []).some((h) => h && h.role === 'assistant' && !ehAutomatica(h));
}

function mensagensAutomaticas(historico) {
    return (historico || []).filter(ehAutomatica).map((h) => h.content);
}

module.exports = {
    mensagensJaEnviadas,
    abrirConversa,
    iaJaFalou,
    ehAutomatica,
    mensagensAutomaticas,
    AUTOR,
    SAUDACAO_DO_ANUNCIO,
    TEMPLATE_PARCIAL,
    TEMPLATE_COMPLETO
};
