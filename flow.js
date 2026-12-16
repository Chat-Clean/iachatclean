// =============================================================
//  FLOW — lógica PURA do fluxo de qualificação do SDR.
//  Compartilhada entre o servidor (index.js) e o tester local
//  (test-chat.js) para não haver drift. Sem I/O, sem OpenAI.
// =============================================================

// Ordem oficial do fluxo (spec 0005, playbook dez/2026 secao 03): quatro
// etapas, nesta ordem. Contexto (quem atende o WhatsApp e o ramo), dor,
// decisao e momento. O nome da empresa deixou de ser perguntado: entra quando
// o lead fala ou vem do formulario.
const CAMPOS = ['equipe', 'segmento', 'dor', 'decisor', 'urgencia'];

// No maximo 4 perguntas antes do convite (playbook). Contando a da abertura.
// Atingido o limite, a qualificacao vale como completa e a reuniao e oferecida.
const MAX_PERGUNTAS = 4;

// Nunca PERGUNTADOS, mas capturados quando o cliente fala por conta propria:
// alimentam o gancho de case, a nota da equipe e o nome usado na conversa.
// cargo: perguntado so na triagem da pagina do numero (spec 0013).
const CAMPOS_SO_CAPTURA = ['nome', 'empresa', 'duvidaPrincipal', 'objetivo', 'cidadeEstado', 'canais', 'volume', 'cargo'];

const CAMPOS_APLICAVEIS = [...CAMPOS, ...CAMPOS_SO_CAPTURA];

const PERGUNTAS = {
    equipe:   'Pergunte quem responde o WhatsApp da empresa hoje: ele sozinho ou uma equipe (e quantas pessoas).',
    segmento: 'Pergunte o ramo da empresa ("Qual é o ramo da empresa?"). Se o nome da empresa ou o ofício já entrega o ramo, não pergunte.',
    dor:      'Pergunte o que mais pesa hoje no atendimento, com duas opções fáceis (ex.: "a demora pra responder ou cliente que some sem resposta?").',
    decisor:  'Pergunte quem decide isso ("Quem decide isso aí, você ou mais alguém?"). Se ele trabalha sozinho, já está respondido.',
    urgencia: 'Pergunte se é pra resolver agora ou pros próximos meses.'
};

// Quantas perguntas do funil o bot ja fez neste atendimento.
function perguntasFeitas(leadData) {
    return Object.values(leadData.tentativas || {}).reduce((s, n) => s + n, 0);
}

// Quantas vezes o bot insiste num campo antes de desistir dele.
// Antes disto o funil TRAVAVA: o lead que se recusasse a informar a empresa
// deixava o campo null para sempre, `qualificacaoCompleta` nunca virava true e
// o passo 7 (encaminhar ao especialista) NUNCA disparava. O lead respondia
// tudo o mais e mesmo assim não era passado ao comercial.
const MAX_TENTATIVAS = 2;

// Registra que o bot vai perguntar este campo AGORA. Precisa ser chamado uma
// única vez por turno — por isso é separado de determinarProximoCampo, que é
// consultado mais de uma vez no mesmo turno e não pode contar duas vezes.
function registrarTentativa(leadData, campo) {
    if (!campo) return;
    leadData.tentativas = leadData.tentativas || {};
    leadData.tentativas[campo] = (leadData.tentativas[campo] || 0) + 1;
}

// true se já insistimos o suficiente e o campo deve ser dado como recusado.
function campoDesistido(leadData, campo, max = MAX_TENTATIVAS) {
    const n = (leadData.tentativas && leadData.tentativas[campo]) || 0;
    return n >= max;
}

// Campos que ficaram sem resposta depois de insistir. Vão para o resumo da
// equipe como "não informado", em vez de sumirem em silêncio.
function camposDesistidos(leadData, max = MAX_TENTATIVAS) {
    return CAMPOS.filter((c) => !leadData[c] && campoDesistido(leadData, c, max));
}

// State machine: retorna o próximo campo a coletar (com a instrução p/ o modelo)
// ou null quando a qualificação está completa (marca leadData.qualificacaoCompleta).
// Um campo já insistido MAX_TENTATIVAS vezes é pulado — o funil segue em frente.
// opcoes.campos e opcoes.perguntas trocam o roteiro (spec 0013: triagem da
// pagina do numero); sem eles, o funil de sempre.
function determinarProximoCampo(leadData, opcoes = {}) {
    const max = opcoes.maxTentativas || MAX_TENTATIVAS;
    const limite = opcoes.maxPerguntas || MAX_PERGUNTAS;
    const campos = opcoes.campos || CAMPOS;
    const perguntas = opcoes.perguntas || PERGUNTAS;
    if (perguntasFeitas(leadData) >= limite) {
        leadData.qualificacaoCompleta = true;
        return null;
    }
    for (const campo of campos) {
        if (leadData[campo]) continue;
        if (campoDesistido(leadData, campo, max)) continue;
        return { campo, pergunta: perguntas[campo] };
    }
    leadData.qualificacaoCompleta = true;
    return null;
}

// Aplica os campos extraídos ao leadData. Por padrão NÃO sobrescreve o que já
// foi coletado — exceto os campos que o cliente está CORRIGINDO explicitamente
// (extraido.correcao = lista de campos, ex.: "na verdade a empresa é X").
function aplicarCampos(leadData, extraido) {
    if (!extraido) return;
    const correcoes = Array.isArray(extraido.correcao) ? extraido.correcao : [];
    for (const c of CAMPOS_APLICAVEIS) {
        const v = extraido[c];
        if (v === null || v === undefined || v === '') continue;
        if (!leadData[c] || correcoes.includes(c)) {
            leadData[c] = v;
        }
    }
    // O nome da empresa costuma entregar o ramo sozinho. Preencher aqui evita
    // que determinarProximoCampo pergunte o obvio logo depois.
    if (leadData.empresa && !leadData.segmento) {
        const inferido = inferirSegmentoDaEmpresa(leadData.empresa);
        if (inferido) leadData.segmento = inferido;
    }
    // Autonomo: o oficio e o ramo, e ele mesmo atende e decide. "Sou instrutor
    // de transito, trabalho sozinho" responde tres etapas de uma vez.
    const oficio = /^aut[oô]nom[oa]\s*\(([^)]+)\)/i.exec(String(leadData.empresa || ''));
    if (oficio) {
        if (!leadData.segmento) leadData.segmento = oficio[1].trim();
        if (!leadData.equipe) leadData.equipe = 'só ele atende';
        if (!leadData.decisor) leadData.decisor = 'ele mesmo';
    }
}

// Palavras que, sozinhas no NOME DA EMPRESA, ja entregam o ramo. Lista propria e
// mais restrita que SEGMENTO_KEYWORDS: aqui o casamento e por palavra INTEIRA,
// para "Motorola" nao virar automotivo por causa de "moto".
const SEGMENTO_POR_NOME = {
    energia_solar: ['solar', 'fotovoltaica', 'fotovoltaico', 'energia solar'],
    saude:         ['clinica', 'clínica', 'consultorio', 'consultório', 'odontologia', 'odontologica', 'odontológica', 'dentista', 'laboratorio', 'laboratório', 'hospital', 'farmacia', 'farmácia', 'estetica', 'estética', 'fisioterapia', 'psicologia', 'veterinaria', 'veterinária'],
    varejo:        ['loja', 'lojas', 'supermercado', 'mercadinho', 'boutique', 'papelaria', 'livraria', 'otica', 'ótica', 'joalheria', 'floricultura', 'magazine', 'distribuidora'],
    automotivo:    ['concessionaria', 'concessionária', 'oficina', 'autopecas', 'autopeças', 'auto pecas', 'auto peças', 'funilaria', 'lava jato', 'motopecas', 'motopeças'],
    alimentacao:   ['pizzaria', 'restaurante', 'lanchonete', 'padaria', 'confeitaria', 'hamburgueria', 'churrascaria', 'cafeteria', 'sorveteria', 'doceria', 'pastelaria', 'marmitaria', 'acai', 'açai', 'açaí'],
    servicos:      ['cartorio', 'cartório', 'contabilidade', 'advocacia', 'advogados', 'corretora', 'seguros', 'imobiliaria', 'imobiliária', 'consultoria', 'despachante', 'barbearia', 'salao', 'salão', 'academia', 'grafica', 'gráfica', 'transportadora', 'construtora']
};

// Rotulo legivel gravado no campo `segmento` quando ele foi deduzido do nome.
const SEGMENTO_ROTULOS = {
    energia_solar: 'energia solar',
    saude:         'saúde',
    varejo:        'varejo',
    automotivo:    'automotivo',
    alimentacao:   'alimentação',
    servicos:      'serviços'
};

// "Pizzaria 3 Irmaos" ja diz o ramo. Perguntar o segmento depois disso soa
// desatento e irrita o cliente — era a queixa que originou esta funcao.
// Casa por palavra INTEIRA (ou expressao exata, quando o termo tem espaco).
function inferirSegmentoDaEmpresa(empresa) {
    if (!empresa) return null;
    const t = String(empresa).toLowerCase();
    const palavras = t.split(/[^0-9a-zà-ÿ]+/).filter(Boolean);
    for (const [key, termos] of Object.entries(SEGMENTO_POR_NOME)) {
        for (const termo of termos) {
            const casou = termo.includes(' ') ? t.includes(termo) : palavras.includes(termo);
            if (casou) return SEGMENTO_ROTULOS[key];
        }
    }
    return null;
}

// Detecta a chave de segmento (para o gancho de case) por palavras-chave.
const SEGMENTO_KEYWORDS = {
    energia_solar: ['solar', 'energia solar', 'fotovoltaic', 'painel solar', 'placa solar'],
    saude:         ['clinic', 'clínica', 'consultório', 'consultorio', 'dentist', 'odonto', 'médic', 'medic', 'saúde', 'saude', 'estética', 'estetica', 'hospital'],
    varejo:        ['loja', 'varejo', 'e-commerce', 'ecommerce', 'comércio', 'comercio', 'supermercado', 'store', 'roupa', 'moda'],
    automotivo:    ['moto', 'carro', 'veícul', 'veicul', 'concessionária', 'concessionaria', 'automotiv', 'oficina'],
    alimentacao:   ['bolo', 'confeitaria', 'restaurante', 'lanchonete', 'pizzaria', 'delivery', 'food', 'comida', 'padaria'],
    servicos:      ['cartório', 'cartorio', 'seguro', 'corretora', 'bpo', 'contabilidade', 'advocacia', 'escritório', 'escritorio', 'consultoria']
};
function detectarSegmento(texto) {
    if (!texto) return null;
    const t = texto.toLowerCase();
    for (const [key, kws] of Object.entries(SEGMENTO_KEYWORDS)) {
        if (kws.some(kw => t.includes(kw))) return key;
    }
    return null;
}

// Intencao de reuniao NESTA mensagem: pedido explicito ou interesse em avancar.
// A extracao marca "quero marcar com um especialista" como querFalarComHumano E
// querAgendar; e isto que separa esse caso de "quero falar com uma pessoa".
function pediuReuniaoAgora(extraido) {
    return Boolean(extraido && (extraido.querAgendar || extraido.demonstrouInteresse));
}

// Quando oferecer a agenda do time. Antes so havia dois gatilhos, fim da
// qualificacao ou pedido explicito: o lead que dizia "gostei, quero contratar"
// seguia no questionario. O interesse fica guardado no lead. Recusou a
// reuniao: so um pedido explicito volta a oferecer.
// Preco, teste, app ou integracao que so o especialista responde com certeza
// (spec 0003, CA-010 e CA-011): a resposta e "o especialista mostra na reuniao",
// e a reuniao e oferecida em seguida.
function pedeEspecialista(extraido) {
    return Boolean(extraido && (extraido.duvidaParaEspecialista || extraido.objecao === 'preco'));
}

// Objecoes que o playbook responde com o convite (secao 04): "me manda um
// material" e "agora nao tenho tempo" fecham com dois horarios.
const OBJECOES_COM_CONVITE = ['quer_material', 'sem_tempo'];

// Atalho para o convite (spec 0005, playbook secao 03): o lead perguntou preco,
// pediu demonstracao, quis saber como funciona ou disse que tem pressa. Pula as
// etapas que faltam. "Gostei" ou "tenho interesse" sozinhos NAO sao atalho:
// 25 das 48 reunioes do diagnostico foram marcadas sem qualificar.
function atalhoParaConvite(extraido) {
    return Boolean(extraido && (
        extraido.atalhoConvite ||
        pedeEspecialista(extraido) ||
        OBJECOES_COM_CONVITE.includes(extraido.objecao)
    ));
}

function deveOferecerReuniao(leadData, extraido) {
    if (leadData.reuniaoAgendada || leadData.aguardandoEscolhaSlot) return false;
    if (extraido && extraido.querAgendar) return true;
    if (leadData.qualificacaoCompleta) return true;
    if (leadData.recusouReuniao) return false;
    return atalhoParaConvite(extraido);
}

// O lead perguntou algo junto ("quanto custa?", "me manda um material"): a
// duvida e respondida primeiro e a agenda vai logo depois, no mesmo turno. So o
// pedido explicito de reuniao recebe a agenda direto, sem resposta antes.
function ofertaDepoisDaResposta(leadData, extraido) {
    if (!deveOferecerReuniao(leadData, extraido)) return false;
    if (extraido && extraido.querAgendar) return false;
    return Boolean(extraido && (extraido.perguntou || atalhoParaConvite(extraido)));
}

module.exports = {
    CAMPOS,
    CAMPOS_SO_CAPTURA,
    CAMPOS_APLICAVEIS,
    PERGUNTAS,
    MAX_TENTATIVAS,
    MAX_PERGUNTAS,
    perguntasFeitas,
    atalhoParaConvite,
    determinarProximoCampo,
    registrarTentativa,
    campoDesistido,
    camposDesistidos,
    aplicarCampos,
    detectarSegmento,
    inferirSegmentoDaEmpresa,
    pedeEspecialista,
    pediuReuniaoAgora,
    deveOferecerReuniao,
    ofertaDepoisDaResposta
};
