import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { SYSTEM_SDR, promptResposta, promptExtracao } = require('../../prompts.js');
const { OBJECOES } = require('../../data.js');

// Spec 0005: itens 6 a 17 da frente IA do war room de Growth (playbook ORB, dez/2026).
const EXP = { aberto: true, proximoExpediente: 'amanhã às 9h' };
const montar = (leadData, extra = {}) => promptResposta({
    isInicioConversa: false, mensagemSanitizada: 'ok', proximoCampo: { campo: 'dor', pergunta: 'PERGUNTA_PENDENTE' },
    leadData: { conversationHistory: [{ role: 'assistant', content: 'oi' }], ...leadData }, expediente: EXP, ...extra
});

describe('item 6: quatro etapas no prompt', () => {
    it('fluxo com contexto, dor, decisao e momento, no maximo 4 perguntas', () => {
        expect(SYSTEM_SDR).toMatch(/no máximo 4 perguntas antes do convite/);
        expect(SYSTEM_SDR).toMatch(/1\) Contexto/);
        expect(SYSTEM_SDR).toMatch(/2\) Dor/);
        expect(SYSTEM_SDR).toMatch(/3\) Decisão/);
        expect(SYSTEM_SDR).toMatch(/4\) Momento/);
        expect(SYSTEM_SDR).toMatch(/NUNCA pergunte nome, nome da empresa/);
    });

    it('extracao pede equipe e o oficio do autonomo como ramo', () => {
        const p = promptExtracao({ mensagemSanitizada: 'sou eu sozinho', campoAtual: 'equipe' });
        expect(p).toMatch(/- equipe:/);
        expect(p).toMatch(/o ramo é o ofício/);
    });

    it('abertura sem formulario: se o lead ja contou quem atende, pergunta a proxima etapa', () => {
        const p = promptResposta({
            isInicioConversa: true, mensagemSanitizada: 'tenho uma clinica com 3 atendentes',
            proximoCampo: { campo: 'dor', pergunta: 'PERGUNTA_DA_DOR' },
            leadData: { conversationHistory: [] }, expediente: EXP
        });
        expect(p).toMatch(/PERGUNTA_DA_DOR/);
        expect(p).not.toMatch(/quem responde o WhatsApp da empresa hoje, você ou uma equipe\?" \(pode variar/);
    });

    it('abertura sem formulario e sem contexto segue com a pergunta de quem atende', () => {
        const p = promptResposta({
            isInicioConversa: true, mensagemSanitizada: 'oi',
            proximoCampo: { campo: 'equipe', pergunta: 'x' },
            leadData: { conversationHistory: [] }, expediente: EXP
        });
        expect(p).toMatch(/quem responde o WhatsApp da empresa hoje, você ou uma equipe\?/);
    });
});

describe('item 8: atalho para o convite na extracao', () => {
    it('demonstracao, como funciona, proposta e pressa; gostei sozinho nao', () => {
        const p = promptExtracao({ mensagemSanitizada: 'como funciona?', campoAtual: 'dor' });
        expect(p).toMatch(/- atalhoConvite:/);
        expect(p).toMatch(/nem para "gostei" ou "tenho interesse" sozinhos/);
    });
});

describe('item 9: objecoes do playbook', () => {
    it('extracao reconhece material e outra ferramenta', () => {
        const p = promptExtracao({ mensagemSanitizada: 'me manda um material', campoAtual: 'dor' });
        expect(p).toMatch(/"quer_material"/);
        expect(p).toMatch(/"ja_usa_outra"/);
    });

    it('ja usa outra ferramenta vira a pergunta de dor, sem a pendente junto', () => {
        const p = montar({ objecaoAtiva: 'ja_usa_outra' });
        expect(p).toMatch(/o que ela ainda não resolve/);
        expect(p).not.toMatch(/PERGUNTA_PENDENTE/);
    });

    it('com a dor ja conhecida, ja usa outra so contorna e segue o funil', () => {
        const p = montar({ objecaoAtiva: 'ja_usa_outra', dor: 'demora' });
        expect(p).toMatch(/PERGUNTA_PENDENTE/);
    });

    it('vou pensar: uma tentativa; na segunda nao insiste nem pergunta', () => {
        expect(montar({ objecaoAtiva: 'preciso_pensar' })).toMatch(/alguma dúvida que você possa tirar agora/);
        const segunda = montar({ objecaoAtiva: 'preciso_pensar', pensarDeNovo: true });
        expect(segunda).toMatch(/NÃO insista nem faça outra pergunta/);
        expect(segunda).not.toMatch(/PERGUNTA_PENDENTE/);
    });

    it('preco nunca com valor e sem a ancora antiga', () => {
        expect(OBJECOES.preco).toMatch(/Nunca passar valor/);
        expect(OBJECOES.preco).not.toMatch(/Quanto vale/);
    });

    it('nenhuma objecao fala em emoji', () => {
        for (const t of Object.values(OBJECOES)) expect(t).not.toMatch(/emoji/);
    });
});

describe('item 16: checklist antes de cada mensagem', () => {
    it('as 8 perguntas do playbook estao no prompt', () => {
        expect(SYSTEM_SDR).toMatch(/CHECKLIST ANTES DE CADA MENSAGEM/);
        for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) expect(SYSTEM_SDR).toMatch(new RegExp('\\n' + n + '\\. '));
        expect(SYSTEM_SDR).toMatch(/Tem valor ou preço\? Se tiver, tire/);
    });
});
