// =============================================================
//  TRIAGEM DO NUMERO (spec 0013)
//
//  Pagina forms.chatclean.com.br/confirmar/: o lead confirma so o WhatsApp e
//  cai na conversa. A IA faz a triagem curta pedida pela Growth (16/12):
//  quantas pessoas atendem, cargo, empresa (ou @) e o que quer resolver, as
//  mesmas perguntas do formulario da LP. Nada de reuniao nem de rodizio de
//  vendedor: qualificado vai para o webhook da Growth (pela funcao
//  ia_redirect_registrar no Supabase), que distribui.
//
//  Qualificado: as quatro respostas, com empresa e duas ou mais pessoas
//  atendendo. "So eu" ou "nao tenho empresa" desqualificam, como na LP.
//
//  Modulo puro: sem I/O, sem process.env.
// =============================================================

const FUNIL = 'chatclean_lp_redirect';
// A pagina abre o WhatsApp com esta frase. Serve quando o numero nao foi
// achado no Supabase (falha de rede, numero digitado diferente).
const MARCA = /confirmei\s+meu\s+n[uú]mero/i;

const CAMPOS = ['equipe', 'cargo', 'empresa', 'dor'];
// Quatro perguntas e ate duas repeticoes (resposta que nao respondeu).
const MAX_PERGUNTAS = 6;

const OPCOES_DE_DOR = [
    'saber o que acontece no atendimento',
    'parar de perder cliente por demora no WhatsApp',
    'colocar IA para atender os clientes',
    'fazer disparos para a base de clientes',
    'ter o WhatsApp oficial da empresa, sem risco de bloqueio'
];

const PERGUNTAS = {
    equipe: 'Pergunte quantas pessoas respondem o WhatsApp da empresa hoje, contando com ele (só ele, 2 a 5, 6 a 10 ou mais de 10).',
    cargo: 'Pergunte qual é o cargo dele na empresa (dono ou sócio, gerente ou coordenador, atendente ou vendedor).',
    empresa: 'Pergunte o nome da empresa ou o @ do Instagram dela.',
    // Numeradas na mesma linha: cada quebra de linha vira um balao separado.
    dor: 'Pergunte o que ele quer resolver com mais urgência e dê as opções numeradas, todas na mesma linha (1) ... (2) ...: ' + OPCOES_DE_DOR.join('; ') + '.'
};

const MOTIVOS = {
    atendentes_1: 'atende sozinho',
    sem_empresa: 'não tem empresa',
    triagem_incompleta: 'não respondeu a triagem toda'
};

function ehLeadDoNumero(lead) {
    return Boolean(lead && lead.formulario && lead.formulario.caminho === 'redirecionamento');
}

// Primeira mensagem com a frase da pagina e sem formulario achado: e lead da
// pagina do numero mesmo assim. Devolve true quando marcou.
function marcarPelaMensagem(lead, texto) {
    if (!lead || ehLeadDoNumero(lead)) return false;
    const caminho = lead.formulario && lead.formulario.caminho;
    if (caminho && caminho !== 'sem_info') return false;
    if (!MARCA.test(String(texto || ''))) return false;
    lead.formulario = { caminho: 'redirecionamento', fonte: 'lp', origem: 'página do número', semRegistro: true };
    return true;
}

// Proxima pergunta da triagem, no formato do funil ({ campo, pergunta }), ou
// null quando acabou (completa ou no limite de perguntas).
function proximaPergunta(lead, determinarProximoCampo) {
    return determinarProximoCampo(lead, { campos: CAMPOS, perguntas: PERGUNTAS, maxPerguntas: MAX_PERGUNTAS });
}

// "so eu", "sozinho", "1", "uma pessoa", "apenas eu", "só ele".
function atendeSozinho(equipe) {
    const t = String(equipe || '').toLowerCase().trim();
    if (!t) return false;
    if (/^(1|um|uma)$/.test(t)) return true;
    if (/\b(s[oó]|somente|apenas)\s+(eu|ele|ela)\b/.test(t)) return true;
    if (/\bsozinh[oa]\b/.test(t) || /\bsou eu mesm[oa]\b/.test(t)) return true;
    if (/^(1|uma?)\s+pessoa\b/.test(t)) return true;
    return false;
}

/**
 * Resultado da triagem, ou null enquanto ela segue.
 * @param {any} lead
 * @param {{ acabou: boolean }} p  acabou: nao ha proxima pergunta.
 * @returns {{ qualificado: boolean, motivo: string|null } | null}
 */
function avaliar(lead, { acabou }) {
    if (lead.semEmpresa) return { qualificado: false, motivo: 'sem_empresa' };
    if (lead.equipe && atendeSozinho(lead.equipe)) return { qualificado: false, motivo: 'atendentes_1' };
    if (!acabou) return null;
    const todas = CAMPOS.every((c) => Boolean(lead[c]));
    return todas ? { qualificado: true, motivo: null } : { qualificado: false, motivo: 'triagem_incompleta' };
}

function primeiroNome(lead) {
    const n = String(lead.nome || '').trim().split(/\s+/)[0];
    return n && n.length > 1 ? n : null;
}

// Ultima mensagem da triagem. Nao promete atendente "agora" fora do horario.
function textoFinal(resultado, lead, expediente) {
    const nome = primeiroNome(lead);
    if (resultado.qualificado) {
        const quando = expediente && expediente.aberto === false && expediente.proximoExpediente
            ? expediente.proximoExpediente
            : 'agora';
        return `Perfeito${nome ? ', ' + nome : ''}! Já passei tudo pro nosso time.\nUm especialista da ChatClean vai falar com você ${quando} por aqui, com o diagnóstico do seu atendimento.`;
    }
    if (resultado.motivo === 'atendentes_1') {
        return 'Obrigado por me contar! Hoje a ChatClean é feita pra empresas com uma equipe atendendo no WhatsApp, então pro seu momento ela não seria o melhor investimento.\nSe a equipe crescer, é só me chamar aqui.';
    }
    if (resultado.motivo === 'sem_empresa') {
        return 'Obrigado pelo contato! A ChatClean é uma plataforma pra empresas organizarem o atendimento da equipe, então por enquanto não seria o caso.\nQuando tiver a empresa, é só me chamar aqui.';
    }
    return 'Obrigado! Deixei registrado por aqui.\nQuando quiser seguir com o diagnóstico, é só me chamar.';
}

// Texto curto que vai para a Growth (resumo_ia) e para a nota no ticket.
function resumo(lead, resultado) {
    const partes = [
        lead.equipe ? 'Atendentes: ' + lead.equipe : null,
        lead.cargo ? 'Cargo: ' + lead.cargo : null,
        lead.empresa ? 'Empresa: ' + lead.empresa : null,
        lead.segmento ? 'Segmento: ' + lead.segmento : null,
        lead.dor ? 'Quer resolver: ' + lead.dor : null,
        lead.duvidaPrincipal ? 'Dúvida: ' + lead.duvidaPrincipal : null
    ].filter(Boolean);
    const situacao = resultado.qualificado ? 'Qualificado pela IA' : 'Desqualificado pela IA (' + (MOTIVOS[resultado.motivo] || resultado.motivo) + ')';
    return [situacao].concat(partes).join(' | ').slice(0, 1000);
}

// p_dados da funcao ia_redirect_registrar. Nome do perfil do WhatsApp so
// quando o lead nao disse o dele.
function dadosDoRegistro(lead, resultado) {
    return {
        nome: lead.nome || lead.nomeContato || null,
        empresa: lead.empresa || null,
        cargo: lead.cargo || null,
        atendentes: lead.equipe || null,
        segmento: lead.segmento || null,
        principal_dor: lead.dor || null,
        resumo: resumo(lead, resultado),
        motivo: resultado.motivo || null
    };
}

// `vendedor` e quem recebeu o atendimento no rodizio ({ nome }), ou null.
function notaDoTicket(lead, resultado, vendedor = null) {
    let destino;
    if (!resultado.qualificado) destino = 'Fica sem vendedor. Se quiser falar com ele, é só assumir o atendimento.';
    else if (vendedor && vendedor.nome) destino = `Qualificado: atendimento transferido para ${vendedor.nome}. O lead também foi enviado à Growth.`;
    else destino = 'Qualificado, mas o rodízio não escolheu vendedor: o atendimento ficou na fila do Comercial. O lead também foi enviado à Growth.';
    return 'Página do número (triagem da IA)\n' + resumo(lead, resultado).split(' | ').join('\n') + '\n' + destino;
}

module.exports = {
    FUNIL,
    MARCA,
    CAMPOS,
    PERGUNTAS,
    MAX_PERGUNTAS,
    MOTIVOS,
    OPCOES_DE_DOR,
    ehLeadDoNumero,
    marcarPelaMensagem,
    proximaPergunta,
    atendeSozinho,
    avaliar,
    textoFinal,
    resumo,
    dadosDoRegistro,
    notaDoTicket
};
