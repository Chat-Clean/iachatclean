// Spec 0011: a agenda pula os mesmos feriados do expediente, e o numero de
// teste procura horarios a partir do fim do expediente de hoje.
// Sem chamada ao Google: gerarCandidatos e pura, so o freebusy sai na rede.
import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

let cal;
let fimDoExpedienteDeHoje;
beforeAll(() => {
    // A janela e os feriados extras sao lidos no carregamento dos modulos.
    process.env.AGENDA_INICIO = '10:00';
    process.env.AGENDA_FIM = '17:20';
    process.env.REUNIAO_DURACAO_MIN = '40';
    process.env.ALMOCO_INICIO = '12:30';
    process.env.ALMOCO_FIM = '13:30';
    delete process.env.FERIADOS;
    cal = require('../../calendar.js');
    ({ fimDoExpedienteDeHoje } = require('../../horario.js'));
});

const TZ = 'America/Recife';
const natal = (iso) => new Date(iso + ':00-03:00');
const diaLocal = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const diasOferecidos = (slots) => [...new Set(slots.map((s) => diaLocal(s.start)))];

describe('feriado na agenda', () => {
    it('CA-001: nao oferece horario em feriado nacional fixo', () => {
        const natalDias = diasOferecidos(cal.gerarCandidatos({ dias: 5, aPartirDe: natal('2026-12-24T00:05') }));
        expect(natalDias).not.toContain('2026-12-25');
        const anoNovo = diasOferecidos(cal.gerarCandidatos({ dias: 5, aPartirDe: natal('2026-12-31T00:05') }));
        expect(anoNovo).not.toContain('2027-01-01');
    });

    it('CA-002: feriado nao conta como dia util', () => {
        const dias = diasOferecidos(cal.gerarCandidatos({ dias: 5, aPartirDe: natal('2026-12-21T00:05') }));
        expect(dias).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28']);
    });

    it('CA-003: vespera de Natal a noite, o primeiro horario e segunda as 10h', () => {
        const [primeiro] = cal.gerarCandidatos({ dias: 5, aPartirDe: natal('2026-12-24T20:00') });
        expect(primeiro.start.toISOString()).toBe(natal('2026-12-28T10:00').toISOString());
    });
});

describe('agenda do numero de teste', () => {
    it('CA-004: a partir do fim do expediente de hoje, comeca no proximo dia util', () => {
        const fim = fimDoExpedienteDeHoje(natal('2026-12-14T14:00'));
        expect(fim.toISOString()).toBe(natal('2026-12-14T18:00').toISOString());
        // 23h30 de Natal ainda e o dia 14 la, mesmo ja sendo dia 15 em UTC.
        expect(fimDoExpedienteDeHoje(natal('2026-12-14T23:30')).toISOString()).toBe(fim.toISOString());

        const slots = cal.gerarCandidatos({ dias: 5, aPartirDe: fim });
        expect(diasOferecidos(slots)).not.toContain('2026-12-14');
        expect(slots[0].start.toISOString()).toBe(natal('2026-12-15T10:00').toISOString());

        // Sexta: o proximo dia util e segunda.
        const sexta = cal.gerarCandidatos({ dias: 5, aPartirDe: fimDoExpedienteDeHoje(natal('2026-12-11T15:00')) });
        expect(sexta[0].start.toISOString()).toBe(natal('2026-12-14T10:00').toISOString());
    });
});
