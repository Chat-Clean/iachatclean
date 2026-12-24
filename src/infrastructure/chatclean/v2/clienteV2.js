// =============================================================
//  CLIENTE DO CHATCLEAN V2 — por onde a IA fala quando é um Agent Bot.
//
//  O V2 não lê o corpo da resposta do webhook. A IA responde pela API de
//  conversas com o token do próprio bot (header api_access_token):
//    - mensagem ao lead e nota interna: POST .../conversations/:id/messages
//    - passar para a equipe: POST .../conversations/:id/toggle_status (open)
//
//  O que o token do robô não alcança (dono da conversa, histórico e
//  oportunidade no funil) usa o token de um usuário administrador (tokenUsuario).
//
//  `destino` é o que o tradutorV2 extraiu do evento: { accountId, conversationId }.
// =============================================================

const { temAtendente } = require('./tradutorV2');

function criarClienteV2({ baseUrl, token, tokenUsuario = '', inboxId, http, timeout = 30000 }) {
    const base = String(baseUrl || '').replace(/\/+$/, '');
    const headers = { api_access_token: token, 'Content-Type': 'application/json' };
    const comoUsuario = {
        headers: { ...headers, api_access_token: tokenUsuario || token },
        timeout,
        maxRedirects: 0
    };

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

    // pendente: a conversa está com a IA. aberta: já está com a equipe.
    // podeResponder: janela de 24h do WhatsApp aberta (fora dela só sai template).
    async function situacao(destino) {
        const { data } = await http.get(urlConversa(destino), { headers, timeout, maxRedirects: 0 });
        const daCaixa = data.inbox_id === inboxId;
        return {
            pendente: daCaixa && data.status === 'pending' && !temAtendente(data.meta),
            aberta: daCaixa && data.status === 'open',
            podeResponder: data.can_reply !== false
        };
    }

    return {
        configurado: () => Boolean(base && token),
        situacao,
        pendente: async (destino) => (await situacao(destino)).pendente,
        atribuir: (destino, { usuario, time }) =>
            http.post(
                urlConversa(destino, 'assignments'),
                usuario ? { assignee_id: usuario } : { team_id: time },
                comoUsuario
            ),
        // Textos públicos que já saíram para o lead nesta conversa (template, vendedor), do mais antigo ao mais novo.
        async mensagensEnviadas(destino) {
            const { data } = await http.get(urlConversa(destino, 'messages'), comoUsuario);
            return (data.payload || [])
                .filter((m) => m && !m.private && (m.message_type === 1 || m.message_type === 3) && m.content)
                .map((m) => String(m.content));
        },
        async criarOportunidade(destino, { etapa, contato, titulo, valor, data, responsavel }) {
            const deal = {
                stage_id: etapa,
                contact_id: contato,
                title: titulo,
                value: valor,
                ...(data ? { expected_close_date: data } : {}),
                ...(responsavel ? { assignee_id: responsavel } : {})
            };
            const r = await http.post(`${base}/api/v1/accounts/${destino.accountId}/crm/deals`, { deal }, comoUsuario);
            return r.data?.payload || r.data?.deal || r.data;
        },
        enviarMensagem: (destino, texto) => criarMensagem(destino, texto, false),
        enviarNota: (destino, texto) => criarMensagem(destino, texto, true),
        passarParaEquipe: (destino) =>
            http.post(urlConversa(destino, 'toggle_status'), { status: 'open' }, { headers, timeout, maxRedirects: 0 })
    };
}

module.exports = { criarClienteV2 };
