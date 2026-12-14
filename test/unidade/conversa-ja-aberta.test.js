// Spec 0009: a IA continua a conversa que a automacao abriu (saudacao do
// ClickMetrics e template do formulario da LP), sem cumprimentar de novo.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
    mensagensJaEnviadas, abrirConversa, iaJaFalou, mensagensAutomaticas,
    SAUDACAO_DO_ANUNCIO, TEMPLATE_PARCIAL, TEMPLATE_COMPLETO
} = require('../../src/domain/atendimento/ConversaJaAberta.js');
const { promptResposta, promptResumoDoPlantao } = require('../../prompts.js');

const AGORA = Date.parse('2026-12-14T22:30:00-03:00');
const HA_10_MIN = new Date(AGORA - 10 * 60 * 1000).toISOString();
const HA_2_DIAS = new Date(AGORA - 2 * 24 * 60 * 60 * 1000).toISOString();

const lp = (caminho, quando = HA_10_MIN, extra = {}) => ({ caminho, fonte: 'lp', quando, origem: 'LP principal (diagnóstico)', nome: 'Elaine', ...extra });
const FORA = { aberto: false, proximoExpediente: 'amanhã às 9h' };

function primeiraResposta(leadData, mensagem = 'Quero conhecer', proximoCampo = { campo: 'decisor', pergunta: 'quem decide' }) {
    return promptResposta({
        isInicioConversa: !iaJaFalou(leadData.conversationHistory),
        mensagemSanitizada: mensagem,
        proximoCampo,
        leadData,
        expediente: FORA
    });
}

describe('o que a automacao ja mandou', () => {
    it('CA-001: LP parcial recente: saudacao do anuncio e template de continuar', () => {
        expect(mensagensJaEnviadas({ formulario: lp('parcial'), agora: AGORA })).toEqual([SAUDACAO_DO_ANUNCIO, TEMPLATE_PARCIAL]);
        expect(TEMPLATE_PARCIAL).toContain('Deseja continuar de onde parou?');
    });

    it('CA-001: LP completo recente: saudacao do anuncio e template de aguardando retorno', () => {
        expect(mensagensJaEnviadas({ formulario: lp('completo'), agora: AGORA })).toEqual([SAUDACAO_DO_ANUNCIO, TEMPLATE_COMPLETO]);
        expect(TEMPLATE_COMPLETO).toContain('aguardando retorno');
    });

    it('CA-002: lead do anuncio sem formulario: so a saudacao; LP que veio de anuncio: saudacao uma vez', () => {
        expect(mensagensJaEnviadas({ formulario: { caminho: 'sem_info' }, veioDeAnuncio: true, agora: AGORA })).toEqual([SAUDACAO_DO_ANUNCIO]);
        const ambos = mensagensJaEnviadas({ formulario: lp('parcial'), veioDeAnuncio: true, agora: AGORA });
        expect(ambos.filter((m) => m === SAUDACAO_DO_ANUNCIO)).toHaveLength(1);
        expect(SAUDACAO_DO_ANUNCIO).toContain('Vi que você chamou a gente pelo anúncio');
    });

    it('CA-003: organico, Meta, LP antiga ou sem data: nada', () => {
        expect(mensagensJaEnviadas({ formulario: { caminho: 'sem_info' }, agora: AGORA })).toEqual([]);
        expect(mensagensJaEnviadas({ formulario: null, agora: AGORA })).toEqual([]);
        expect(mensagensJaEnviadas({ formulario: { caminho: 'completo', fonte: 'meta', quando: HA_10_MIN }, agora: AGORA })).toEqual([]);
        expect(mensagensJaEnviadas({ formulario: lp('completo', HA_2_DIAS), agora: AGORA })).toEqual([]);
        expect(mensagensJaEnviadas({ formulario: lp('completo', null), agora: AGORA })).toEqual([]);
    });
});

describe('historico', () => {
    it('CA-004: entra antes da fala do lead, como fala nossa automatica, so na conversa vazia', () => {
        const lead = { conversationHistory: [] };
        expect(abrirConversa(lead, [SAUDACAO_DO_ANUNCIO, TEMPLATE_PARCIAL])).toBe(2);
        expect(lead.conversationHistory).toEqual([
            { role: 'assistant', content: SAUDACAO_DO_ANUNCIO, autor: 'automacao' },
            { role: 'assistant', content: TEMPLATE_PARCIAL, autor: 'automacao' }
        ]);
        expect(abrirConversa(lead, [SAUDACAO_DO_ANUNCIO])).toBe(0); // ja nao esta vazia
        expect(abrirConversa({ conversationHistory: [] }, [])).toBe(0);
    });

    it('CA-004: mensagem automatica nao conta como fala da IA', () => {
        const historico = [{ role: 'assistant', content: SAUDACAO_DO_ANUNCIO, autor: 'automacao' }, { role: 'user', content: 'oi' }];
        expect(iaJaFalou(historico)).toBe(false);
        expect(iaJaFalou([...historico, { role: 'assistant', content: 'Bora!' }])).toBe(true);
        expect(mensagensAutomaticas(historico)).toEqual([SAUDACAO_DO_ANUNCIO]);
    });
});

describe('primeira resposta', () => {
    const aberta = (form, mensagens) => {
        const lead = { conversationHistory: [], formulario: form, nome: form && form.nome, nomeDito: true };
        abrirConversa(lead, mensagens);
        return lead;
    };
    const PROIBE = /NÃO cumprimente de novo/;

    it('CA-005: LP completa: mostra o que foi enviado e nao cumprimenta nem se apresenta', () => {
        const p = primeiraResposta(aberta(lp('completo'), [SAUDACAO_DO_ANUNCIO, TEMPLATE_COMPLETO]));
        expect(p).toContain('VOCÊ já mandou');
        expect(p).toContain('aguardando retorno');
        expect(p).toMatch(PROIBE);
        expect(p).toContain('SEM cumprimentar e sem se apresentar');
        expect(p).not.toContain('"Oi, Elaine! Tudo bem?"');
        expect(p).not.toContain('que é do comercial da ChatClean');
    });

    it('CA-005: LP parcial e Continuar tambem continuam sem cumprimentar', () => {
        const lead = aberta(lp('parcial'), [SAUDACAO_DO_ANUNCIO, TEMPLATE_PARCIAL]);
        expect(primeiraResposta(lead, 'Oii')).toMatch(PROIBE);
        lead.clicouContinuar = true;
        const continuar = primeiraResposta(lead, 'Continuar');
        expect(continuar).toMatch(PROIBE);
        expect(continuar).toContain('clicou no botão "Continuar"');
    });

    it('CA-005: lead do anuncio sem formulario: reage ao que disse e vai a pergunta, sem o "Oi! Tudo bem?"', () => {
        const lead = aberta({ caminho: 'sem_info' }, [SAUDACAO_DO_ANUNCIO]);
        const p = primeiraResposta(lead, 'Olá! Posso saber mais informações sobre isto?', { campo: 'equipe', pergunta: 'quem atende' });
        expect(p).toMatch(PROIBE);
        expect(p).toContain('SEM cumprimentar');
        expect(p).not.toContain('"Oi! Tudo bem? Que bom que você chamou"');
        expect(p).toContain('quem responde o WhatsApp da empresa hoje');
    });

    it('CA-006: sem mensagem automatica, a abertura fica como antes', () => {
        const p = primeiraResposta({ conversationHistory: [], formulario: { caminho: 'sem_info' } }, 'oi', { campo: 'equipe', pergunta: 'quem atende' });
        expect(p).not.toMatch(PROIBE);
        expect(p).toContain('"Oi! Tudo bem? Que bom que você chamou"');
        const form = primeiraResposta({ conversationHistory: [], formulario: lp('completo'), nome: 'Elaine' });
        expect(form).toContain('"Oi, Elaine! Tudo bem?"');
    });

    it('CA-006: depois que a IA respondeu, a linha da conversa aberta some', () => {
        const lead = aberta(lp('completo'), [SAUDACAO_DO_ANUNCIO, TEMPLATE_COMPLETO]);
        lead.conversationHistory.push({ role: 'user', content: 'Quero conhecer' }, { role: 'assistant', content: 'Bora! Vi seu diagnóstico.' });
        expect(primeiraResposta(lead, 'sou eu que decido')).not.toMatch(PROIBE);
    });
});

describe('resumo do plantao', () => {
    it('CA-007: a mensagem automatica aparece como automatica, nao como fala da IA', () => {
        const prompt = promptResumoDoPlantao({
            historico: [
                { role: 'assistant', content: SAUDACAO_DO_ANUNCIO, autor: 'automacao' },
                { role: 'user', content: 'Quero conhecer' },
                { role: 'assistant', content: 'Bora!' }
            ]
        });
        expect(prompt).toContain('Mensagem automática: Oi. Vi que você chamou');
        expect(prompt).toContain('IA: Bora!');
        expect(prompt).not.toContain('IA: Oi. Vi que você chamou');
    });
});
