// =============================================================
//  CONVITE DA REUNIAO (spec 0007) - link do Meet na confirmacao.
//
//  Com o link do Meet criado junto com o evento, a confirmacao ja leva o link.
//  Sem link, a IA pede o e-mail do lead e manda o convite do Google Agenda.
//
//  Modulo puro: sem I/O e sem process.env.
// =============================================================

// Primeiro e-mail que aparece no texto do lead, em minusculas.
function extrairEmail(texto) {
    const m = String(texto || '').match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/);
    return m ? m[0].toLowerCase().replace(/\.+$/, '') : null;
}

function soLinkDoMeet(link) {
    const l = String(link || '').trim();
    return /^https:\/\/meet\.google\.com\/[a-z0-9-]+$/i.test(l) ? l : null;
}

// Spec 0012: o empresario sabe que o tempo dele vale dinheiro. A confirmacao
// diz que a gente sabe disso e que a reuniao vai resolver tudo o que der.
const TEMPO_DO_EMPRESARIO = 'Sei que seu tempo vale dinheiro, então tudo o que der para resolver na reunião a gente resolve.';

// `base` e a confirmacao da spec 0003 ("Fechado: segunda, 19/10, as 10h. ...").
// Com link: o link entra logo depois do dia e da hora. Sem link: troca o resto
// pelo pedido de e-mail. Nos dois casos a frase do tempo vem antes.
function confirmacaoComConvite(slotTexto, { link, quem }) {
    const meet = soLinkDoMeet(link);
    const especialista = String(quem || '').trim() || 'Um especialista do time';
    if (meet) return `Fechado: ${slotTexto}. ${TEMPO_DO_EMPRESARIO} O link da reunião é ${meet}. ${especialista} te espera lá. Até lá!`;
    return `Fechado: ${slotTexto}. ${TEMPO_DO_EMPRESARIO} Me passa seu e-mail que eu te mando o convite da reunião com o link?`;
}

function conviteEnviado(email) {
    return `Pronto, mandei o convite para ${email}. O link da reunião está nele. Até lá!`;
}

const EMAIL_NAO_ENTENDIDO = 'Não consegui ler o e-mail. Pode me mandar de novo, só o endereço?';

module.exports = { extrairEmail, soLinkDoMeet, confirmacaoComConvite, conviteEnviado, EMAIL_NAO_ENTENDIDO, TEMPO_DO_EMPRESARIO };
