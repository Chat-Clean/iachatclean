// =============================================================
//  ACL — EVENTO DO CHATCLEAN V2 (Agent Bot)
//
//  No ChatClean V2 a IA é um Agent Bot ligado ao canal. O V2 manda um evento
//  por POST para a URL do bot e ignora o corpo da resposta: a IA responde
//  chamando a API de conversas (ver clienteV2.js).
//
//  Só `message_created` de mensagem recebida vira turno. O resto é descartado
//  com o motivo, como no tradutor do ChatClean antigo.
//
//  A conversa nasce "pending" enquanto o bot atende. Quando a IA passa para a
//  equipe, ela vira "open"; a partir daí (ou se alguém assumir) a IA se cala.
//
//  Módulo puro: sem I/O, sem process.env.
// =============================================================

const { normalizarPhone } = require('../../../shared/telefone');
const MensagemRecebida = require('../../../domain/mensageria/MensagemRecebida');
const { MOTIVOS, descartar } = require('../../../domain/mensageria/MotivoDeDescarte');

const TIPOS_DE_ANEXO = Object.freeze({ image: 'image', audio: 'audio', video: 'video', file: 'document' });

// O evento do V2 traz `event` em snake_case junto de `account` e `conversation`
// (ou `id` + `messages`, nos eventos de conversa). O antigo usa "NewMessage".
function ehEventoV2(body) {
    return Boolean(
        body &&
        typeof body.event === 'string' &&
        body.account &&
        typeof body.account === 'object' &&
        /^[a-z_]+$/.test(body.event)
    );
}

// O V2 cria a conversa do canal com o próprio robô como responsável
// (assignee_type "AgentBot"). Isso não é um humano assumindo.
function temAtendente(meta) {
    return Boolean(meta && meta.assignee) && meta.assignee_type !== 'AgentBot';
}

function humanoAssumiu(conversa, soPendentes) {
    if (!soPendentes) return false;
    if (conversa.status !== 'pending') return true;
    return temAtendente(conversa.meta);
}

function traduzirV2(body, opcoes = {}) {
    const soPendentes = opcoes.soPendentes !== false;

    if (body.event !== 'message_created') return descartar(MOTIVOS.EVENTO_IGNORADO, body.event);
    if (body.message_type !== 'incoming') return descartar(MOTIVOS.ECO);
    if (body.private === true) return descartar(MOTIVOS.NOTA_INTERNA);

    const conversa = body.conversation || {};
    if (humanoAssumiu(conversa, soPendentes)) return descartar(MOTIVOS.TICKET_ASSUMIDO, conversa.status || null);

    if (![body.account.id, conversa.id, body.id].every((id) => Number.isSafeInteger(id) && id > 0)) {
        return descartar(MOTIVOS.FORMATO_DESCONHECIDO);
    }

    const contato = body.sender || {};
    if (contato.is_group || conversa.additional_attributes?.is_group) return descartar(MOTIVOS.GRUPO);
    const phone = contato.phone_number ? normalizarPhone(contato.phone_number) : '';
    if (!phone) return descartar(MOTIVOS.SEM_TELEFONE);

    const anexo = (body.attachments || [])[0] || null;

    return MensagemRecebida.criar({
        chatId: phone,
        contactId: contato.id ? Number(contato.id) : null,
        msgId: body.id ? String(body.id) : null,
        texto: String(body.content || '').trim(),
        tipo: anexo ? TIPOS_DE_ANEXO[anexo.file_type] || anexo.file_type : 'text',
        mediaUrl: anexo ? anexo.data_url || null : null,
        nomeContato: contato.name || '',
        destino: { canal: 'v2', accountId: body.account.id, conversationId: conversa.id }
    });
}

module.exports = { ehEventoV2, traduzirV2, temAtendente };
