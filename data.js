// =============================================================
//  DADOS DE NEGÓCIO — SDR Virtual ChatClean
//  Todo o conhecimento comercial e operacional que a IA usa.
//  A lógica (state machine, chamadas OpenAI) fica no index.js;
//  os prompts em prompts.js. Aqui só CONTEÚDO.
//
//  Fonte: CLAUDE.md do vault + Comercial/ (ICP, personas, objeções)
//  + Prompts/chatclean-sdr-virtual-v2.
// =============================================================

// -------------------------------------------------------------
//  A EMPRESA
// -------------------------------------------------------------
const EMPRESA_INFO = {
    nome: 'ChatClean',
    tagline: 'CRM Omnichannel com Inteligência Artificial',
    descricao: 'Plataforma de CRM completo, atendimento multicanal, automações e inteligência artificial — tudo em um único lugar.',
    localizacao: 'Natal — Rio Grande do Norte (operação na Arena das Dunas). Atende empresas de todo o Brasil de forma 100% digital.',
    horarioSuporte: 'Segunda a sexta, em horário comercial. Não há suporte 24h nem em fins de semana.',
    site: 'chatclean.com.br'
};

// -------------------------------------------------------------
//  O QUE A PLATAFORMA FAZ (base de conhecimento do bot)
// -------------------------------------------------------------
const RECURSOS = {
    canais: 'WhatsApp pela API Oficial da Meta (WhatsApp Business API / WABA), sempre dentro das regras da Meta, Instagram (Direct, comentários e chatbot), Facebook, Telegram, Webchat (chat no site) e integrações via Webhook e n8n.',
    crm: 'CRM completo: cadastro de contatos e empresas com campos personalizados, histórico centralizado de todas as conversas, organização por etiquetas/status/origem/segmento, pipelines de vendas em kanban com etapas personalizáveis, registro de oportunidades com valor e responsável, tarefas, lembretes, follow-ups e relatórios de conversão.',
    whatsapp: 'Multiatendimento (vários atendentes no mesmo número), chatbot de triagem e fluxos, disparo em massa (campanhas, avisos, lembretes) dentro das regras da Meta, agendamento de mensagens e histórico detalhado por cliente.',
    instagram: 'Atendimento no Direct com IA, resposta automática a comentários em posts com abertura de Direct e chatbot completo — praticamente tudo que existe no WhatsApp existe no Instagram.',
    ia: 'A plataforma usa inteligência artificial (baseada em GPT-4o) para sugerir respostas, apoiar textos e automatizar fluxos quando configurado. Também é possível integrar uma IA externa dedicada ao número do cliente.',
    automacoes: 'Agendamento de mensagens em qualquer canal, fluxos automáticos baseados em eventos (novo lead, mudança de etapa) e integração com praticamente qualquer plataforma via Webhook e n8n.',
    suporte: 'Cada cliente tem um grupo exclusivo com 3 a 4 pessoas do time ChatClean. Funciona de segunda a sexta em horário comercial.'
};

// -------------------------------------------------------------
//  SEGMENTOS QUE MAIS CONVERTEM (do ICP — base real de clientes)
//  Usado para o bot reconhecer o segmento do lead e conectar com um case.
// -------------------------------------------------------------
const SEGMENTOS = {
    energia_solar:  { nome: 'Energia Solar', gancho: 'Ciclo de venda consultivo com muitos leads frios de anúncio — a IA qualifica antes de chegar no vendedor.' },
    saude:          { nome: 'Saúde / Clínicas', gancho: 'Agendamento e confirmação de consulta em alto volume, sem sobrecarregar a recepção.' },
    varejo:         { nome: 'Varejo / E-commerce', gancho: 'Atendimento, catálogo e pós-venda centralizados no WhatsApp e no Instagram.' },
    automotivo:     { nome: 'Automotivo / Motos', gancho: 'Concessionárias multi-loja distribuindo leads por departamento com IA.' },
    alimentacao:    { nome: 'Alimentação / Confeitaria', gancho: 'Pedidos e encomendas recorrentes organizados em um só lugar.' },
    servicos:       { nome: 'Serviços (cartório, seguros, BPO)', gancho: 'Processos padronizados e muita dúvida repetitiva que o bot resolve sozinho.' }
};

// -------------------------------------------------------------
//  BIBLIOTECA DE OBJEÇÕES (respostas consultivas — sem revelar preço)
//  O bot conhece isto para responder com segurança, mas NUNCA abre valores:
//  qualifica a dor e encaminha para o especialista fechar.
// -------------------------------------------------------------
// Playbook do agente comercial (ORB, dez/2026, secao 04): resposta curta,
// ligada ao caso do lead. Preco, material e sem tempo disparam o convite: o
// prompt avisa (ofertaDeReuniaoEmSeguida) para a resposta nao fechar com pergunta.
const OBJECOES = {
    preco: 'Nunca passar valor, faixa ou "a partir de". Diga que o valor depende de quantas pessoas atendem e do que ele quer automatizar, e que o especialista monta a proposta certa pro caso dele.',
    quer_material: 'Diga que melhor que material genérico é ver no caso dele, numa conversa rápida com o especialista. Não prometa enviar material.',
    sem_tempo: 'Diga "Tranquilo, é uma conversa rápida" e que dá pra escolher um horário cedo ou no fim do dia.',
    ja_usa_outra: 'Reconheça sem falar mal da outra ferramenta e pergunte o que ela ainda não resolve pra eles.',
    preciso_pensar: 'Diga "Claro" e pergunte se ficou alguma dúvida que você possa tirar agora. Uma tentativa só.',
    concorrente_barato: 'A ChatClean junta atendimento multicanal, CRM e IA com suporte humano dedicado, não é só um chatbot de fluxo fixo. Não cite preço.',
    ia_robotica: 'A IA conversa no tom do WhatsApp, com respostas curtas, e passa para uma pessoa do time a qualquer momento.',
    publico_mais_velho: 'Quem prefere falar com gente é passado para uma pessoa do time. A automação cuida do repetitivo (horário, endereço, agendamento).',
    ja_tenho_whatsapp: 'A ChatClean não substitui o WhatsApp, ela potencializa: API Oficial com vários atendentes no mesmo número, distribuição por setor, IA e relatório. O WhatsApp Business comum não faz isso.',
    medo_de_nao_funcionar: 'Dá pra começar pequeno, medir tempo de resposta e conversão, e ajustar. O especialista mostra casos do mesmo ramo na reunião.'
};

// -------------------------------------------------------------
//  DEPARTAMENTOS DE TRANSFERÊNCIA (padrão ChatClean)
//  O sinal enviado ao CRM é "Transferir para o departamento [nome]".
// -------------------------------------------------------------
const DEPARTAMENTOS = {
    comercial: 'Comercial',   // lead qualificado, quer fechar / ver proposta
    suporte:   'Suporte',     // reclamação ou problema técnico de cliente atual
    cs:        'Customer Success' // dúvidas de uso de cliente já ativo
};

// -------------------------------------------------------------
//  CAMPOS DE QUALIFICAÇÃO (checklist BANT adaptado do ICP)
//  Ordem do fluxo SDR. O index.js usa isto na state machine.
// -------------------------------------------------------------
const CAMPOS_QUALIFICACAO = [
    'objetivo', 'nome', 'empresa', 'segmento', 'cidadeEstado',
    'canais', 'volume', 'dor', 'urgencia', 'decisor'
];

module.exports = {
    EMPRESA_INFO,
    RECURSOS,
    SEGMENTOS,
    OBJECOES,
    DEPARTAMENTOS,
    CAMPOS_QUALIFICACAO
};
