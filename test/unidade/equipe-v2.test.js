// Spec 0016: vendedor da vez, dono e repasse no ChatClean V2.
import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { criarEquipeV2 } = require('../../src/application/atendimento/equipeV2.js');
const { criarClienteV2 } = require('../../src/infrastructure/chatclean/v2/clienteV2.js');
const { criarBuscaDeVendedor } = require('../../src/infrastructure/supabase/rodizio.js');
const store = require('../../store.js');

const destino = { accountId: 56972, conversationId: 42 };
const VENDEDORES = [
    { id: 13, nome: 'Roni' },
    { id: 14, nome: 'Lucas' }
];

function montar({ situacao = { pendente: true, aberta: false }, buscarVendedor = async () => 14, falhas = {} } = {}) {
    const passos = [];
    const passo =
        (nome) =>
        async (...args) => {
            if (falhas[nome]) throw new Error(nome);
            passos.push([nome, ...args.slice(1)]);
        };
    const cliente = {
        situacao: async () => situacao,
        enviarNota: passo('nota'),
        atribuir: passo('dono'),
        passarParaEquipe: passo('abrir')
    };
    const equipe = criarEquipeV2({
        cliente,
        vendedores: VENDEDORES,
        timeSuporte: 2,
        buscarVendedor,
        proximoContador: async () => 0
    });
    return { passos, falhas, equipe };
}

describe('equipe no V2', () => {
    it('repasse: nota, dono e só depois a conversa aberta', async () => {
        const { equipe, passos } = montar();
        const lead = { formulario: { caminho: 'completo' } };
        expect(await equipe.repassar({ destino, lead, chatId: '5584', nota: 'RESUMO' })).toBe(true);
        expect(passos).toEqual([['nota', 'RESUMO'], ['dono', { usuario: 14 }], ['abrir']]);
        expect(lead.vendedorAtribuido).toMatchObject({ id: 14, nome: 'Lucas' });
    });

    it('usa no banco os mesmos nomes de rodízio da lp-forms-crm', async () => {
        const buscarVendedor = vi.fn().mockResolvedValue(13);
        const { equipe } = montar({ buscarVendedor });
        await equipe.vendedorDoLead({ formulario: { caminho: 'completo' } }, '5584');
        await equipe.vendedorDoLead({ formulario: { caminho: 'parcial' } }, '5584');
        await equipe.vendedorDoLead({}, '5584');
        expect(buscarVendedor.mock.calls.map((c) => c[2])).toEqual(['completo', 'parcial', 'sem-formulario']);
    });

    it('banco fora: rodízio local', async () => {
        const { equipe } = montar({ buscarVendedor: async () => null });
        expect(await equipe.vendedorDoLead({}, '5584')).toMatchObject({ id: 13 });
    });

    it('cliente atual vai para o time do Suporte, sem vendedor', async () => {
        const { equipe, passos } = montar();
        await equipe.repassar({ destino, lead: {}, chatId: '5584', nota: 'N', suporte: true });
        expect(passos).toEqual([['nota', 'N'], ['dono', { time: 2 }], ['abrir']]);
    });

    it('conversa que a equipe já abriu recebe só a nota', async () => {
        const { equipe, passos } = montar({ situacao: { pendente: false, aberta: true } });
        expect(await equipe.repassar({ destino, lead: {}, chatId: '5584', nota: 'N' })).toBe(true);
        expect(passos).toEqual([['nota', 'N']]);
    });

    it('conversa resolvida não recebe nada', async () => {
        const { equipe, passos } = montar({ situacao: { pendente: false, aberta: false } });
        expect(await equipe.repassar({ destino, lead: {}, chatId: '5584', nota: 'N' })).toBe(true);
        expect(passos).toEqual([]);
    });

    it('sem conseguir o dono, abre assim mesmo', async () => {
        const { equipe, passos } = montar({ falhas: { dono: true } });
        expect(await equipe.repassar({ destino, lead: {}, chatId: '5584', nota: 'N' })).toBe(true);
        expect(passos).toEqual([['nota', 'N'], ['abrir']]);
    });

    it('falhou ao abrir: tenta de novo sem repetir a nota', async () => {
        const falhas = { abrir: true };
        const { equipe, passos } = montar({ falhas });
        const lead = {};
        expect(await equipe.repassar({ destino, lead, chatId: '5584', nota: 'N' })).toBe(false);
        falhas.abrir = false;
        expect(await equipe.repassar({ destino, lead, chatId: '5584', nota: 'N' })).toBe(true);
        expect(passos.filter(([p]) => p === 'nota')).toHaveLength(1);
    });
});

describe('clienteV2 com o token de usuário', () => {
    const novo = (dados = {}) => {
        const http = {
            post: vi.fn().mockResolvedValue({ data: dados }),
            get: vi.fn().mockResolvedValue({ data: dados })
        };
        const cliente = criarClienteV2({ baseUrl: 'https://x', token: 'robo', tokenUsuario: 'adm', inboxId: 76, http });
        return { http, cliente };
    };
    const token = (chamada) => chamada.at(-1).headers.api_access_token;

    it('dono e oportunidade saem com o token do usuário; mensagem, com o do robô', async () => {
        const { http, cliente } = novo({ id: 9 });
        await cliente.atribuir(destino, { usuario: 13 });
        await cliente.criarOportunidade(destino, {
            etapa: 63,
            contato: 5,
            titulo: 'Ana',
            valor: 1,
            data: '2026-12-29',
            responsavel: 13
        });
        await cliente.enviarMensagem(destino, 'oi');
        expect(http.post.mock.calls.map(token)).toEqual(['adm', 'adm', 'robo']);
        expect(http.post.mock.calls[0].slice(0, 2)).toEqual([
            'https://x/api/v1/accounts/56972/conversations/42/assignments',
            { assignee_id: 13 }
        ]);
        expect(http.post.mock.calls[1].slice(0, 2)).toEqual([
            'https://x/api/v1/accounts/56972/crm/deals',
            {
                deal: {
                    stage_id: 63,
                    contact_id: 5,
                    title: 'Ana',
                    value: 1,
                    expected_close_date: '2026-12-29',
                    assignee_id: 13
                }
            }
        ]);
    });

    it('mensagens enviadas: só as públicas nossas', async () => {
        const { cliente } = novo({
            payload: [
                { message_type: 1, private: true, content: 'nota' },
                { message_type: 1, private: false, content: 'Olá Ana' },
                { message_type: 0, private: false, content: 'oi' },
                { message_type: 2, private: false, content: 'atividade' }
            ]
        });
        expect(await cliente.mensagensEnviadas(destino)).toEqual(['Olá Ana']);
    });

    it('janela de 24h fechada aparece na situação', async () => {
        const { cliente } = novo({ inbox_id: 76, status: 'pending', can_reply: false, meta: {} });
        expect(await cliente.situacao(destino)).toEqual({ pendente: true, aberta: false, podeResponder: false });
    });
});

describe('apoio', () => {
    it('vendedor do banco: devolve o id; erro vira null', async () => {
        const ok = criarBuscaDeVendedor({ url: 'https://s', chave: 'k', fetchFn: async () => new Response('14') });
        const erro = criarBuscaDeVendedor({
            url: 'https://s',
            chave: 'k',
            fetchFn: async () => new Response('', { status: 500 })
        });
        expect(await ok('5584', [13, 14], 'completo')).toBe(14);
        expect(await erro('5584', [13, 14], 'completo')).toBeNull();
    });

    it('varredura separa os números da beta das conversas do V2', async () => {
        await store.saveLead('5584', {});
        await store.saveLead('v2:56972:42', {});
        expect(await store.scanLeadIds()).toEqual(['5584']);
        expect(await store.scanLeadIds({ v2: true })).toEqual(['v2:56972:42']);
    });
});
