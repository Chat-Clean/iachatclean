import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { traduzir, normalizarTipo } = require('../../src/infrastructure/chatclean/acl/tradutor.js');
const prompts = require('../../prompts.js');

// Botao "Continuar" do template de formulario incompleto (09/12/2026: o evento
// chegava como tipo "button", caia em "midia nao suportada" e o lead ficava
// sem resposta).
const PROXIMO = { campo: 'dor', pergunta: 'Pergunte o que mais pesa hoje no atendimento.' };
const PARCIAL = { caminho: 'parcial', origem: 'LP da ChatClean', nome: 'Ana Souza', empresa: 'Clinica Sorriso', equipe: '3 pessoas' };

describe('tipo do evento de botao', () => {
    it('respostas de botao e lista viram "button"', () => {
        for (const t of ['button', 'BUTTON', 'buttons_response', 'template_button_reply', 'interactive', 'list_response']) {
            expect(normalizarTipo(t)).toBe('button');
        }
    });
    it('os outros tipos nao mudam', () => {
        expect(normalizarTipo('chat')).toBe('text');
        expect(normalizarTipo('image')).toBe('image');
        expect(normalizarTipo('sticker')).toBe('sticker');
    });
    it('o texto do botao segue para a IA', () => {
        const r = traduzir({ number: '5521966868711', type: 'button', body: 'Continuar', id: 'm1' });
        expect(r.tipo).toBe('button');
        expect(r.texto).toBe('Continuar');
    });
});

describe('linha do "Continuar" no prompt', () => {
    it('formulario parcial: retoma de onde parou e pede so a proxima informacao', () => {
        const l = prompts.linhaContinuar(PARCIAL, PROXIMO);
        expect(l).toMatch(/Continuar/);
        expect(l).toMatch(/parou no meio/);
        expect(l).toMatch(/Clinica Sorriso/);
        expect(l).toMatch(/uma pergunta só/);
        expect(l).toContain(PROXIMO.pergunta);
        expect(l).toMatch(/NUNCA pergunte o que já está respondido/);
    });
    it('sem formulario achado: continua por aqui com a proxima pergunta', () => {
        const l = prompts.linhaContinuar({ caminho: 'sem_info' }, PROXIMO);
        expect(l).toMatch(/Não achamos as respostas/);
        expect(l).toContain(PROXIMO.pergunta);
    });
    it('nada faltando: nao faz pergunta do formulario', () => {
        expect(prompts.linhaContinuar(PARCIAL, null)).toMatch(/sem fazer pergunta/);
    });
    it('no prompt, a linha do Continuar substitui a do passo (uma pergunta so)', () => {
        const lead = { conversationHistory: [{ role: 'assistant', content: 'Oi!' }], formulario: PARCIAL, clicouContinuar: true, equipe: '3 pessoas' };
        const p = prompts.promptResposta({ isInicioConversa: false, mensagemSanitizada: 'Continuar', proximoCampo: PROXIMO, leadData: lead, expediente: { aberto: true } });
        expect(p).toMatch(/clicou no botão "Continuar"/);
        expect(p.split(PROXIMO.pergunta).length - 1).toBe(1);
    });
    it('sem o clique, o prompt nao fala do Continuar', () => {
        const lead = { conversationHistory: [{ role: 'assistant', content: 'Oi!' }], formulario: PARCIAL };
        const p = prompts.promptResposta({ isInicioConversa: false, mensagemSanitizada: 'oi', proximoCampo: PROXIMO, leadData: lead, expediente: { aberto: true } });
        expect(p).not.toMatch(/Continuar/);
    });
});
