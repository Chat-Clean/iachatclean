// Spec 0008, CA-011: fora do horario do Comercial o tradutor deixa passar o
// ticket com dono, com o dono junto. Quem decide e o atendimento.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { traduzir } = require('../../src/infrastructure/chatclean/acl/tradutor.js');
const { MOTIVOS } = require('../../src/domain/mensageria/MotivoDeDescarte.js');

function payload(ticket) {
    return {
        event: 'NewMessage',
        message: {
            id: 'm-1',
            body: 'oi, preenchi o formulario',
            fromMe: false,
            note: false,
            mediaType: 'text',
            raw: { from: '5584999990000' },
            ticket: { id: 1, isGroup: false, contact: { id: 9, name: 'Erika', number: '5584999990000' }, ...ticket }
        }
    };
}

describe('tradutor com manterComDono', () => {
    it('CA-011: sem a opcao, ticket com dono e descartado como antes', () => {
        const r = traduzir(payload({ status: 'open', userId: 497 }));
        expect(r.aceita).toBe(false);
        expect(r.motivo).toBe(MOTIVOS.TICKET_ASSUMIDO);
    });

    it('CA-011: com a opcao, ticket com dono passa e leva o ticketUserId', () => {
        const r = traduzir(payload({ status: 'open', userId: 497 }), { manterComDono: true });
        expect(r.aceita).toBe(true);
        expect(r.chatId).toBe('5584999990000');
        expect(r.ticketUserId).toBe(497);
    });

    it('CA-011: ticket sem dono passa com ticketUserId nulo, com ou sem a opcao', () => {
        expect(traduzir(payload({ status: 'pending', userId: null }), { manterComDono: true }).ticketUserId).toBeNull();
        expect(traduzir(payload({ status: 'pending', userId: null })).ticketUserId).toBeNull();
    });

    it('CA-011: ticket fechado sempre descarta', () => {
        const r = traduzir(payload({ status: 'closed', userId: 497 }), { manterComDono: true });
        expect(r.aceita).toBe(false);
        expect(r.motivo).toBe(MOTIVOS.TICKET_ASSUMIDO);
    });

    it('CA-011: sem a opcao o dono nunca vaza para a mensagem', () => {
        const r = traduzir(payload({ status: 'open', userId: 497 }), { soPendentes: false });
        expect(r.aceita).toBe(true);
        expect(r.ticketUserId).toBeNull();
    });

    it('CA-011: formato plano tambem leva o dono', () => {
        const r = traduzir({ number: '5584999990000', body: 'oi', ticket: { status: 'open', userId: 528 } }, { manterComDono: true });
        expect(r.aceita).toBe(true);
        expect(r.ticketUserId).toBe(528);
    });
});
