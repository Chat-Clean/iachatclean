import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const c = require('../../src/domain/agendamento/ConviteDaReuniao.js');
const { criarReuniaoComMeet, linkDoEvento } = require('../../src/infrastructure/google/reuniaoComMeet.js');
const oferta = require('../../src/domain/agendamento/OfertaDeHorarios.js');
const { montarNota } = require('../../src/domain/atendimento/NotaDoVendedor.js');

const LINK = 'https://meet.google.com/abc-defg-hij';

describe('confirmacao com o link do Meet (CA-001, CA-002)', () => {
    it('com link, a confirmacao leva o dia, a hora e o link', () => {
        const t = c.confirmacaoComConvite('segunda, 19/10, às 10h', { link: LINK, quem: 'Lucas' });
        expect(t).toBe(`Fechado: segunda, 19/10, às 10h. ${c.TEMPO_DO_EMPRESARIO} O link da reunião é ${LINK}. Lucas te espera lá. Até lá!`);
    });
    it('spec 0012 CA-001: com e sem link, a confirmacao diz que o tempo do empresario vale dinheiro', () => {
        expect(c.TEMPO_DO_EMPRESARIO).toMatch(/tempo vale dinheiro/);
        expect(c.TEMPO_DO_EMPRESARIO).toMatch(/resolver na reunião/);
        for (const link of [LINK, null]) {
            const t = c.confirmacaoComConvite('segunda, 19/10, às 10h', { link, quem: 'Lucas' });
            expect(t).toContain(`Fechado: segunda, 19/10, às 10h. ${c.TEMPO_DO_EMPRESARIO} `);
        }
    });
    it('spec 0012 CA-002: sem link, depois da frase vem o pedido do e-mail', () => {
        const t = c.confirmacaoComConvite('segunda, 19/10, às 10h', { link: null });
        expect(t.endsWith(`${c.TEMPO_DO_EMPRESARIO} Me passa seu e-mail que eu te mando o convite da reunião com o link?`)).toBe(true);
    });
    it('sem link (ou link estranho), pede o e-mail para o convite', () => {
        for (const link of [null, 'https://outra.coisa/x']) {
            const t = c.confirmacaoComConvite('segunda, 19/10, às 10h', { link });
            expect(t).toMatch(/^Fechado: segunda, 19\/10, às 10h\. /);
            expect(t).toMatch(/e-mail/);
            expect(t).not.toMatch(/https?:/);
        }
    });
    it('o texto do slot e o mesmo da confirmacao da spec 0003', () => {
        const slot = { start: '2026-10-19T13:00:00Z' };
        expect(oferta.textoDaConfirmacao(slot)).toContain(`Fechado: ${oferta.textoDoSlot(slot)}.`);
    });
    it('a nota do vendedor leva o link', () => {
        const nota = montarNota({ nome: 'Ana', reuniaoAgendada: { label: 'segunda 10h', meetLink: LINK } }, '5584999', { departamento: 'Comercial' });
        expect(nota).toContain(`Link do Meet: ${LINK}`);
    });
});

describe('e-mail do lead (CA-003)', () => {
    it('acha o e-mail no meio do texto', () => {
        expect(c.extrairEmail('claro, é Joao.Silva@Empresa.com.br.')).toBe('joao.silva@empresa.com.br');
        expect(c.extrairEmail('meu email: ana+lead@gmail.com obrigado')).toBe('ana+lead@gmail.com');
    });
    it('sem e-mail, null', () => {
        expect(c.extrairEmail('pode mandar no whatsapp mesmo')).toBe(null);
        expect(c.extrairEmail('joao@')).toBe(null);
    });
    it('confirma o envio citando o e-mail', () => {
        expect(c.conviteEnviado('ana@gmail.com')).toMatch(/ana@gmail\.com/);
    });
});

describe('adapter do Google Agenda (CA-004, CA-005, CA-006)', () => {
    const body = { summary: 'Reunião', start: {}, end: {} };

    it('cria o evento com a sala do Meet e devolve o link', async () => {
        const cal = { events: { insert: vi.fn().mockResolvedValue({ data: { id: 'e1', hangoutLink: LINK } }) } };
        const r = await criarReuniaoComMeet({ cal, gerarId: () => 'req-1' }).criar({ calendarId: 'c', requestBody: body });
        expect(r).toMatchObject({ id: 'e1', meetLink: LINK });
        const pedido = cal.events.insert.mock.calls[0][0];
        expect(pedido.conferenceDataVersion).toBe(1);
        expect(pedido.requestBody.conferenceData.createRequest).toEqual({ requestId: 'req-1', conferenceSolutionKey: { type: 'hangoutsMeet' } });
    });

    it('sala pendente: rele o evento uma vez', async () => {
        const cal = { events: {
            insert: vi.fn().mockResolvedValue({ data: { id: 'e1', conferenceData: { createRequest: { status: { statusCode: 'pending' } } } } }),
            get: vi.fn().mockResolvedValue({ data: { id: 'e1', conferenceData: { entryPoints: [{ entryPointType: 'video', uri: LINK }] } } })
        } };
        const r = await criarReuniaoComMeet({ cal, gerarId: () => 'x', esperar: async () => {} }).criar({ calendarId: 'c', requestBody: body });
        expect(r.meetLink).toBe(LINK);
    });

    it('Google recusa a sala: cria o evento sem ela, sem derrubar o agendamento', async () => {
        const insert = vi.fn().mockRejectedValueOnce(new Error('Invalid conference type value')).mockResolvedValueOnce({ data: { id: 'e2' } });
        const aviso = vi.fn();
        const r = await criarReuniaoComMeet({ cal: { events: { insert } }, gerarId: () => 'x', aviso }).criar({ calendarId: 'c', requestBody: body });
        expect(r).toMatchObject({ id: 'e2', meetLink: null });
        expect(insert.mock.calls[1][0].requestBody.conferenceData).toBeUndefined();
        expect(aviso).toHaveBeenCalled();
    });

    it('com o Meet desligado, nem pede a sala', async () => {
        const insert = vi.fn().mockResolvedValue({ data: { id: 'e3' } });
        await criarReuniaoComMeet({ cal: { events: { insert } }, gerarId: () => 'x' }).criar({ calendarId: 'c', requestBody: body, comMeet: false });
        expect(insert.mock.calls[0][0].conferenceDataVersion).toBeUndefined();
    });

    it('convidar poe o e-mail no evento e pede ao Google para enviar o convite', async () => {
        const cal = { events: {
            get: vi.fn().mockResolvedValue({ data: { attendees: [{ email: 'time@chatclean.com' }] } }),
            patch: vi.fn().mockResolvedValue({ data: { hangoutLink: LINK } })
        } };
        const r = await criarReuniaoComMeet({ cal, gerarId: () => 'x' }).convidar({ calendarId: 'c', eventId: 'e1', email: 'ana@gmail.com' });
        const pedido = cal.events.patch.mock.calls[0][0];
        expect(pedido.sendUpdates).toBe('all');
        expect(pedido.requestBody.attendees).toEqual([{ email: 'time@chatclean.com' }, { email: 'ana@gmail.com' }]);
        expect(r.meetLink).toBe(LINK);
    });

    it('linkDoEvento le hangoutLink ou o ponto de video', () => {
        expect(linkDoEvento({ hangoutLink: LINK })).toBe(LINK);
        expect(linkDoEvento({ conferenceData: { entryPoints: [{ entryPointType: 'phone', uri: 'tel:1' }] } })).toBe(null);
        expect(linkDoEvento(null)).toBe(null);
    });
});
