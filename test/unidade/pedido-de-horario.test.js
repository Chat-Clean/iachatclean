// Spec 0014: o lead pede um dia ou hora fora da oferta ("segunda as 10h").
// A IA olha a agenda daquele dia e, sem horario, explica o motivo: fim de
// semana, feriado (com o nome) ou fora da janela de reunioes.
import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

let oferta;
let pedidoDeHorario;
let nomeDoFeriado;
let minutosDoDia;
beforeAll(() => {
    process.env.AGENDA_INICIO = '10:00';
    process.env.AGENDA_FIM = '17:20';
    process.env.REUNIAO_DURACAO_MIN = '40';
    process.env.ALMOCO_INICIO = '12:30';
    process.env.ALMOCO_FIM = '13:30';
    delete process.env.FERIADOS;
    oferta = require('../../src/domain/agendamento/OfertaDeHorarios.js');
    pedidoDeHorario = require('../../src/domain/agendamento/PedidoDeHorario.js');
    ({ nomeDoFeriado } = require('../../horario.js'));
    ({ minutosDoDia } = require('../../calendar.js'));
});

const natal = (iso) => new Date(iso + ':00-03:00');
// Segunda-feira, 21/12/2026, 15h em Natal.
const AGORA = natal('2026-12-21T15:00');
const slot = (iso) => ({
    start: natal(iso).toISOString(),
    end: new Date(natal(iso).getTime() + 40 * 60000).toISOString()
});
const regras = () => ({ nomeDoFeriado, minutosDoDia: minutosDoDia() });

describe('dia pedido pelo lead', () => {
    it('CA-001: "segunda-feira de 10 horas" vira segunda as 10h, mesmo sem segunda na oferta', () => {
        const p = oferta.pedidoDoTexto('Segunda-feira de 10 horas eu quero ver a possibilidade');
        expect(p.dia).toEqual({ semana: 'segunda' });
        expect(p.hora).toEqual({ h: 10, min: null });
    });

    it('CA-002: "a segunda" sozinha continua sendo a segunda opcao, nao o dia', () => {
        expect(oferta.pedidoDoTexto('a segunda')).toBeNull();
    });

    it('CA-003: sabado, domingo e datas sao entendidos', () => {
        expect(oferta.pedidoDoTexto('sábado às 9').dia).toEqual({ semana: 'sabado' });
        expect(oferta.pedidoDoTexto('pode ser domingo?').dia).toEqual({ semana: 'domingo' });
        expect(oferta.pedidoDoTexto('dia 28 às 14h').dia).toEqual({ data: { d: 28, m: null } });
        expect(oferta.pedidoDoTexto('25/12 de manhã').dia).toEqual({ data: { d: 25, m: 12 } });
    });

    it('CA-004: o dia vira a data da proxima ocorrencia', () => {
        expect(pedidoDeHorario.dataDoPedido({ semana: 'segunda' }, AGORA)).toBe('2026-12-28');
        expect(pedidoDeHorario.dataDoPedido({ semana: 'sexta' }, AGORA)).toBe('2026-12-25');
        expect(pedidoDeHorario.dataDoPedido({ relativo: 1 }, AGORA)).toBe('2026-12-22');
        expect(pedidoDeHorario.dataDoPedido({ data: { d: 5, m: null } }, AGORA)).toBe('2027-01-05');
        expect(pedidoDeHorario.dataDoPedido({ data: { d: 10, m: 1 } }, AGORA)).toBe('2027-01-10');
    });

    it('CA-005: fora da oferta, a escolha vira pedido quando a extracao confirma', () => {
        const oferecidos = [slot('2026-12-22T10:00'), slot('2026-12-22T14:00')];
        const texto = 'Na verdade eu queria ver segunda-feira às 10 horas, é possível fazer nesse dia com vocês?';
        const r = oferta.interpretarEscolha(texto, oferecidos, { horarioPreferido: 'segunda às 10h' }, AGORA);
        expect(r.pedido.dia).toEqual({ semana: 'segunda' });
        expect(r.pedido.hora).toEqual({ h: 10, min: null });
    });
});

describe('motivo sem horario', () => {
    it('CA-006: fim de semana explica que nao ha reunioes no sabado e domingo', () => {
        const ymd = '2026-12-26';
        const motivo = pedidoDeHorario.motivoSemHorario({ ymd, hora: null }, regras());
        expect(motivo).toEqual({ tipo: 'fim-de-semana' });
        const texto = pedidoDeHorario.textoDoMotivo(motivo, { ymd, hora: null }, minutosDoDia(), AGORA);
        expect(texto).toContain('No sábado (26/12)');
        expect(texto).toContain('de segunda a sexta, entre 10h e 16h40');
    });

    it('CA-007: feriado diz qual feriado', () => {
        const ymd = '2026-12-25';
        const motivo = pedidoDeHorario.motivoSemHorario({ ymd, hora: { h: 10, min: null } }, regras());
        expect(motivo).toEqual({ tipo: 'feriado', nome: 'Natal' });
        expect(pedidoDeHorario.textoDoMotivo(motivo, { ymd, hora: null }, minutosDoDia(), AGORA)).toBe(
            'O dia 25/12 é feriado de Natal, e o nosso time não atende nesse dia.'
        );
    });

    it('CA-008: feriado do env aceita nome e o formato antigo continua valendo', () => {
        const regrasDoEnv = {
            nomeDoFeriado: (ymd) => ({ '2027-02-09': 'Carnaval', '2027-02-10': '' })[ymd] ?? null,
            minutosDoDia: minutosDoDia()
        };
        expect(pedidoDeHorario.motivoSemHorario({ ymd: '2027-02-09', hora: null }, regrasDoEnv)).toEqual({
            tipo: 'feriado',
            nome: 'Carnaval'
        });
        const semNome = pedidoDeHorario.motivoSemHorario({ ymd: '2027-02-10', hora: null }, regrasDoEnv);
        expect(pedidoDeHorario.textoDoMotivo(semNome, { ymd: '2027-02-10', hora: null }, [], AGORA)).toBe(
            'O dia 10/02 é feriado, e o nosso time não atende nesse dia.'
        );
    });

    it('CA-009: hora antes ou depois da janela e fora do horario de reunioes', () => {
        const ymd = '2026-12-28';
        expect(pedidoDeHorario.motivoSemHorario({ ymd, hora: { h: 8, min: null } }, regras())).toEqual({
            tipo: 'fora-da-janela'
        });
        expect(pedidoDeHorario.motivoSemHorario({ ymd, hora: { h: 18, min: null } }, regras())).toEqual({
            tipo: 'fora-da-janela'
        });
        const texto = pedidoDeHorario.textoDoMotivo(
            { tipo: 'fora-da-janela' },
            { ymd, hora: { h: 8, min: null } },
            minutosDoDia(),
            AGORA
        );
        expect(texto).toBe(
            'Às 8h na segunda (28/12) fica fora do nosso horário de reuniões, que acontecem de segunda a sexta, entre 10h e 16h40.'
        );
    });

    it('CA-010: dia util com hora na janela nao tem motivo (16h vale pelo 16h40)', () => {
        expect(
            pedidoDeHorario.motivoSemHorario({ ymd: '2026-12-28', hora: { h: 10, min: null } }, regras())
        ).toBeNull();
        expect(
            pedidoDeHorario.motivoSemHorario({ ymd: '2026-12-28', hora: { h: 16, min: null } }, regras())
        ).toBeNull();
        expect(pedidoDeHorario.motivoSemHorario({ ymd: '2026-12-28', hora: null }, regras())).toBeNull();
    });
});

describe('opcoes do dia pedido', () => {
    it('CA-011: oferece ate quatro horarios espalhados pelo dia', () => {
        const livres = ['10:00', '10:40', '11:20', '12:00', '13:30', '14:10', '14:50', '15:30', '16:10'].map((h) =>
            slot(`2026-12-28T${h}`)
        );
        const escolhidos = pedidoDeHorario.escolherDoDia(livres);
        expect(escolhidos).toHaveLength(4);
        expect(escolhidos[0]).toBe(livres[0]);
        expect(escolhidos[3]).toBe(livres[8]);
        expect(pedidoDeHorario.textoOpcoesDoDia('2026-12-28', escolhidos, AGORA)).toBe(
            'Na segunda (28/12) tenho livre às 10h, 12h, 14h10 e 16h10. Qual fica melhor?'
        );
    });

    it('CA-012: hora ocupada e dia cheio tem texto proprio', () => {
        expect(pedidoDeHorario.textoOcupado({ ymd: '2026-12-28', hora: { h: 10, min: null } }, AGORA)).toBe(
            'Às 10h na segunda (28/12) já está ocupado.'
        );
        expect(pedidoDeHorario.textoDiaCheio('2026-12-22', AGORA)).toBe('Amanhã a agenda já está cheia.');
        const opcoes = [slot('2026-12-28T11:20'), slot('2026-12-28T14:10')];
        expect(pedidoDeHorario.textoOpcoesDoDia('2026-12-28', opcoes, AGORA, { diaJaCitado: true })).toBe(
            'Nesse dia tenho livre às 11h20 e 14h10. Qual fica melhor?'
        );
    });

    it('CA-013: o lead escolhe uma das opcoes do dia pela hora', () => {
        const opcoes = ['10:00', '11:20', '14:10', '16:10'].map((h) => slot(`2026-12-28T${h}`));
        expect(oferta.interpretarEscolha('14h10', opcoes, {}, AGORA)).toEqual({ indice: 2 });
        expect(oferta.interpretarEscolha('pode ser às 11h20', opcoes, {}, AGORA)).toEqual({ indice: 1 });
    });
});
