// =============================================================
//  LEAD DO FORMULARIO (spec 0004, playbook dez/2026 secao 01)
//
//  Antes da primeira mensagem a IA confere o que ja sabe do lead e escolhe um
//  de tres caminhos:
//    completo  -> preencheu o diagnostico inteiro: abre com as respostas dele
//    parcial   -> comecou e parou no meio: pede so o que falta
//    sem_info  -> chamou direto: abertura com uma pergunta simples
//
//  Entrada: o JSON de ia_lead_formulario (Supabase) ou null. As respostas da
//  LP chegam em codigo ("2-5", "demora_resposta"); aqui viram o texto que o
//  lead escolheu na tela. Codigo desconhecido passa como veio.
//
//  Modulo puro: sem I/O, sem process.env.
// =============================================================

const FUNIS = {
    chatclean_lp_quiz: 'LP principal (diagnóstico)',
    chatclean_lp_black: 'LP Black November',
    chatclean_lp_disparos: 'página de disparos em massa'
};
const FUNIL_DE_DISPAROS = 'chatclean_lp_disparos';

const ATENDENTES = {
    '1': 'só ele atende',
    '2-5': '2 a 5 pessoas atendendo',
    '6-10': '6 a 10 pessoas atendendo',
    '11+': 'mais de 10 pessoas atendendo',
    '11-20': '11 a 20 pessoas atendendo',
    '21+': 'mais de 20 pessoas atendendo'
};

const VOLUME = {
    ate_50: 'até 50 atendimentos por dia',
    '50_100': '50 a 100 atendimentos por dia',
    mais_100: 'mais de 100 atendimentos por dia',
    nao_sei: 'não sabe quantos atendimentos por dia'
};

const SEGMENTO = {
    advocacia: 'escritório de advocacia',
    industria: 'indústria',
    varejo: 'varejo / loja',
    mercado: 'mercado / supermercado',
    saude: 'clínica / saúde',
    servicos: 'serviços',
    outro: null // "Outro" nao diz o ramo: fica como nao respondido
};

const DOR = {
    nao_sei_conversao: 'não sabe quantos leads viram vendas',
    demora_resposta: 'a equipe demora para responder',
    sem_acompanhamento: 'não consegue acompanhar todos os atendimentos',
    falta_organizacao: 'perde clientes por falta de organização',
    quero_automatizar: 'quer automatizar parte do atendimento',
    fora_horario: 'perde quem chama fora do horário',
    base_parada: 'tem uma base de contatos parada',
    // Opcoes da LP desde 16/12
    ver_atendimento: 'quer saber o que acontece no atendimento',
    demora_whatsapp: 'perde cliente por demora no WhatsApp',
    ia_atendimento: 'quer colocar IA para atender os clientes',
    disparo_base: 'quer fazer disparos em massa para a base de clientes',
    api_oficial: 'quer o WhatsApp oficial da empresa, sem risco de bloqueio'
};

// Perguntas proprias da pagina de disparos (spec 0015).
const BASE = {
    ate_500: 'até 500 contatos',
    '500_2000': '500 a 2 mil contatos',
    '2000_10000': '2 mil a 10 mil contatos',
    '10000+': 'mais de 10 mil contatos',
    nao_sei: 'não sabe o tamanho da base'
};
const OBJETIVO_DO_DISPARO = {
    reativar: 'trazer de volta quem parou de comprar',
    promocao: 'divulgar promoções e lançamentos',
    orcamento: 'retomar orçamentos que não fecharam',
    avisos: 'avisar e lembrar clientes (agenda, entrega, cobrança)'
};

// Cargo (LP principal desde 02/12). Dono e autonomo respondem "quem decide".
const CARGO = {
    dono_socio: 'dono ou sócio',
    gestor: 'gerente ou coordenador',
    atendente_vendedor: 'atendente ou vendedor',
    autonomo: 'autônomo, trabalha sozinho',
    sem_empresa: null
};
const CARGO_QUE_DECIDE = ['dono_socio', 'autonomo'];

function traduz(mapa, codigo) {
    if (codigo === null || codigo === undefined || codigo === '') return null;
    return Object.prototype.hasOwnProperty.call(mapa, codigo) ? mapa[codigo] : String(codigo);
}

function texto(v, max = 80) {
    if (v === null || v === undefined) return null;
    const s = String(v).replace(/\s+/g, ' ').trim();
    return s ? s.slice(0, max) : null;
}

// Nome do formulario: so se parecer nome de gente (sem numero).
function nomeDoFormulario(nome) {
    const s = texto(nome, 60);
    if (!s || /\d/.test(s) || s.length < 2) return null;
    return s;
}

// Respostas do formulario nativo da Meta: { "pergunta": "resposta" } livre.
function respostasDaMeta(respostas) {
    if (!respostas || typeof respostas !== 'object') return [];
    return Object.entries(respostas)
        .map(([k, v]) => [texto(String(k).replace(/_/g, ' '), 60), texto(Array.isArray(v) ? v.join(', ') : v, 80)])
        .filter(([k, v]) => k && v)
        .slice(0, 6);
}

// JSON da funcao -> leitura do lead. Sempre devolve um objeto com `caminho`.
function lerFormulario(dados) {
    if (!dados || typeof dados !== 'object') return { caminho: 'sem_info' };

    if (dados.fonte === 'meta') {
        return {
            caminho: 'completo',
            fonte: 'meta',
            quando: texto(dados.quando) || null,
            origem: 'formulário do anúncio na Meta' + (texto(dados.formulario) ? ` ("${texto(dados.formulario)}")` : ''),
            nome: nomeDoFormulario(dados.nome),
            respostasLivres: respostasDaMeta(dados.respostas)
        };
    }

    // Desqualificado na LP ("Nao tenho empresa"): nao ha diagnostico para
    // retomar; a IA abre como lead sem informacao.
    if (dados.stage === 'disqualified') return { caminho: 'sem_info', desqualificado: true };

    return {
        caminho: dados.completo ? 'completo' : 'parcial',
        fonte: 'lp',
        quando: texto(dados.quando) || null,
        origem: traduz(FUNIS, dados.funil) || 'LP da ChatClean',
        nome: nomeDoFormulario(dados.nome),
        empresa: texto(dados.empresa),
        cargo: traduz(CARGO, dados.cargo),
        decide: CARGO_QUE_DECIDE.includes(dados.cargo),
        equipe: traduz(ATENDENTES, dados.atendentes),
        volume: traduz(VOLUME, dados.volume),
        segmento: traduz(SEGMENTO, dados.segmento),
        dor: traduz(DOR, dados.dor),
        // So a pagina de disparos preenche estes tres.
        disparos: dados.funil === FUNIL_DE_DISPAROS,
        base: traduz(BASE, dados.base),
        objetivoDisparo: traduz(OBJETIVO_DO_DISPARO, dados.objetivo)
    };
}

// Itens do formulario para mostrar ao modelo e na nota ("Equipe: 2 a 5 ...").
function respostasDoFormulario(form) {
    if (!form) return [];
    const itens = [
        form.empresa ? ['Empresa', form.empresa] : null,
        form.cargo ? ['Cargo', form.cargo] : null,
        form.segmento ? ['Segmento', form.segmento] : null,
        form.equipe ? ['Equipe', form.equipe] : null,
        form.volume ? ['Volume', form.volume] : null,
        form.dor ? ['O que quer resolver', form.dor] : null,
        form.base ? ['Tamanho da base', form.base] : null,
        form.objetivoDisparo ? ['Objetivo dos disparos', form.objetivoDisparo] : null
    ].filter(Boolean);
    return itens.concat(form.respostasLivres || []);
}

// Aplica a leitura ao estado do atendimento. Nao sobrescreve o que o lead ja
// disse na conversa. O nome do formulario conta como nome dito pelo lead (o
// playbook manda usar o nome do formulario ou da conversa).
function aplicarFormulario(leadData, form) {
    leadData.formulario = form;
    if (form.caminho === 'sem_info') return leadData;
    if (form.nome && !leadData.nome) {
        leadData.nome = form.nome;
        leadData.nomeDito = true;
    }
    if (form.empresa && !leadData.empresa) leadData.empresa = form.empresa;
    if (form.segmento && !leadData.segmento) leadData.segmento = form.segmento;
    if (form.dor && !leadData.dor) leadData.dor = form.dor;
    if (form.volume && !leadData.volume) leadData.volume = form.volume;
    if (form.equipe && !leadData.equipe) leadData.equipe = form.equipe;
    // Dono ou autonomo: "quem decide" ja esta respondido, o funil pula a pergunta.
    if (form.decide && !leadData.decisor) leadData.decisor = 'ele mesmo';
    return leadData;
}

module.exports = { lerFormulario, aplicarFormulario, respostasDoFormulario };
