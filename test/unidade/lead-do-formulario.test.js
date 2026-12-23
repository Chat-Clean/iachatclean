import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { lerFormulario, aplicarFormulario, respostasDoFormulario } = require('../../src/domain/atendimento/LeadDoFormulario.js');
const { criarBuscaDeFormulario } = require('../../src/infrastructure/supabase/formulario.js');
const { promptResposta } = require('../../prompts.js');
const { determinarProximoCampo } = require('../../flow.js');
const { montarNota } = require('../../src/domain/atendimento/NotaDoVendedor.js');

// Spec 0004: ler o lead antes de falar (playbook dez/2026, secao 01).
const COMPLETO = {
    fonte: 'lp', funil: 'chatclean_lp_quiz', completo: true, nome: 'Erika Souza', empresa: 'Clínica Sorriso',
    atendentes: '21+', volume: 'mais_100', segmento: 'saude', dor: 'quero_automatizar'
};
const PARCIAL = { fonte: 'lp', funil: 'chatclean_lp_black', completo: false, nome: 'Marcos', empresa: 'Loja do Marcos', segmento: 'varejo' };

const abertura = (leadData, proximoCampo = null) => promptResposta({
    isInicioConversa: true,
    mensagemSanitizada: 'Continuar',
    proximoCampo,
    leadData: { conversationHistory: [], ...leadData },
    expediente: { aberto: true, proximoExpediente: null }
});

describe('leitura do formulario', () => {
    it('CA-001: completo traduz os codigos da LP para o texto que o lead escolheu', () => {
        const f = lerFormulario(COMPLETO);
        expect(f).toMatchObject({
            caminho: 'completo', origem: 'LP principal (diagnóstico)', nome: 'Erika Souza', empresa: 'Clínica Sorriso',
            equipe: 'mais de 20 pessoas atendendo', segmento: 'clínica / saúde', dor: 'quer automatizar parte do atendimento'
        });
    });

    it('CA-002: parcial vira caminho parcial e guarda a origem da LP Black', () => {
        const f = lerFormulario(PARCIAL);
        expect(f.caminho).toBe('parcial');
        expect(f.origem).toBe('LP Black November');
        expect(f.equipe).toBeNull();
    });

    it('CA-003: sem dado vira sem informacao', () => {
        expect(lerFormulario(null)).toEqual({ caminho: 'sem_info' });
        expect(lerFormulario('lixo')).toEqual({ caminho: 'sem_info' });
    });

    it('CA-004: formulario da Meta e sempre completo e usa as respostas livres', () => {
        const f = lerFormulario({ fonte: 'meta', completo: true, nome: 'Ana', formulario: 'Lead Ads Dez', respostas: { qual_seu_segmento: 'Pet shop' } });
        expect(f.caminho).toBe('completo');
        expect(f.origem).toMatch(/Meta/);
        expect(respostasDoFormulario(f)).toEqual([['qual seu segmento', 'Pet shop']]);
    });

    it('CA-005: "Outro" no segmento conta como nao respondido; nome com numero e descartado', () => {
        const f = lerFormulario({ ...COMPLETO, segmento: 'outro', nome: '84999990000' });
        expect(f.segmento).toBeNull();
        expect(f.nome).toBeNull();
    });
});

describe('aplicar ao atendimento', () => {
    it('CA-006: preenche nome, empresa, segmento, dor e equipe sem sobrescrever o que o lead disse', () => {
        const lead = aplicarFormulario({ conversationHistory: [], empresa: 'Dita na conversa' }, lerFormulario(COMPLETO));
        expect(lead.nome).toBe('Erika Souza');
        expect(lead.nomeDito).toBe(true);
        expect(lead.empresa).toBe('Dita na conversa');
        expect(lead.equipe).toBe('mais de 20 pessoas atendendo');
        expect(lead.formulario.caminho).toBe('completo');
    });

    it('CA-007: com a empresa do formulario, o funil nao pergunta a empresa de novo', () => {
        const lead = aplicarFormulario({ conversationHistory: [] }, lerFormulario(COMPLETO));
        expect(determinarProximoCampo(lead).campo).toBe('decisor');
    });

    it('CA-008: sem informacao nao mexe em nada alem de marcar o caminho', () => {
        const lead = aplicarFormulario({ conversationHistory: [] }, lerFormulario(null));
        expect(lead).toEqual({ conversationHistory: [], formulario: { caminho: 'sem_info' } });
    });
});

describe('abertura pelos tres caminhos', () => {
    it('CA-009: completo abre com as respostas do diagnostico e vai para quem decide', () => {
        const lead = aplicarFormulario({}, lerFormulario(COMPLETO));
        const p = abertura(lead, determinarProximoCampo({ ...lead }));
        expect(p).toMatch(/JÁ PREENCHEU O DIAGNÓSTICO/);
        expect(p).toContain('Equipe: mais de 20 pessoas atendendo');
        expect(p).toMatch(/quem decide/);
        expect(p).toMatch(/NUNCA pergunte nada que já está no formulário/);
        expect(p).not.toMatch(/pergunte o nome da empresa/);
    });

    it('CA-010: parcial retoma de onde parou e pede so o que falta', () => {
        const lead = aplicarFormulario({}, lerFormulario(PARCIAL));
        const p = abertura(lead, determinarProximoCampo({ ...lead }));
        expect(p).toMatch(/COMEÇOU O DIAGNÓSTICO e parou no meio/);
        expect(p).toContain('Segmento: varejo / loja');
        expect(p).toMatch(/peça só a próxima informação que falta/);
    });

    it('CA-011: sem informacao abre com uma pergunta simples, sem pedir a empresa', () => {
        const lead = aplicarFormulario({}, lerFormulario(null));
        const p = abertura(lead, determinarProximoCampo({ ...lead }));
        expect(p).toMatch(/quem responde o WhatsApp da empresa hoje, você ou uma equipe/);
        expect(p).toMatch(/NÃO pergunte o nome da empresa agora/);
        expect(p).not.toMatch(/Próxima info do fluxo/);
        expect(p).toMatch(/"Oi! Tudo bem\? Que bom que você chamou"/);
        expect(abertura({})).toMatch(/quem responde o WhatsApp/);
    });

    it('CA-016: sem informacao usa o nome so se o lead o disse', () => {
        expect(abertura({ nome: 'Joao Silva', nomeDito: true })).toMatch(/"Oi, Joao! Tudo bem\?/);
        expect(abertura({ nome: 'Deus e fiel', nomeContato: 'Deus e fiel' })).toMatch(/"Oi! Tudo bem\?/);
    });

    it('CA-017: da segunda mensagem em diante o funil volta a pedir a empresa', () => {
        const p = promptResposta({ isInicioConversa: false, mensagemSanitizada: 'sou eu mesmo', proximoCampo: determinarProximoCampo({}), leadData: { conversationHistory: [] }, expediente: { aberto: true } });
        expect(p).toMatch(/Próxima info do fluxo/);
    });

    it('CA-012: a abertura so vale na primeira mensagem', () => {
        const lead = aplicarFormulario({}, lerFormulario(COMPLETO));
        const p = promptResposta({ isInicioConversa: false, mensagemSanitizada: 'sim', proximoCampo: null, leadData: { conversationHistory: [], ...lead }, expediente: { aberto: true } });
        expect(p).not.toMatch(/PREENCHEU O DIAGNÓSTICO/);
        expect(p).toContain('Equipe: mais de 20 pessoas atendendo'); // segue em "dados ja coletados"
    });
});

describe('nota para o vendedor', () => {
    it('CA-013: diz de onde o lead veio e o que respondeu no formulario', () => {
        const lead = aplicarFormulario({}, lerFormulario(COMPLETO));
        const nota = montarNota(lead, '5584999990000', { departamento: 'Comercial' });
        expect(nota).toContain('Formulário: LP principal (diagnóstico), completo');
        expect(nota).toContain('Equipe: mais de 20 pessoas atendendo');
    });

    it('CA-013: lead sem formulario nao ganha linha', () => {
        expect(montarNota({ formulario: { caminho: 'sem_info' } }, '1', { departamento: 'Comercial' })).not.toMatch(/Formulário/);
    });
});

describe('consulta ao Supabase', () => {
    const resposta = (status, corpo) => Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(corpo) });

    it('CA-014: chama a funcao com a chave secreta e o telefone', async () => {
        const fetchFn = vi.fn(() => resposta(200, COMPLETO));
        const busca = criarBuscaDeFormulario({ url: 'https://x.supabase.co/', chave: 'segredo', fetchFn });
        expect(await busca.buscar('5584999990000')).toEqual(COMPLETO);
        const [url, init] = fetchFn.mock.calls[0];
        expect(url).toBe('https://x.supabase.co/rest/v1/rpc/ia_lead_formulario');
        expect(init.headers.apikey).toBe('segredo');
        expect(JSON.parse(init.body)).toEqual({ p_whatsapp: '5584999990000' });
    });

    it('CA-015: sem configuracao nao chama nada', async () => {
        const fetchFn = vi.fn();
        const busca = criarBuscaDeFormulario({ url: '', chave: '', fetchFn });
        expect(busca.ativo).toBe(false);
        expect(await busca.buscar('5584999990000')).toBeNull();
        expect(fetchFn).not.toHaveBeenCalled();
    });

    it('CA-015: erro, resposta nula ou recusa viram null com aviso', async () => {
        const aviso = vi.fn();
        for (const fetchFn of [() => resposta(401, {}), () => resposta(200, null), () => Promise.reject(new Error('rede'))]) {
            const busca = criarBuscaDeFormulario({ url: 'https://x', chave: 'k', fetchFn, aviso });
            expect(await busca.buscar('5584999990000')).toBeNull();
        }
        expect(aviso).toHaveBeenCalledTimes(2); // resposta nula nao e erro
    });

    it('CA-015: demora acima do prazo vira null', async () => {
        const fetchFn = (_u, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(Object.assign(new Error('x'), { name: 'AbortError' }))));
        const aviso = vi.fn();
        const busca = criarBuscaDeFormulario({ url: 'https://x', chave: 'k', fetchFn, aviso, prazoMs: 20 });
        expect(await busca.buscar('5584999990000')).toBeNull();
        expect(aviso.mock.calls[0][0]).toMatch(/passou de 20ms/);
    });
});

describe('cargo e desqualificado (LP desde 02/12)', () => {
    it('CA-018: dono ou autonomo responde quem decide e o funil pula a pergunta', () => {
        for (const cargo of ['dono_socio', 'autonomo']) {
            const lead = aplicarFormulario({}, lerFormulario({ ...COMPLETO, cargo }));
            expect(lead.decisor).toBe('ele mesmo');
            expect(determinarProximoCampo({ ...lead }).campo).toBe('urgencia');
        }
    });

    it('CA-019: gestor e atendente seguem com a pergunta de quem decide, e o cargo aparece nas respostas', () => {
        const form = lerFormulario({ ...COMPLETO, cargo: 'gestor' });
        const lead = aplicarFormulario({}, form);
        expect(lead.decisor).toBeUndefined();
        expect(respostasDoFormulario(form)).toContainEqual(['Cargo', 'gerente ou coordenador']);
        expect(abertura(lead, determinarProximoCampo({ ...lead }))).toMatch(/quem decide/);
    });

    it('CA-020: desqualificado na LP abre como sem informacao', () => {
        expect(lerFormulario({ ...PARCIAL, stage: 'disqualified', cargo: 'sem_empresa' })).toEqual({ caminho: 'sem_info', desqualificado: true });
    });
});

describe('uma pergunta por mensagem (item 5)', () => {
    const { SYSTEM_SDR } = require('../../prompts.js');
    it('CA-021: linha mostrando que entendeu antes de cada pergunta', () => {
        expect(SYSTEM_SDR).toMatch(/Antes de cada pergunta, uma linha curta mostrando que entendeu/);
    });
    it('CA-022: resposta curta basta para seguir', () => {
        expect(SYSTEM_SDR).toMatch(/Resposta curta é resposta/);
        expect(SYSTEM_SDR).toMatch(/NUNCA peça para ele explicar melhor/);
    });
});

// Spec 0015: lead da pagina forms.chatclean.com.br/disparos.
describe('lead da pagina de disparos', () => {
    const DISPAROS = {
        fonte: 'lp', funil: 'chatclean_lp_disparos', completo: true, nome: 'Erika Souza', empresa: 'Loja Sorriso',
        atendentes: '2-5', segmento: 'varejo', dor: 'disparo_base', base: '2000_10000', objetivo: 'reativar'
    };

    it('CA-001: traduz origem, dor, base e objetivo', () => {
        const f = lerFormulario(DISPAROS);
        expect(f).toMatchObject({
            caminho: 'completo', disparos: true, origem: 'página de disparos em massa',
            dor: 'quer fazer disparos em massa para a base de clientes',
            base: '2 mil a 10 mil contatos', objetivoDisparo: 'trazer de volta quem parou de comprar'
        });
        expect(respostasDoFormulario(f)).toEqual(expect.arrayContaining([
            ['Tamanho da base', '2 mil a 10 mil contatos'],
            ['Objetivo dos disparos', 'trazer de volta quem parou de comprar']
        ]));
    });

    it('CA-002: a abertura fala do formulario de disparos, e nao de diagnostico', () => {
        for (const completo of [true, false]) {
            const p = abertura({ formulario: lerFormulario({ ...DISPAROS, completo }) });
            expect(p).toMatch(/FORMULÁRIO SOBRE DISPAROS/);
            expect(p).not.toMatch(/fez o diagnóstico|O DIAGNÓSTICO/);
            expect(p).toContain('PÁGINA DE DISPAROS EM MASSA');
        }
    });

    it('CA-003: a orientacao vale no meio da conversa, sem valor nem promessa', () => {
        const p = promptResposta({
            isInicioConversa: false, mensagemSanitizada: 'quanto custa cada disparo?', proximoCampo: null,
            leadData: { conversationHistory: [], formulario: lerFormulario(DISPAROS) },
            expediente: { aberto: true, proximoExpediente: null }
        });
        const trecho = p.slice(p.indexOf('PÁGINA DE DISPAROS'), p.indexOf('nem retorno.') + 12);
        expect(trecho).toMatch(/NÃO cite valores/);
        expect(trecho).toMatch(/NUNCA garanta que o número não será bloqueado/);
        expect(trecho).not.toMatch(/R\$/);
    });

    it('CA-004: lead de outra pagina continua igual', () => {
        const f = lerFormulario(COMPLETO);
        expect(f.disparos).toBe(false);
        const p = abertura({ formulario: f });
        expect(p).toContain('JÁ PREENCHEU O DIAGNÓSTICO inteiro');
        expect(p).not.toContain('PÁGINA DE DISPAROS');
    });
});
