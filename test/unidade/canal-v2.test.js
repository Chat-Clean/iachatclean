// Canal ChatClean V2 (Agent Bot): o evento que chega e as chamadas que saem.
import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { traduzir } = require('../../src/infrastructure/chatclean/acl/tradutor.js');
const { criarClienteV2 } = require('../../src/infrastructure/chatclean/v2/clienteV2.js');
const { MOTIVOS } = require('../../src/domain/mensageria/MotivoDeDescarte.js');

// Forma do `message_created` que o V2 manda ao Agent Bot (Message#webhook_data).
function eventoV2(sobrescrever = {}) {
    return {
        event: 'message_created',
        id: 9876,
        content: 'Oi, quero saber do CRM',
        message_type: 'incoming',
        private: false,
        account: { id: 1, name: 'ChatClean' },
        inbox: { id: 3, name: 'Comercial' },
        sender: { id: 55, name: 'Fabrício', phone_number: '+558494610845', type: 'contact' },
        conversation: { id: 42, status: 'pending', meta: { assignee: null } },
        ...sobrescrever
    };
}

describe('tradutor — evento do ChatClean V2', () => {
    it('mensagem recebida vira turno com o destino da conversa', () => {
        const r = traduzir(eventoV2());
        expect(r.aceita).toBe(true);
        expect(r.chatId).toBe('558494610845');
        expect(r.contactId).toBe(55);
        expect(r.msgId).toBe('9876');
        expect(r.texto).toBe('Oi, quero saber do CRM');
        expect(r.tipo).toBe('text');
        expect(r.nomeContato).toBe('Fabrício');
        expect(r.destino).toEqual({ canal: 'v2', accountId: 1, conversationId: 42 });
    });

    it('anexo vira mídia pela URL', () => {
        const r = traduzir(
            eventoV2({ content: null, attachments: [{ file_type: 'audio', data_url: 'https://v2/audio.ogg' }] })
        );
        expect(r.tipo).toBe('audio');
        expect(r.mediaUrl).toBe('https://v2/audio.ogg');
        expect(r.texto).toBe('');
    });

    it('arquivo vira documento', () => {
        expect(traduzir(eventoV2({ attachments: [{ file_type: 'file', data_url: 'https://v2/a.pdf' }] })).tipo).toBe(
            'document'
        );
    });

    it.each([
        ['outro evento', { event: 'conversation_opened' }, MOTIVOS.EVENTO_IGNORADO],
        ['mensagem da própria IA', { message_type: 'outgoing' }, MOTIVOS.ECO],
        ['nota interna', { private: true }, MOTIVOS.NOTA_INTERNA],
        [
            'conversa passada para a equipe',
            { conversation: { id: 42, status: 'open', meta: {} } },
            MOTIVOS.TICKET_ASSUMIDO
        ],
        [
            'conversa com atendente',
            { conversation: { id: 42, status: 'pending', meta: { assignee: { id: 7 } } } },
            MOTIVOS.TICKET_ASSUMIDO
        ],
        [
            'conversa com atendente humano',
            { conversation: { id: 42, status: 'pending', meta: { assignee: { id: 7 }, assignee_type: 'User' } } },
            MOTIVOS.TICKET_ASSUMIDO
        ],
        ['contato sem telefone', { sender: { id: 55, name: 'Insta', phone_number: null } }, MOTIVOS.SEM_TELEFONE]
    ])('descarta %s', (_, sobrescrever, motivo) => {
        const r = traduzir(eventoV2(sobrescrever));
        expect(r.aceita).toBe(false);
        expect(r.motivo).toBe(motivo);
    });

    it('conversa com o próprio robô como responsável continua com a IA', () => {
        const r = traduzir(
            eventoV2({
                conversation: { id: 42, status: 'pending', meta: { assignee: { id: 13 }, assignee_type: 'AgentBot' } }
            })
        );
        expect(r.aceita).toBe(true);
    });

    it('com soPendentes desligado, responde mesmo com a conversa aberta', () => {
        const r = traduzir(eventoV2({ conversation: { id: 42, status: 'open', meta: {} } }), { soPendentes: false });
        expect(r.aceita).toBe(true);
    });

    it('não confunde o evento NewMessage do ChatClean antigo', () => {
        const r = traduzir({
            event: 'NewMessage',
            message: { body: 'oi', fromMe: false },
            contact: { number: '558494610845' }
        });
        expect(r.aceita).toBe(true);
        expect(r.destino).toBeNull();
    });
});

describe('clienteV2', () => {
    const destino = { accountId: 1, conversationId: 42 };
    const novo = () => {
        const http = { post: vi.fn().mockResolvedValue({ data: {} }) };
        return { http, cliente: criarClienteV2({ baseUrl: 'https://chat.exemplo/', token: 'tk', http }) };
    };

    it('envia a mensagem ao lead na conversa, com o token do bot', async () => {
        const { http, cliente } = novo();
        await cliente.enviarMensagem(destino, 'Olá!');
        expect(http.post).toHaveBeenCalledWith(
            'https://chat.exemplo/api/v1/accounts/1/conversations/42/messages',
            { content: 'Olá!', message_type: 'outgoing', private: false },
            expect.objectContaining({ headers: expect.objectContaining({ api_access_token: 'tk' }) })
        );
    });

    it('nota interna sai como mensagem privada', async () => {
        const { http, cliente } = novo();
        await cliente.enviarNota(destino, 'Resumo do lead');
        expect(http.post.mock.calls[0][1]).toEqual({
            content: 'Resumo do lead',
            message_type: 'outgoing',
            private: true
        });
    });

    it('passar para a equipe abre a conversa', async () => {
        const { http, cliente } = novo();
        await cliente.passarParaEquipe(destino);
        expect(http.post.mock.calls[0][0]).toBe(
            'https://chat.exemplo/api/v1/accounts/1/conversations/42/toggle_status'
        );
        expect(http.post.mock.calls[0][1]).toEqual({ status: 'open' });
    });

    it('conversa pendente com o robô como responsável segue com a IA; com humano, não', async () => {
        const conversa = (meta) => ({ data: { inbox_id: 3, status: 'pending', meta } });
        const http = { get: vi.fn() };
        const cliente = criarClienteV2({ baseUrl: 'https://chat.exemplo', token: 'tk', inboxId: 3, http });
        http.get.mockResolvedValueOnce(conversa({ assignee: { id: 13 }, assignee_type: 'AgentBot' }));
        expect(await cliente.pendente(destino)).toBe(true);
        http.get.mockResolvedValueOnce(conversa({ assignee: { id: 7 }, assignee_type: 'User' }));
        expect(await cliente.pendente(destino)).toBe(false);
    });

    it('sem URL ou token não está configurado', () => {
        expect(criarClienteV2({ baseUrl: '', token: 'tk', http: {} }).configurado()).toBe(false);
        expect(criarClienteV2({ baseUrl: 'https://x', token: '', http: {} }).configurado()).toBe(false);
    });
});
