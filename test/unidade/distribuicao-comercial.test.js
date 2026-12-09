import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const d = require('../../src/domain/atendimento/DistribuicaoComercial.js');
const { urlDeUsuarios, criarListaDeUsuarios } = require('../../src/infrastructure/chatclean/usuarios.js');
const { criarDistribuidor } = require('../../src/application/atendimento/distribuirAtendimento.js');

// Spec 0006. Usuarios no formato da rota de listar atendentes da ChatClean
// (ja filtrada pelo tenant do token).
const USUARIOS = [
    { id: 11, name: 'Roni Silva', isActive: true },
    { id: 12, name: 'Lucas Souza', isActive: true },
    { id: 13, name: 'Ana', isActive: true }
];
const CONFIG = d.lerVendedores('11:Roni,12:Lucas');

describe('ler vendedores por ID (CA-002)', () => {
    it('ID com rotulo, na ordem, sem repetidos nem invalidos', () => {
        expect(d.lerVendedores(' 11:Roni, 12 : Lucas ,abc:X, 11:Outro, ,0:Zero ')).toEqual([
            { id: 11, nome: 'Roni' },
            { id: 12, nome: 'Lucas' }
        ]);
    });
    it('rotulo e opcional', () => {
        expect(d.lerVendedores('11,12')).toEqual([{ id: 11, nome: null }, { id: 12, nome: null }]);
    });
    it('vazio nao configura ninguem', () => {
        expect(d.lerVendedores('')).toEqual([]);
        expect(d.lerVendedores(undefined)).toEqual([]);
    });
});

describe('conferir na lista da ChatClean (CA-003, CA-004)', () => {
    it('ID ativo entra com o rotulo configurado', () => {
        expect(d.conferirVendedores(CONFIG, USUARIOS)).toEqual({
            vendedores: [{ id: 11, nome: 'Roni' }, { id: 12, nome: 'Lucas' }],
            ausentes: []
        });
    });
    it('sem rotulo usa o nome cadastrado', () => {
        expect(d.conferirVendedores(d.lerVendedores('12'), USUARIOS).vendedores).toEqual([{ id: 12, nome: 'Lucas Souza' }]);
    });
    it('ID fora da lista, inativo ou apagado sai do rodizio', () => {
        const lista = [{ id: 11, name: 'Roni', isActive: false }, { id: 12, name: 'Lucas', deletedAt: '2026-01-01' }];
        expect(d.conferirVendedores(CONFIG, lista)).toEqual({ vendedores: [], ausentes: [11, 12] });
        expect(d.conferirVendedores(CONFIG, [USUARIOS[0]]).ausentes).toEqual([12]);
    });
    it('a lista pode trazer o ID como texto', () => {
        expect(d.conferirVendedores(CONFIG, [{ id: '11', name: 'Roni' }]).vendedores).toEqual([{ id: 11, nome: 'Roni' }]);
    });
    it('sem lista (rota fora) confia nos IDs configurados', () => {
        expect(d.conferirVendedores(d.lerVendedores('11:Roni,12'), null).vendedores).toEqual([
            { id: 11, nome: 'Roni' },
            { id: 12, nome: 'usuario 12' }
        ]);
    });
});

describe('alternancia (CA-001)', () => {
    it('Roni, Lucas, Roni, Lucas...', () => {
        expect([0, 1, 2, 3, 4].map(n => d.escolherDaVez(CONFIG, n).nome)).toEqual(['Roni', 'Lucas', 'Roni', 'Lucas', 'Roni']);
    });
    it('sem vendedores, ninguem', () => {
        expect(d.escolherDaVez([], 0)).toBe(null);
    });
});

describe('rota de usuarios (CA-005, CA-006)', () => {
    const PUSH = 'https://betaapi.chatclean.com.br/v1/api/external/abc-123/?token=JWT.X';

    it('monta a URL a partir do CC_PUSH_URL', () => {
        expect(urlDeUsuarios(PUSH)).toBe('https://betaapi.chatclean.com.br/v1/api/external/users/abc-123/?token=JWT.X');
        expect(urlDeUsuarios('')).toBe(null);
        expect(urlDeUsuarios('https://host/qualquer')).toBe(null);
    });

    it('usa cache dentro do prazo e consulta de novo depois', async () => {
        let t = 0;
        const http = { get: vi.fn().mockResolvedValue({ data: USUARIOS }) };
        const l = criarListaDeUsuarios({ pushUrl: PUSH, http, ttlMs: 1000, agora: () => t });
        expect(await l.listar()).toEqual(USUARIOS);
        t = 500; await l.listar();
        expect(http.get).toHaveBeenCalledTimes(1);
        t = 1500; await l.listar();
        expect(http.get).toHaveBeenCalledTimes(2);
        expect(http.get.mock.calls[0][0]).toContain('/external/users/abc-123/');
    });

    it('aceita a lista dentro de data ou users', async () => {
        const http = { get: vi.fn().mockResolvedValue({ data: { users: USUARIOS } }) };
        expect(await criarListaDeUsuarios({ pushUrl: PUSH, http }).listar()).toEqual(USUARIOS);
    });

    it('rota fora: usa o ultimo cache; sem cache devolve null e nao lanca', async () => {
        let t = 0;
        const http = { get: vi.fn().mockResolvedValueOnce({ data: USUARIOS }).mockRejectedValue({ response: { status: 403 } }) };
        const aviso = vi.fn();
        const l = criarListaDeUsuarios({ pushUrl: PUSH, http, ttlMs: 10, agora: () => t, aviso });
        await l.listar();
        t = 100;
        expect(await l.listar()).toEqual(USUARIOS);
        expect(aviso.mock.calls[0][0]).toMatch(/HTTP 403.*guardada/);

        const semCache = criarListaDeUsuarios({ pushUrl: PUSH, http: { get: vi.fn().mockRejectedValue(new Error('x')) }, aviso });
        expect(await semCache.listar()).toBe(null);
    });

    it('sem URL valida nao consulta', async () => {
        const http = { get: vi.fn() };
        const l = criarListaDeUsuarios({ pushUrl: '', http });
        expect(l.configurado()).toBe(false);
        expect(await l.listar()).toBe(null);
        expect(http.get).not.toHaveBeenCalled();
    });
});

describe('distribuidor (CA-001, CA-003, CA-006, CA-007, CA-008)', () => {
    function montar(extra = {}) {
        let n = 0;
        return criarDistribuidor({
            vendedores: CONFIG,
            listarUsuarios: async () => USUARIOS,
            proximoContador: async () => n++,
            aviso: vi.fn(),
            ...extra
        });
    }

    it('cada lead novo vai para o proximo, em rodizio', async () => {
        const dist = montar();
        const nomes = [];
        for (let i = 0; i < 4; i++) nomes.push((await dist.escolher({}, `5584${i}`)).nome);
        expect(nomes).toEqual(['Roni', 'Lucas', 'Roni', 'Lucas']);
    });

    it('devolve o ID da ChatClean e grava o vendedor no lead', async () => {
        const lead = {};
        expect(await montar().escolher(lead, '5584999')).toMatchObject({ userId: 11, nome: 'Roni', grupo: 'sem formulario', vez: 1, repetido: false });
        expect(lead.vendedorAtribuido).toEqual({ id: 11, nome: 'Roni', grupo: 'sem formulario' });
    });

    it('lead ja atribuido mantem o vendedor e nao gasta a vez do rodizio', async () => {
        const proximoContador = vi.fn().mockResolvedValue(0);
        const lead = { vendedorAtribuido: { id: 12, nome: 'Lucas' } };
        expect(await montar({ proximoContador }).escolher(lead, '5584999')).toMatchObject({ userId: 12, nome: 'Lucas', repetido: true });
        expect(proximoContador).not.toHaveBeenCalled();
    });

    it('vendedor inativo sai e o outro recebe tudo; o aviso nao se repete', async () => {
        const aviso = vi.fn();
        const dist = montar({ aviso, listarUsuarios: async () => USUARIOS.filter(u => u.id !== 12) });
        expect((await dist.escolher({}, 'a')).nome).toBe('Roni');
        expect((await dist.escolher({}, 'b')).nome).toBe('Roni');
        expect(aviso.mock.calls.filter(c => /12 nao encontrado/.test(c[0]))).toHaveLength(1);
    });

    it('rota fora: distribui pelos IDs configurados', async () => {
        const dist = montar({ listarUsuarios: async () => null });
        expect(await dist.escolher({}, '5584999')).toMatchObject({ userId: 11, nome: 'Roni', repetido: false });
    });

    it('nenhum ativo: fila sem dono, sem lancar', async () => {
        const aviso = vi.fn();
        expect(await montar({ aviso, listarUsuarios: async () => [] }).escolher({}, 'x')).toBe(null);
        expect(aviso.mock.calls.some(c => /fila sem dono/.test(c[0]))).toBe(true);
    });

    it('erro inesperado nao derruba o repasse', async () => {
        expect(await montar({ listarUsuarios: async () => { throw new Error('boom'); } }).escolher({}, 'x')).toBe(null);
    });

    it('sem vendedores configurados ou desligado, nao distribui', async () => {
        expect(montar({ vendedores: [] }).ativo()).toBe(false);
        expect(await montar({ vendedores: [] }).escolher({}, 'x')).toBe(null);
        expect(await montar({ habilitado: false }).escolher({}, 'x')).toBe(null);
    });
});

describe('rodizio por grupo de formulario (CA-009)', () => {
    function contadorPorChave() {
        const m = new Map();
        return async (chave) => { const n = m.get(chave) || 0; m.set(chave, n + 1); return n; };
    }
    const completo = () => ({ formulario: { caminho: 'completo' } });
    const incompleto = () => ({ formulario: { caminho: 'parcial' } });
    const semForm = () => ({ formulario: { caminho: 'sem_info' } });

    it('identifica o grupo pelo caminho do formulario', () => {
        expect(d.grupoDoLead(completo())).toBe(d.GRUPOS.completo);
        expect(d.grupoDoLead(incompleto())).toBe(d.GRUPOS.incompleto);
        expect(d.grupoDoLead(semForm())).toBe(d.GRUPOS.semFormulario);
        expect(d.grupoDoLead({})).toBe(d.GRUPOS.semFormulario);
    });

    it('completos e incompletos alternam cada um no seu rodizio', async () => {
        const proximoContador = vi.fn(contadorPorChave());
        const dist = criarDistribuidor({ vendedores: CONFIG, listarUsuarios: async () => USUARIOS, proximoContador });
        const ordem = [completo(), completo(), incompleto(), completo(), incompleto(), semForm(), incompleto(), completo()];
        const saida = [];
        for (const lead of ordem) {
            const r = await dist.escolher(lead, 'x');
            saida.push(`${r.grupo}:${r.nome}:${r.vez}`);
        }
        expect(saida).toEqual([
            'formulario completo:Roni:1',
            'formulario completo:Lucas:2',
            'formulario incompleto:Roni:1',
            'formulario completo:Roni:3',
            'formulario incompleto:Lucas:2',
            'sem formulario:Roni:1',
            'formulario incompleto:Roni:3',
            'formulario completo:Lucas:4'
        ]);
        expect(new Set(proximoContador.mock.calls.map(c => c[0]))).toEqual(new Set([
            'rodizio-comercial:formulario-completo',
            'rodizio-comercial:formulario-incompleto',
            'rodizio-comercial:sem-formulario'
        ]));
    });

    it('lead repassado de novo guarda o grupo da primeira vez', async () => {
        const dist = criarDistribuidor({ vendedores: CONFIG, listarUsuarios: async () => USUARIOS, proximoContador: contadorPorChave() });
        const lead = completo();
        await dist.escolher(lead, 'x');
        expect(await dist.escolher(lead, 'x')).toEqual({ userId: 11, nome: 'Roni', grupo: 'formulario completo', vez: null, repetido: true });
    });
});
