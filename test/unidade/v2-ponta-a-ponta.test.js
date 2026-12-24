// Spec 0016: o serviço inteiro (index.js) com o CRM, o Supabase, a agenda e a
// OpenAI simulados. Percorre o plantão, a abertura e o horário comercial no V2.
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { createRequire } from 'node:module';
import { createHmac } from 'node:crypto';
import http from 'node:http';

const require = createRequire(import.meta.url);
const PORTA = 39417;
const NOITE = '2026-12-28T23:00:00Z'; // segunda, 20h em Natal
const ABERTURA = '2026-12-29T11:47:00Z'; // terça, 8h47
const TARDE = '2026-12-29T17:00:00Z';

const conversas = new Map();
const escritas = [];
const varredores = {};
let extracao = {};
let formulario = null;
let idMensagem = 1000;

const conversa = (id, extra = {}) => {
    const c = {
        id,
        inbox_id: 76,
        status: 'pending',
        can_reply: true,
        meta: { assignee: null },
        enviadas: [],
        ...extra
    };
    conversas.set(id, c);
    return c;
};

const crm = {
    async get(url) {
        const [, id, resto] = /conversations\/(\d+)(\/messages)?$/.exec(url);
        const c = conversas.get(Number(id));
        return { data: resto ? { payload: c.enviadas } : c };
    },
    async post(url, corpo) {
        if (!url.startsWith('https://crm.teste/')) throw new Error('rede bloqueada: ' + url);
        const rota = url.split('/accounts/56972/')[1];
        const id = Number((/conversations\/(\d+)/.exec(rota) || [])[1]);
        const acao = rota.split('/').pop();
        escritas.push({ id, acao: corpo.private ? 'nota' : acao, corpo });
        const c = conversas.get(id);
        if (acao === 'assignments' && corpo.assignee_id)
            c.meta = { assignee: { id: corpo.assignee_id }, assignee_type: 'User' };
        if (acao === 'toggle_status') c.status = corpo.status;
        return { data: { id: 77 } };
    }
};

async function fetchFalso(url) {
    const alvo = String(url?.url || url);
    if (alvo.includes('crm_vendedor_da_vez')) return Response.json(14);
    if (alvo.includes('ia_lead_formulario')) return Response.json(formulario);
    throw new Error('rede bloqueada: ' + alvo);
}

class OpenAIFalsa {
    chat = {
        completions: {
            create: async (pedido) => {
                const content = pedido.response_format
                    ? JSON.stringify(extracao)
                    : 'Entendi. Quantas pessoas atendem hoje?';
                return { choices: [{ message: { role: 'assistant', content } }] };
            }
        }
    };
}
function trocarModulo(caminho, exports) {
    require.cache[caminho] = { id: caminho, filename: caminho, loaded: true, exports };
}

function chega(id, texto, telefone) {
    const c = conversas.get(id);
    const corpo = JSON.stringify({
        event: 'message_created',
        id: idMensagem++,
        content: texto,
        message_type: 'incoming',
        private: false,
        account: { id: 56972 },
        inbox: { id: 76 },
        sender: { id: 500 + id, name: 'Ana', phone_number: telefone },
        conversation: { id, inbox_id: 76, status: c.status, meta: c.meta }
    });
    const t = String(Math.floor(Date.now() / 1000));
    const assinatura = 'sha256=' + createHmac('sha256', 'segredo-do-webhook').update(`${t}.${corpo}`).digest('hex');
    return new Promise((ok, erro) => {
        const req = http.request(
            {
                port: PORTA,
                path: '/v2/webhook',
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Chatwoot-Timestamp': t,
                    'X-Chatwoot-Signature': assinatura
                }
            },
            (res) => res.resume().on('end', () => ok(res.statusCode))
        );
        req.on('error', erro).end(corpo);
    });
}

const turnoAcabar = () => new Promise((r) => setTimeout(r, 50));
const da = (id) => escritas.filter((e) => e.id === id);
const acoes = (id) => da(id).map((e) => e.acao);
const relogio = (iso) => vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(new Date(iso));
const FORM_LP = { fonte: 'lp', origem: 'lp', completo: true, stage: 'complete', respostas: { nome: 'Ana' } };

beforeAll(async () => {
    Object.assign(process.env, {
        PORT: String(PORTA),
        OPENAI_API_KEY: 'teste',
        AGRUPAR_MENSAGENS_MS: '5',
        CC_PUSH_URL: '',
        EQUIPE_NUMERO: '',
        REDIS_URL: '',
        PLANTAO_LP: 'true',
        PLANTAO_TESTE_CONTATOS: '',
        PLANTAO_ABRE: '',
        PLANTAO_FECHA: '',
        SUPABASE_URL: 'https://supabase.teste',
        SUPABASE_IA_KEY: 'k',
        CC_V2_ENABLED: 'true',
        CC_V2_URL: 'https://crm.teste',
        CC_V2_ACCOUNT_ID: '56972',
        CC_V2_INBOX_ID: '76',
        CC_V2_BOT_TOKEN: 'robo',
        CC_V2_USER_TOKEN: 'adm',
        CC_V2_WEBHOOK_SECRET: 'segredo-do-webhook',
        CC_V2_ALLOWED_CONTACTS: '',
        CC_V2_VENDEDORES: '13:Roni,14:Lucas'
    });
    const axios = require('axios');
    axios.get = crm.get;
    axios.post = crm.post;
    globalThis.fetch = fetchFalso;
    // A agenda de verdade carrega o SDK do Google; aqui ela só precisa responder.
    const slot = (h) => ({
        start: `2026-12-30T${h}:00:00Z`,
        end: `2026-12-30T${h}:30:00Z`,
        calendarId: 'c',
        label: `qua ${h}h`
    });
    trocarModulo(require.resolve('openai'), OpenAIFalsa);
    trocarModulo(require.resolve('../../calendar.js'), {
        configurado: () => true,
        horariosLivres: async () => [slot(13), slot(17)],
        horariosLivresDoDia: async () => [slot(13), slot(17)],
        agendarReuniao: async (r) => ({ ...r, id: 'ev', label: 'qua 10h', meetLink: 'https://meet.teste/x' })
    });
    const original = globalThis.setInterval;
    globalThis.setInterval = (fn, ms, ...r) => {
        varredores[fn.name] = fn;
        const t = original(fn, ms, ...r);
        t.unref();
        return t;
    };
    require('../../index.js');
    globalThis.setInterval = original;
    await new Promise((r) => setTimeout(r, 200));
}, 60000);

describe('V2 de ponta a ponta', () => {
    it('à noite a IA atende o lead do formulário; às 8h46 ele vai ao vendedor com a nota', async () => {
        relogio(NOITE);
        formulario = { ...FORM_LP, quando: '2026-12-28T22:50:00Z' };
        conversa(1, { enviadas: [{ message_type: 1, private: false, content: 'Olá Ana, sua solicitação...' }] });
        expect(await chega(1, 'Continuar', '+5584911110001')).toBe(200);
        await vi.waitFor(() => expect(acoes(1)).toEqual(['messages']));
        await turnoAcabar();

        await varredores.varrerPlantao(); // ainda é noite: nada a repassar
        expect(acoes(1)).toEqual(['messages']);

        relogio(ABERTURA);
        await varredores.varrerPlantao();
        expect(acoes(1)).toEqual(['messages', 'nota', 'assignments', 'toggle_status']);
        expect(da(1)[2].corpo).toEqual({ assignee_id: 14 });
        expect(da(1)[1].corpo.content).toContain('ATENDIDO PELA IA FORA DO HORÁRIO');

        await varredores.varrerPlantao(); // não repete
        expect(acoes(1)).toHaveLength(4);
    });

    it('no horário, o lead do formulário vai direto ao vendedor e a IA não responde', async () => {
        relogio(TARDE);
        formulario = { ...FORM_LP, quando: '2026-12-29T16:58:00Z' };
        conversa(2);
        await chega(2, 'Oi, preenchi o formulário', '+5584911110002');
        await vi.waitFor(() => expect(acoes(2)).toEqual(['assignments', 'toggle_status']));
    });

    it('sem formulário a IA atende no horário e a retomada sai em 30 minutos', async () => {
        relogio(TARDE);
        formulario = null;
        conversa(3);
        await chega(3, 'Oi, como funciona?', '+5584911110003');
        await vi.waitFor(() => expect(acoes(3)).toEqual(['messages']));
        await turnoAcabar();
        relogio('2026-12-29T17:33:00Z');
        await varredores.varrerFollowUps();
        expect(acoes(3)).toEqual(['messages', 'messages']);

        // Com a janela de 24h fechada, a retomada seguinte não sai.
        conversas.get(3).can_reply = false;
        relogio('2026-12-30T18:00:00Z');
        await varredores.varrerFollowUps();
        expect(acoes(3)).toHaveLength(2);
    });

    it('reunião marcada vira oportunidade na etapa 63 e a conversa vai ao vendedor', async () => {
        relogio(TARDE);
        formulario = null;
        conversa(4);
        extracao = { querAgendar: true, demonstrouInteresse: true };
        await chega(4, 'Quero marcar uma reunião', '+5584911110004');
        await vi.waitFor(() => expect(acoes(4)).toEqual(['messages']));
        await turnoAcabar();
        extracao = { slotEscolhido: 1, escolhaSlot: 1, horarioPreferido: 'às 10h' };
        await chega(4, 'às 10h', '+5584911110004');
        await vi.waitFor(() => expect(conversas.get(4).status).toBe('open'));
        const deal = escritas.find((e) => e.acao === 'deals').corpo.deal;
        expect(deal).toMatchObject({
            stage_id: 63,
            contact_id: 504,
            expected_close_date: '2026-12-30',
            assignee_id: 14
        });
        extracao = {};
    });

    it('cliente atual vai para o time do Suporte', async () => {
        relogio(TARDE);
        formulario = null;
        conversa(5);
        extracao = { tipoContato: 'cliente' };
        await chega(5, 'Já sou cliente e o sistema caiu', '+5584911110005');
        await vi.waitFor(() => expect(acoes(5)).toEqual(['messages', 'nota', 'assignments', 'toggle_status']));
        expect(da(5)[2].corpo).toEqual({ team_id: 2 });
        extracao = {};
    });
});
