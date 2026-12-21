// =============================================================
//  CLIENTE DO CHATCLEAN V2 — por onde a IA fala quando é um Agent Bot.
//
//  O V2 não lê o corpo da resposta do webhook. A IA responde pela API de
//  conversas com o token do próprio bot (header api_access_token):
//    - mensagem ao lead e nota interna: POST .../conversations/:id/messages
//    - passar para a equipe: POST .../conversations/:id/toggle_status (open)
//
//  `destino` é o que o tradutorV2 extraiu do evento: { accountId, conversationId }.
// =============================================================

const { temAtendente } = require('./tradutorV2');

function criarClienteV2({ baseUrl, token, inboxId, http, timeout = 30000 }) {
    const base = String(baseUrl || '').replace(/\/+$/, '');
    const headers = { api_access_token: token, 'Content-Type': 'application/json' };

    function urlConversa(destino, sufixo = '') {
        return `${base}/api/v1/accounts/${destino.accountId}/conversations/${destino.conversationId}${sufixo ? '/' + sufixo : ''}`;
    }

    function criarMensagem(destino, content, privada) {
        return http.post(
            urlConversa(destino, 'messages'),
            { content, message_type: 'outgoing', private: privada },
            { headers, timeout, maxRedirects: 0 }
        );
    }

    return {
        configurado: () => Boolean(base && token),
        async pendente(destino) {
            const { data } = await http.get(urlConversa(destino), { headers, timeout, maxRedirects: 0 });
            return data.inbox_id === inboxId && data.status === 'pending' && !temAtendente(data.meta);
        },
        enviarMensagem: (destino, texto) => criarMensagem(destino, texto, false),
        enviarNota: (destino, texto) => criarMensagem(destino, texto, true),
        passarParaEquipe: (destino) =>
            http.post(urlConversa(destino, 'toggle_status'), { status: 'open' }, { headers, timeout, maxRedirects: 0 })
    };
}

module.exports = { criarClienteV2 };
