// =============================================================
//  NOTA PARA O VENDEDOR (spec 0003, secao 08; spec 0005)
//
//  Registra SO o que o lead disse: empresa, ramo e quem atende (etapa de
//  contexto), dor principal, quem decide, quando quer comecar, a duvida
//  principal e o horario marcado. Canais, volume e cidade ficam fora. O nome
//  do perfil do WhatsApp entra so para identificar o contato.
//
//  Modulo puro. Reusado na nota do ticket, no WhatsApp da equipe e na
//  descricao do evento no Google Calendar.
//
//  Spec 0004: quando o lead veio de formulario, a nota diz de onde e o que ele
//  respondeu la. E fala do lead, entao entra.
// =============================================================

const { respostasDoFormulario } = require('./LeadDoFormulario');

function linhaFormulario(form) {
    if (!form || (form.caminho !== 'completo' && form.caminho !== 'parcial')) return null;
    const respostas = respostasDoFormulario(form)
        .filter(([k]) => k !== 'Empresa') // a empresa ja tem linha propria
        .map(([k, v]) => k + ': ' + v).join(' | ');
    return `Formulário: ${form.origem}, ${form.caminho === 'completo' ? 'completo' : 'parou no meio'}` + (respostas ? ` — ${respostas}` : '');
}

function montarNota(leadData, chatId, opcoes = {}) {
    const contato = leadData.nome || leadData.nomeContato || 'Lead';
    const linhas = [
        `🎯 LEAD QUALIFICADO — SDR ChatClean${opcoes.tagExtra ? ' [' + opcoes.tagExtra + ']' : ''}`,
        '',
        `Contato: ${contato} (${chatId})`,
        `Empresa: ${leadData.empresa || 'Não informado'}`,
        leadData.segmento ? `Ramo: ${leadData.segmento}` : null,
        leadData.equipe ? `Quem atende o WhatsApp: ${leadData.equipe}` : null,
        `Dor principal: ${leadData.dor || 'Não informado'}`,
        `Quem decide: ${leadData.decisor || 'Não informado'}`,
        `Quando quer começar: ${leadData.urgencia || 'Não informado'}`,
        `Dúvida principal: ${leadData.duvidaPrincipal || 'Não informado'}`,
        leadData.reuniaoAgendada ? `📅 Horário marcado: ${leadData.reuniaoAgendada.label}` : null,
        leadData.reuniaoAgendada && leadData.reuniaoAgendada.meetLink ? `Link do Meet: ${leadData.reuniaoAgendada.meetLink}` : null,
        !leadData.reuniaoAgendada && leadData.horarioPreferido ? `Horário que o lead sugeriu: ${leadData.horarioPreferido}` : null,
        linhaFormulario(leadData.formulario),
        leadData.origemAnuncio
            ? `Origem: anúncio — "${leadData.origemAnuncio.mensagem || 'mensagem não identificada'}"` +
              (leadData.origemAnuncio.link ? ` (${leadData.origemAnuncio.link})` : '')
            : null,
        opcoes.proximoExpediente ? `Retorno sugerido: ${opcoes.proximoExpediente}` : null,
        // Spec 0008: o que a IA conversou com o lead no plantao, para o vendedor
        // nao repetir pergunta.
        opcoes.resumoDaConversa ? '' : null,
        opcoes.resumoDaConversa ? 'Resumo da conversa com a IA (fora do horário):' : null,
        opcoes.resumoDaConversa ? String(opcoes.resumoDaConversa).trim() : null,
        '',
        `➡️ Transferir para o departamento ${opcoes.departamento}`
    ];
    return linhas.filter((l) => l !== null).join('\n');
}

module.exports = { montarNota };
