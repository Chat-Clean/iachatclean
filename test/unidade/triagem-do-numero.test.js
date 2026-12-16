import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const triagem = require('../../src/domain/atendimento/TriagemDoNumero.js');
const { lerFormulario, aplicarFormulario, respostasDoFormulario } = require('../../src/domain/atendimento/LeadDoFormulario.js');
const { criarBuscaDeFormulario } = require('../../src/infrastructure/supabase/formulario.js');
const { determinarProximoCampo, aplicarCampos } = require('../../flow.js');
const { promptResposta } = require('../../prompts.js');
const { ehLeadDeFormulario } = require('../../src/domain/atendimento/PlantaoDaLP.js');
const { grupoDoLead, GRUPOS } = require('../../src/domain/atendimento/DistribuicaoComercial.js');

// Spec 0013: triagem da pagina do numero (forms.chatclean.com.br/confirmar/).
const DO_NUMERO = { fonte: 'lp', funil: 'chatclean_lp_redirect', stage: 'partial', completo: false, quando: '2026-12-16T18:00:00Z' };

const leadDoNumero = (extra = {}) => {
    const lead = { conversationHistory: [], ...extra };
    aplicarFormulario(lead, lerFormulario(DO_NUMERO));
    return lead;
};
const proxima = (lead) => triagem.proximaPergunta(lead, determinarProximoCampo);

describe('quem e lead da pagina do numero', () => {
    it('CA-001: funil chatclean_lp_redirect parcial vira o caminho redirecionamento', () => {
        const f = lerFormulario(DO_NUMERO);
        expect(f.caminho).toBe('redirecionamento');
        expect(triagem.ehLeadDoNumero({ formulario: f })).toBe(true);
    });

    it('CA-002: sem registro no Supabase, a frase da pagina marca o lead', () => {
        const lead = { conversationHistory: [], formulario: { caminho: 'sem_info' } };
        expect(triagem.marcarPelaMensagem(lead, 'Confirmei meu número na página da ChatClean e quero receber o diagnóstico do meu atendimento.')).toBe(true);
        expect(triagem.ehLeadDoNumero(lead)).toBe(true);
        expect(triagem.marcarPelaMensagem({ formulario: { caminho: 'sem_info' } }, 'Oi, quero saber o preço')).toBe(false);
        // Lead da LP com formulario nao vira lead do numero pela frase.
        expect(triagem.marcarPelaMensagem({ formulario: { caminho: 'completo' } }, 'Confirmei meu número')).toBe(false);
    });

    it('CA-003: ja triado antes (complete ou disqualified) segue como lead comum', () => {
        expect(lerFormulario({ ...DO_NUMERO, stage: 'complete', completo: true }).caminho).toBe('sem_info');
        expect(lerFormulario({ ...DO_NUMERO, stage: 'disqualified' }).caminho).toBe('sem_info');
    });

    it('CA-004: o plantao da LP nao trata o lead do numero como lead de formulario', () => {
        expect(ehLeadDeFormulario(leadDoNumero())).toBe(false);
    });
});

describe('perguntas da triagem', () => {
    it('CA-005: atendentes, cargo, empresa e dor, nesta ordem', () => {
        const lead = leadDoNumero();
        expect(proxima(lead).campo).toBe('equipe');
        lead.equipe = '3 pessoas';
        expect(proxima(lead).campo).toBe('cargo');
        lead.cargo = 'dono';
        expect(proxima(lead).campo).toBe('empresa');
        lead.empresa = 'Loja Bella';
        expect(proxima(lead).campo).toBe('dor');
        expect(proxima(lead).pergunta).toMatch(/WhatsApp oficial/);
        lead.dor = 'demora no WhatsApp';
        expect(proxima(lead)).toBe(null);
    });

    it('CA-006: o funil comum segue igual para os outros leads', () => {
        expect(determinarProximoCampo({}).campo).toBe('equipe');
        expect(determinarProximoCampo({ equipe: 'x' }).campo).toBe('segmento');
    });

    it('CA-007: no maximo 6 perguntas (4 e duas repeticoes)', () => {
        const lead = leadDoNumero({ tentativas: { equipe: 2, cargo: 2, empresa: 2 } });
        expect(proxima(lead)).toBe(null);
    });

    it('CA-008: cargo dito na conversa e capturado pelo funil', () => {
        const lead = {};
        aplicarCampos(lead, { cargo: 'gerente' });
        expect(lead.cargo).toBe('gerente');
    });
});

describe('resultado da triagem', () => {
    it('CA-009: as quatro respostas, com empresa e equipe, qualificam', () => {
        const lead = leadDoNumero({ equipe: '2 a 5', cargo: 'sócio', empresa: 'Clínica Sorriso', dor: 'IA no atendimento' });
        expect(triagem.avaliar(lead, { acabou: true })).toEqual({ qualificado: true, motivo: null });
    });

    it('CA-010: "so eu" desqualifica na hora, sem esperar as outras perguntas', () => {
        for (const equipe of ['só eu', 'so ele', 'sou eu mesmo', 'trabalho sozinho', '1', 'uma pessoa', 'apenas eu']) {
            expect(triagem.avaliar(leadDoNumero({ equipe }), { acabou: false })).toEqual({ qualificado: false, motivo: 'atendentes_1' });
        }
        expect(triagem.avaliar(leadDoNumero({ equipe: '2 pessoas' }), { acabou: false })).toBe(null);
        expect(triagem.avaliar(leadDoNumero({ equipe: 'eu e mais 3' }), { acabou: false })).toBe(null);
    });

    it('CA-011: "nao tenho empresa" desqualifica com o motivo sem_empresa', () => {
        expect(triagem.avaliar(leadDoNumero({ semEmpresa: true }), { acabou: false })).toEqual({ qualificado: false, motivo: 'sem_empresa' });
    });

    it('CA-012: triagem que acabou sem todas as respostas nao qualifica', () => {
        const lead = leadDoNumero({ equipe: '5', cargo: 'gerente', dor: 'demora' });
        expect(triagem.avaliar(lead, { acabou: true })).toEqual({ qualificado: false, motivo: 'triagem_incompleta' });
    });

    it('CA-013: a mensagem final nao promete atendente agora fora do horario e nao fala de reuniao', () => {
        const lead = leadDoNumero({ nome: 'Ana Souza' });
        const dentro = triagem.textoFinal({ qualificado: true }, lead, { aberto: true });
        expect(dentro).toMatch(/Ana/);
        expect(dentro).toMatch(/vai falar com você agora por aqui/);
        const fora = triagem.textoFinal({ qualificado: true }, lead, { aberto: false, proximoExpediente: 'amanhã às 9h' });
        expect(fora).toMatch(/amanhã às 9h/);
        expect(fora).not.toMatch(/agora/);
        for (const t of [dentro, fora]) expect(t).not.toMatch(/reuni/i);
    });

    it('CA-014: o registro leva as respostas, o resumo e o motivo; nome do perfil so sem o nome dito', () => {
        const lead = leadDoNumero({ nomeContato: 'Loja Bella Oficial', equipe: '2 a 5', cargo: 'dono', empresa: '@lojabella', dor: 'disparos', segmento: 'varejo' });
        const d = triagem.dadosDoRegistro(lead, { qualificado: true, motivo: null });
        expect(d).toMatchObject({ nome: 'Loja Bella Oficial', empresa: '@lojabella', cargo: 'dono', atendentes: '2 a 5', segmento: 'varejo', principal_dor: 'disparos', motivo: null });
        expect(d.resumo).toMatch(/^Qualificado pela IA/);
        lead.nome = 'Bela';
        expect(triagem.dadosDoRegistro(lead, { qualificado: false, motivo: 'atendentes_1' })).toMatchObject({ nome: 'Bela', motivo: 'atendentes_1' });
    });

    it('CA-015: a nota do qualificado diz para quem foi transferido e que foi a Growth', () => {
        const lead = leadDoNumero({ equipe: '6 a 10' });
        const nota = triagem.notaDoTicket(lead, { qualificado: true, motivo: null }, { nome: 'Roni' });
        expect(nota).toMatch(/^Página do número/);
        expect(nota).toMatch(/transferido para Roni/);
        expect(nota).toMatch(/Growth/);
        // Sem vendedor no rodizio, a nota avisa que ficou na fila.
        expect(triagem.notaDoTicket(lead, { qualificado: true, motivo: null }, null)).toMatch(/fila do Comercial/);
        // Desqualificado nunca fala em transferencia.
        const desq = triagem.notaDoTicket(lead, { qualificado: false, motivo: 'atendentes_1' }, { nome: 'Roni' });
        expect(desq).toMatch(/sem vendedor/);
        expect(desq).not.toMatch(/Roni/);
    });

    it('CA-021: o lead do numero tem rodizio proprio entre os vendedores', () => {
        expect(grupoDoLead(leadDoNumero())).toBe(GRUPOS.paginaDoNumero);
        expect(GRUPOS.paginaDoNumero.chave).toBe('pagina-do-numero');
    });
});

describe('prompt do lead do numero', () => {
    it('CA-016: a abertura diz que ele confirmou o numero e faz a primeira pergunta da triagem, sem reuniao', () => {
        const lead = leadDoNumero();
        const p = promptResposta({ isInicioConversa: true, mensagemSanitizada: 'Confirmei meu número', proximoCampo: proxima(lead), leadData: lead, expediente: { aberto: true } });
        expect(p).toMatch(/confirmar o WhatsApp na página/);
        expect(p).toMatch(/quantas pessoas respondem/);
        expect(p).toMatch(/TRIAGEM CURTA/);
    });
});

describe('codigos novos da LP e formulario nativo da Meta', () => {
    it('CA-017: dor nova da LP e "Mais de 10" viram texto', () => {
        const f = lerFormulario({ fonte: 'lp', funil: 'chatclean_lp_quiz', completo: true, atendentes: '11+', dor: 'api_oficial' });
        expect(f.equipe).toBe('mais de 10 pessoas atendendo');
        expect(f.dor).toMatch(/WhatsApp oficial/);
    });

    it('CA-018: respostas do formulario nativo preenchem empresa, equipe e dor', () => {
        const f = lerFormulario({
            fonte: 'meta', nome: 'Carlos', formulario: 'Diagnóstico',
            respostas: { 'qual_o_nome_da_sua_empresa?': 'Auto Center Silva', 'quantos_funcionários_atendem?': '4', 'qual_sua_maior_dor?': 'demora pra responder' }
        });
        expect(f).toMatchObject({ caminho: 'completo', empresa: 'Auto Center Silva', equipe: '4', dor: 'demora pra responder' });
        // A lista para o modelo e a nota continua sendo a das respostas, sem repetir.
        expect(respostasDoFormulario(f)).toHaveLength(3);
        const lead = { conversationHistory: [] };
        aplicarFormulario(lead, f);
        expect(determinarProximoCampo(lead).campo).toBe('segmento');
    });
});

describe('registro no Supabase', () => {
    it('CA-019: chama ia_redirect_registrar e devolve o lead_id; falha vira null', async () => {
        const fetchFn = vi.fn(async () => ({ ok: true, json: async () => 'CC-IA1234567890' }));
        const busca = criarBuscaDeFormulario({ url: 'https://x.supabase.co/', chave: 'k', fetchFn });
        expect(await busca.registrarNumero('5584999999999', 'qualificado', { empresa: 'X' })).toBe('CC-IA1234567890');
        const [url, init] = fetchFn.mock.calls[0];
        expect(url).toBe('https://x.supabase.co/rest/v1/rpc/ia_redirect_registrar');
        expect(JSON.parse(init.body)).toEqual({ p_whatsapp: '5584999999999', p_evento: 'qualificado', p_dados: { empresa: 'X' } });

        const quebrada = criarBuscaDeFormulario({ url: 'https://x', chave: 'k', fetchFn: async () => { throw new Error('rede'); }, aviso: () => {} });
        expect(await quebrada.registrarNumero('5584999999999', 'chegou')).toBe(null);
        const semConfig = criarBuscaDeFormulario({ url: '', chave: '' });
        expect(await semConfig.registrarNumero('5584999999999', 'chegou')).toBe(null);
    });
});
