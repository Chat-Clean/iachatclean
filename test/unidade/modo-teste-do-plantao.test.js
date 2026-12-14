// Spec 0010: modo teste do plantao. Para o numero de teste o Comercial nunca
// esta atendendo; o resto do relogio segue o real.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { criarPlantao } = require('../../src/domain/atendimento/PlantaoDaLP.js');
const { proximoExpedienteDepoisDoFechamento } = require('../../horario.js');

const natal = (iso) => Date.parse(iso + ':00-03:00');
const real = criarPlantao();
const teste = criarPlantao({ sempreForaDoHorario: true });

describe('relogio de teste', () => {
    it('CA-001: o Comercial nunca esta atendendo; inicio e abertura sao os reais', () => {
        for (const t of ['2026-12-14T10:00', '2026-12-14T08:46', '2026-12-11T18:00']) {
            expect(real.comercialAtende(natal(t))).toBe(true);
            expect(teste.comercialAtende(natal(t))).toBe(false);
        }
        const agora = natal('2026-12-14T15:00');
        expect(teste.inicioDoPlantao(agora)).toBe(real.inicioDoPlantao(agora));
        expect(teste.proximaAbertura(agora)).toBe(real.proximaAbertura(agora));
    });

    it('CA-002: lead da LP e atendido em pleno horario do Comercial', () => {
        const agora = natal('2026-12-14T15:00'); // segunda a tarde
        const lead = { conversationHistory: [], formulario: { caminho: 'completo', fonte: 'lp', quando: new Date(agora - 5 * 60 * 1000).toISOString() } };
        expect(real.decidir({ lead, ticketUserId: 497, agora })).toMatchObject({ acao: 'silencio', motivo: 'lp-no-horario' });
        expect(teste.decidir({ lead, ticketUserId: null, agora })).toMatchObject({ acao: 'atender', plantao: true });
        expect(teste.decidir({ lead, ticketUserId: 497, agora })).toMatchObject({ acao: 'atender', novo: { dono: '497' } });
    });
});

describe('expediente do numero de teste', () => {
    it('CA-003: diz quando o time volta como se ja tivesse fechado hoje', () => {
        expect(proximoExpedienteDepoisDoFechamento(new Date('2026-12-08T10:00:00-03:00'))).toBe('amanhã às 9h'); // terca
        expect(proximoExpedienteDepoisDoFechamento(new Date('2026-12-11T15:00:00-03:00'))).toBe('na segunda-feira às 9h'); // sexta
        expect(proximoExpedienteDepoisDoFechamento(new Date('2026-12-24T10:00:00-03:00'))).toBe('na segunda-feira às 9h'); // vespera do Natal
    });
});
