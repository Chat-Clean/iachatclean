// Spec 0008: plantao da LP. Fora do horario do Comercial a IA atende o lead do
// formulario da LP; no horario, os vendedores. O organico nao muda.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
    criarPlantao, ehLeadDeFormulario, plantaoAberto, ultimasFalasDoLead, textoDoLembrete, minutosDoDia, MAX_LEMBRETES
} = require('../../src/domain/atendimento/PlantaoDaLP.js');
const { montarNota } = require('../../src/domain/atendimento/NotaDoVendedor.js');
const { promptResumoDoPlantao } = require('../../prompts.js');
const { lerFormulario } = require('../../src/domain/atendimento/LeadDoFormulario.js');

// Hora de Natal-RN (UTC-3) -> instante.
const natal = (iso) => Date.parse(iso + ':00-03:00');

// 07/12/2026 e segunda; 11/12 sexta; 12/12 sabado; 14/12 segunda; 25/12 (Natal) sexta.
const FERIADOS = new Set(['2026-12-25']);
const plantao = criarPlantao({ feriado: (iso) => FERIADOS.has(iso) });

const formLP = (quando, caminho = 'completo') => ({ caminho, fonte: 'lp', quando, origem: 'LP principal (diagnóstico)' });
const leadLP = (extra = {}) => ({ conversationHistory: [], formulario: formLP('2026-12-11T22:30:00+00:00'), ...extra });

describe('horario do Comercial', () => {
    it('CA-001: atende de segunda a sexta das 8h46 as 18h00; fora disso e plantao', () => {
        expect(plantao.comercialAtende(natal('2026-12-11T08:46'))).toBe(true);
        expect(plantao.comercialAtende(natal('2026-12-11T18:00'))).toBe(true);
        expect(plantao.comercialAtende(natal('2026-12-11T18:01'))).toBe(false);
        expect(plantao.comercialAtende(natal('2026-12-14T08:45'))).toBe(false);
        expect(plantao.comercialAtende(natal('2026-12-12T11:00'))).toBe(false); // sabado
        expect(plantao.comercialAtende(natal('2026-12-13T11:00'))).toBe(false); // domingo
        expect(plantao.comercialAtende(natal('2026-12-25T11:00'))).toBe(false); // feriado
    });

    it('CA-001: PLANTAO_ABRE e PLANTAO_FECHA mudam os limites; valor invalido fica com o padrao', () => {
        const outro = criarPlantao({ abre: '09:00', fecha: '17:30' });
        expect(outro.comercialAtende(natal('2026-12-11T08:50'))).toBe(false);
        expect(outro.comercialAtende(natal('2026-12-11T17:31'))).toBe(false);
        expect(minutosDoDia('25:00', 526)).toBe(526);
        expect(minutosDoDia('8:46', 0)).toBe(526);
        expect(minutosDoDia('', 1080)).toBe(1080);
    });

    it('CA-002: o plantao comeca no ultimo fechamento, as 18h01 de um dia util', () => {
        expect(plantao.inicioDoPlantao(natal('2026-12-11T23:00'))).toBe(natal('2026-12-11T18:01'));
        expect(plantao.inicioDoPlantao(natal('2026-12-12T10:00'))).toBe(natal('2026-12-11T18:01')); // sabado
        expect(plantao.inicioDoPlantao(natal('2026-12-14T08:00'))).toBe(natal('2026-12-11T18:01')); // segunda cedo
        expect(plantao.inicioDoPlantao(natal('2026-12-08T07:00'))).toBe(natal('2026-12-07T18:01')); // terca cedo
    });

    it('CA-003: a proxima abertura e as 8h46 do proximo dia util, pulando fim de semana e feriado', () => {
        expect(plantao.proximaAbertura(natal('2026-12-11T19:00'))).toBe(natal('2026-12-14T08:46'));
        expect(plantao.proximaAbertura(natal('2026-12-08T07:00'))).toBe(natal('2026-12-08T08:46'));
        expect(plantao.proximaAbertura(natal('2026-12-24T19:00'))).toBe(natal('2026-12-28T08:46')); // 25 e feriado
    });
});

describe('quem fala com o lead', () => {
    const noite = natal('2026-12-11T20:00');
    const tarde = natal('2026-12-11T15:00');

    it('CA-004: organico atende sem dono e fica calado com dono, a qualquer hora', () => {
        const organico = { conversationHistory: [], formulario: { caminho: 'sem_info' } };
        expect(plantao.decidir({ lead: organico, ticketUserId: null, agora: tarde })).toMatchObject({ acao: 'atender', plantao: false });
        expect(plantao.decidir({ lead: organico, ticketUserId: null, agora: noite })).toMatchObject({ acao: 'atender', plantao: false });
        expect(plantao.decidir({ lead: organico, ticketUserId: 497, agora: noite })).toMatchObject({ acao: 'silencio', motivo: 'ticket-assumido' });
    });

    it('CA-004: formulario da Meta segue como o organico', () => {
        const meta = { conversationHistory: [], formulario: { caminho: 'completo', fonte: 'meta', quando: '2026-12-11T22:30:00+00:00' } };
        expect(ehLeadDeFormulario(meta)).toBe(false);
        expect(plantao.decidir({ lead: meta, ticketUserId: null, agora: tarde })).toMatchObject({ acao: 'atender', plantao: false });
    });

    it('CA-005: lead da LP no horario do Comercial fica calado, com ou sem dono', () => {
        expect(plantao.decidir({ lead: leadLP(), ticketUserId: null, agora: tarde })).toMatchObject({ acao: 'silencio', motivo: 'lp-no-horario' });
        expect(plantao.decidir({ lead: leadLP(), ticketUserId: 528, agora: tarde })).toMatchObject({ acao: 'silencio', motivo: 'lp-no-horario' });
        expect(ehLeadDeFormulario(leadLP({ formulario: formLP(null, 'parcial') }))).toBe(true);
    });

    it('CA-006: lead da LP no plantao, sem dono, abre o plantao', () => {
        const d = plantao.decidir({ lead: leadLP(), ticketUserId: null, agora: noite });
        expect(d).toMatchObject({ acao: 'atender', plantao: true, novo: { desde: noite, dono: null, viuSemDono: true } });
    });

    it('CA-007: com dono e formulario deste plantao a IA atende e guarda o dono', () => {
        // Formulario as 19h30 de sexta: o ClickMetrics ja deu o ticket ao Roni.
        const lead = leadLP({ formulario: formLP('2026-12-11T22:30:00+00:00') });
        const d = plantao.decidir({ lead, ticketUserId: 497, agora: noite });
        expect(d).toMatchObject({ acao: 'atender', plantao: true, novo: { dono: '497', viuSemDono: false } });
    });

    it('CA-007: com dono e formulario de antes do plantao fica com o vendedor', () => {
        const lead = leadLP({ formulario: formLP('2026-12-11T14:00:00+00:00') }); // 11h de sexta
        expect(plantao.decidir({ lead, ticketUserId: 497, agora: noite })).toMatchObject({ acao: 'silencio', motivo: 'lp-com-vendedor' });
        const semQuando = leadLP({ formulario: formLP(null) });
        expect(plantao.decidir({ lead: semQuando, ticketUserId: 497, agora: noite })).toMatchObject({ acao: 'silencio', motivo: 'lp-com-vendedor' });
    });

    it('CA-007: no mesmo plantao, com o mesmo dono, segue atendendo', () => {
        const lead = leadLP({ plantao: { desde: natal('2026-12-11T19:40'), dono: '497', viuSemDono: false } });
        expect(plantao.decidir({ lead, ticketUserId: 497, agora: noite })).toMatchObject({ acao: 'atender', plantao: true });
        expect(plantao.decidir({ lead, ticketUserId: 497, agora: noite }).novo).toBeUndefined();
    });

    it('CA-008: dono diferente do guardado: humano assumiu, a IA para', () => {
        const lead = leadLP({ plantao: { desde: natal('2026-12-11T19:40'), dono: '497', viuSemDono: false } });
        expect(plantao.decidir({ lead, ticketUserId: 528, agora: noite })).toMatchObject({ acao: 'silencio', motivo: 'humano-assumiu', encerrar: true });
    });

    it('CA-008: dono que aparece depois de a IA ver o ticket sem dono: humano assumiu', () => {
        const lead = leadLP({ plantao: { desde: natal('2026-12-11T19:40'), dono: null, viuSemDono: true } });
        expect(plantao.decidir({ lead, ticketUserId: null, agora: noite })).toMatchObject({ acao: 'atender', plantao: true });
        expect(plantao.decidir({ lead, ticketUserId: 528, agora: noite })).toMatchObject({ acao: 'silencio', encerrar: true });
    });

    it('CA-008: plantao encerrado por humano continua calado', () => {
        const lead = leadLP({ plantao: { desde: natal('2026-12-11T19:40'), dono: '497', encerradoEm: natal('2026-12-11T19:50') } });
        expect(plantao.decidir({ lead, ticketUserId: null, agora: noite })).toMatchObject({ acao: 'silencio', motivo: 'humano-assumiu' });
        expect(plantaoAberto(lead)).toBe(false);
    });

    it('CA-009: ja repassado com dono fica com o vendedor; sem dono abre plantao novo', () => {
        const lead = leadLP({ plantao: { desde: natal('2026-12-10T19:00'), dono: null, repassadoEm: natal('2026-12-11T08:46') } });
        expect(plantao.decidir({ lead, ticketUserId: 497, agora: noite })).toMatchObject({ acao: 'silencio', motivo: 'com-o-vendedor' });
        expect(plantao.decidir({ lead, ticketUserId: null, agora: noite })).toMatchObject({ acao: 'atender', novo: { desde: noite } });
        expect(plantaoAberto(lead)).toBe(false);
    });

    it('CA-009: plantao de antes que nao foi repassado e tratado como novo', () => {
        const lead = leadLP({ plantao: { desde: natal('2026-12-09T20:00'), dono: null, viuSemDono: true } });
        expect(plantao.decidir({ lead, ticketUserId: null, agora: noite })).toMatchObject({ acao: 'atender', novo: { desde: noite } });
    });
});

describe('janela de 24h', () => {
    it('CA-010: sexta a noite, a janela fecharia no sabado: lembra 22h depois da ultima fala do lead', () => {
        const fala = natal('2026-12-11T19:00');
        expect(plantao.lembreteDaJanelaEm({ ultimaFalaDoLeadEm: fala, agora: fala })).toBe(natal('2026-12-12T17:00'));
    });

    it('CA-010: a janela fecha depois da abertura: nao precisa lembrar', () => {
        const fala = natal('2026-12-08T19:00'); // terca: fecha quarta 19h, abre quarta 8h46
        expect(plantao.lembreteDaJanelaEm({ ultimaFalaDoLeadEm: fala, agora: fala })).toBeNull();
    });

    it('CA-010: nunca entre 21h e 8h; cai para as 20h30', () => {
        const tarde = natal('2026-12-11T23:30'); // +22h = sabado 21h30
        expect(plantao.lembreteDaJanelaEm({ ultimaFalaDoLeadEm: tarde, agora: tarde })).toBe(natal('2026-12-12T20:30'));
        const madrugada = natal('2026-12-12T08:00'); // +22h = domingo 6h -> sabado 20h30
        expect(plantao.lembreteDaJanelaEm({ ultimaFalaDoLeadEm: madrugada, agora: madrugada })).toBe(natal('2026-12-12T20:30'));
    });

    it('CA-010: sem fala do lead nao ha lembrete; no maximo 3 por plantao', () => {
        expect(plantao.lembreteDaJanelaEm({ ultimaFalaDoLeadEm: null, agora: Date.now() })).toBeNull();
        expect(MAX_LEMBRETES).toBe(3);
    });

    it('CA-010: o lembrete termina em pergunta e diz quando o especialista chama', () => {
        const semHorario = textoDoLembrete({}, 'na segunda-feira às 9h');
        const comHorario = textoDoLembrete({ horarioPreferido: 'de manhã' }, 'na segunda-feira às 9h');
        for (const t of [semHorario, comHorario]) {
            expect(t.trim().endsWith('?')).toBe(true);
            expect(t).toContain('na segunda-feira às 9h');
        }
        expect(semHorario).not.toBe(comHorario);
    });
});

describe('formulario', () => {
    it('CA-012: guarda quando o lead preencheu e de onde veio', () => {
        const lp = lerFormulario({ fonte: 'lp', funil: 'chatclean_lp_quiz', completo: false, quando: '2026-12-11T22:30:00.123+00:00' });
        expect(lp).toMatchObject({ caminho: 'parcial', fonte: 'lp', quando: '2026-12-11T22:30:00.123+00:00' });
        const meta = lerFormulario({ fonte: 'meta', completo: true, quando: '2026-12-11T22:30:00+00:00' });
        expect(meta).toMatchObject({ caminho: 'completo', fonte: 'meta', quando: '2026-12-11T22:30:00+00:00' });
        expect(lerFormulario({ fonte: 'lp', completo: true }).quando).toBeNull();
    });
});

describe('nota da abertura', () => {
    it('CA-013: a nota traz o resumo da conversa e a marca do plantao', () => {
        const nota = montarNota(
            { nome: 'Erika', empresa: 'Clínica Sorriso', dor: 'demora pra responder', formulario: formLP('2026-12-11T22:30:00+00:00') },
            '5584999990000',
            { departamento: 'Comercial', tagExtra: 'ATENDIDO PELA IA FORA DO HORÁRIO', resumoDaConversa: '- Quer responder mais rapido\n- Pediu preco' }
        );
        expect(nota).toContain('[ATENDIDO PELA IA FORA DO HORÁRIO]');
        expect(nota).toContain('Resumo da conversa com a IA (fora do horário):');
        expect(nota).toContain('- Pediu preco');
        expect(nota.indexOf('Resumo da conversa')).toBeLessThan(nota.indexOf('Transferir para o departamento'));
    });

    it('CA-013: sem resumo a nota fica como antes', () => {
        const nota = montarNota({ nome: 'Erika' }, '5584999990000', { departamento: 'Comercial' });
        expect(nota).not.toContain('Resumo da conversa');
    });

    it('CA-013: o resumo e pedido so com a conversa, e o fallback sao as ultimas falas do lead', () => {
        const historico = [
            { role: 'assistant', content: 'Oi! Vi seu formulário.' },
            { role: 'user', content: 'Quero <b>automatizar</b>' },
            { role: 'user', content: 'Tenho 3 atendentes' },
            { role: 'assistant', content: 'Entendi.' },
            { role: 'user', content: 'Quanto custa?' },
            { role: 'user', content: 'E tem teste?' }
        ];
        const prompt = promptResumoDoPlantao({ historico });
        expect(prompt).toContain('Lead: Tenho 3 atendentes');
        expect(prompt).toContain('IA: Entendi.');
        expect(prompt).not.toContain('<b>');
        expect(prompt).toMatch(/Não invente/);
        expect(ultimasFalasDoLead(historico)).toEqual(['- "Tenho 3 atendentes"', '- "Quanto custa?"', '- "E tem teste?"']);
        expect(ultimasFalasDoLead([])).toEqual([]);
    });
});
