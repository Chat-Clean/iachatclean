import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { aplicarCampos, determinarProximoCampo, inferirSegmentoDaEmpresa } = require('../../flow.js');

// Queixa real do cliente: o lead diz "Pizzaria 3 Irmaos" e o bot pergunta em
// seguida qual e o segmento da empresa. Perguntar o obvio irrita.
describe('segmento deduzido do nome da empresa', () => {
    it('deduz o ramo quando o nome entrega ("Pizzaria 3 Irmaos")', () => {
        expect(inferirSegmentoDaEmpresa('Pizzaria 3 Irmãos')).toBe('alimentação');
    });

    it('cobre os demais ramos da lista', () => {
        expect(inferirSegmentoDaEmpresa('Clínica Sorriso')).toBe('saúde');
        expect(inferirSegmentoDaEmpresa('Oficina do Paulo')).toBe('automotivo');
        expect(inferirSegmentoDaEmpresa('Loja Bom Preço')).toBe('varejo');
        expect(inferirSegmentoDaEmpresa('Barbearia do Zé')).toBe('serviços');
        expect(inferirSegmentoDaEmpresa('Solar Nordeste')).toBe('energia solar');
    });

    it('casa por palavra inteira: "Motorola" nao vira automotivo', () => {
        expect(inferirSegmentoDaEmpresa('Motorola')).toBe(null);
        expect(inferirSegmentoDaEmpresa('Solaris Tecnologia')).toBe(null);
    });

    it('nome sem pista nao deduz nada', () => {
        expect(inferirSegmentoDaEmpresa('Silva & Filhos')).toBe(null);
        expect(inferirSegmentoDaEmpresa('')).toBe(null);
        expect(inferirSegmentoDaEmpresa(null)).toBe(null);
    });

    // Spec 0005: o ramo voltou a ser etapa (contexto), mas so quando o nome nao
    // o entrega. A primeira pergunta e quem atende o WhatsApp.
    it('pergunta quem atende primeiro', () => {
        expect(determinarProximoCampo({}).campo).toBe('equipe');
    });

    it('nome que entrega o ramo preenche o segmento e pula para a dor', () => {
        const lead = {};
        aplicarCampos(lead, { empresa: 'Pizzaria 3 Irmãos', equipe: '3 pessoas' });
        expect(lead.segmento).toBe('alimentação');
        expect(determinarProximoCampo(lead).campo).toBe('dor');
    });

    it('nome sem pista nao deduz, e o ramo e perguntado', () => {
        const lead = {};
        aplicarCampos(lead, { empresa: 'Silva & Filhos', equipe: 'só ele' });
        expect(lead.segmento).toBeUndefined();
        expect(determinarProximoCampo(lead).campo).toBe('segmento');
    });

    it('autonomo: o oficio e o ramo, e ele atende e decide (exemplo do playbook)', () => {
        const lead = {};
        aplicarCampos(lead, { empresa: 'autônomo (instrutor de trânsito)' });
        expect(lead.segmento).toBe('instrutor de trânsito');
        expect(lead.equipe).toBe('só ele atende');
        expect(lead.decisor).toBe('ele mesmo');
        expect(determinarProximoCampo(lead).campo).toBe('dor');
    });

    it('nao sobrescreve o segmento que o cliente informou', () => {
        const lead = { segmento: 'energia solar' };
        aplicarCampos(lead, { empresa: 'Pizzaria 3 Irmãos' });
        expect(lead.segmento).toBe('energia solar');
    });

    it('o que o cliente diz tem prioridade sobre a deducao', () => {
        const lead = {};
        aplicarCampos(lead, { empresa: 'Pizzaria 3 Irmãos', segmento: 'delivery de massas' });
        expect(lead.segmento).toBe('delivery de massas');
    });
});
