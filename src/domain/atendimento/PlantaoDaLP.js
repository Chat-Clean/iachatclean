// =============================================================
//  PLANTAO DA LP (spec 0008)
//
//  No horario do Comercial (seg a sex, 8h46 as 18h00, Natal-RN, fora
//  feriado) os vendedores falam com o lead que veio do formulario. Fora dele
//  a IA atende, qualifica e, na abertura, passa o lead ao vendedor com uma
//  nota. O lead organico (sem formulario) nao passa por aqui: segue como
//  sempre foi.
//
//  O ClickMetrics atribui o vendedor ao criar o atendimento, a qualquer hora.
//  Por isso, no plantao, ticket com dono nao basta para calar a IA: ela
//  assume se o formulario chegou neste plantao, e para se o dono mudar depois.
//
//  Modulo puro: sem I/O, sem process.env. Natal-RN e UTC-3 fixo.
// =============================================================

const MIN = 60 * 1000;
const DIA = 24 * 60 * MIN;
const OFFSET_NATAL_MS = -3 * 60 * MIN;
const JANELA_WHATSAPP_MS = DIA;
const LEMBRETE_APOS_MS = 22 * 60 * MIN;
const SILENCIO_INICIO = 21 * 60; // nada sai entre 21h e 8h (mesma regra das retomadas)
const SILENCIO_FIM = 8 * 60;
const LEMBRETE_ANTES_DO_SILENCIO = 20 * 60 + 30;
const MAX_LEMBRETES = 3;

// "08:46" -> 526 (minutos do dia). Valor invalido fica com o padrao.
function minutosDoDia(valor, padrao) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(valor || '').trim());
    if (!m) return padrao;
    const v = Number(m[1]) * 60 + Number(m[2]);
    return v >= 0 && v < 24 * 60 && Number(m[2]) < 60 ? v : padrao;
}

// So o formulario da LP: o da Meta nao passa pelo ClickMetrics e segue como hoje.
function ehLeadDeFormulario(lead) {
    const f = lead && lead.formulario;
    if (!f || f.fonte === 'meta') return false;
    return f.caminho === 'completo' || f.caminho === 'parcial';
}

/**
 * @param {{ abre?: string, fecha?: string, feriado?: (isoData: string) => boolean, sempreForaDoHorario?: boolean }} [opcoes]
 *   abre/fecha em "HH:MM" (padrao 08:46 e 18:00, o minuto do fechamento ainda e
 *   do Comercial). feriado recebe "AAAA-MM-DD" do dia em Natal.
 *   sempreForaDoHorario: relogio do numero de teste (spec 0010), o Comercial
 *   nunca esta atendendo. O resto (inicio do plantao, abertura) segue o real.
 */
function criarPlantao({ abre, fecha, feriado = () => false, sempreForaDoHorario = false } = {}) {
    const ABRE = minutosDoDia(abre, 8 * 60 + 46);
    const FECHA = minutosDoDia(fecha, 18 * 60);

    function local(ts) {
        const d = new Date(ts + OFFSET_NATAL_MS);
        return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), dow: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
    }
    const isoData = (l) => `${l.y}-${String(l.m + 1).padStart(2, '0')}-${String(l.d).padStart(2, '0')}`;
    const diaUtil = (l) => l.dow >= 1 && l.dow <= 5 && !feriado(isoData(l));
    // Instante (ms UTC) de "minutos" no dia local l.
    const instante = (l, minutos) => Date.UTC(l.y, l.m, l.d, 0, minutos) - OFFSET_NATAL_MS;

    function comercialAtende(ts) {
        if (sempreForaDoHorario) return false;
        const l = local(ts);
        return diaUtil(l) && l.min >= ABRE && l.min <= FECHA;
    }

    // Ultimo fechamento (18h01 de um dia util) antes de ts: o inicio do plantao.
    function inicioDoPlantao(ts) {
        for (let k = 0; k < 30; k++) {
            const l = local(ts - k * DIA);
            if (!diaUtil(l)) continue;
            const fechou = instante(l, FECHA + 1);
            if (fechou <= ts) return fechou;
        }
        return ts - 30 * DIA;
    }

    // Proxima abertura (8h46 de um dia util) depois de ts.
    function proximaAbertura(ts) {
        for (let k = 0; k < 30; k++) {
            const l = local(ts + k * DIA);
            if (!diaUtil(l)) continue;
            const abriu = instante(l, ABRE);
            if (abriu > ts) return abriu;
        }
        return ts + 30 * DIA;
    }

    /**
     * Quem fala com o lead nesta mensagem.
     * @param {{ lead: any, ticketUserId?: number|string|null, agora: number }} p
     * @returns {{ acao: 'atender'|'silencio', motivo?: string, plantao?: boolean,
     *   novo?: object, viuSemDono?: boolean, encerrar?: boolean }}
     */
    function decidir({ lead, ticketUserId, agora }) {
        const dono = ticketUserId ? String(ticketUserId) : null;
        if (!ehLeadDeFormulario(lead)) {
            return dono ? { acao: 'silencio', motivo: 'ticket-assumido' } : { acao: 'atender', plantao: false };
        }
        if (comercialAtende(agora)) return { acao: 'silencio', motivo: 'lp-no-horario' };

        const inicio = inicioDoPlantao(agora);
        const p = lead.plantao || null;
        const novo = (d) => ({ acao: /** @type {'atender'} */ ('atender'), plantao: true, novo: { desde: agora, dono: d, viuSemDono: !d } });

        // Ja passou pelo plantao e foi repassado: o vendedor e o dono.
        if (p && p.repassadoEm) return dono ? { acao: 'silencio', motivo: 'com-o-vendedor' } : novo(null);

        const doPlantaoAtual = p && p.desde >= inicio;
        if (doPlantaoAtual && p.encerradoEm) return { acao: 'silencio', motivo: 'humano-assumiu' };
        if (doPlantaoAtual) {
            if (!dono) return { acao: 'atender', plantao: true, viuSemDono: true };
            // Dono apareceu depois de a IA ver o ticket sem dono, ou trocou: alguem aceitou.
            if (p.viuSemDono || p.dono !== dono) return { acao: 'silencio', motivo: 'humano-assumiu', encerrar: true };
            return { acao: 'atender', plantao: true };
        }

        // Plantao novo.
        if (!dono) return novo(null);
        const quando = Date.parse((lead.formulario && lead.formulario.quando) || '');
        if (Number.isFinite(quando) && quando >= inicio) return novo(dono);
        return { acao: 'silencio', motivo: 'lp-com-vendedor' };
    }

    // Quando lembrar o lead para a janela de 24h nao fechar antes da abertura.
    // null quando nao precisa (a janela fecha depois da abertura) ou nao da.
    function lembreteDaJanelaEm({ ultimaFalaDoLeadEm, agora }) {
        if (!ultimaFalaDoLeadEm) return null;
        const fecha = ultimaFalaDoLeadEm + JANELA_WHATSAPP_MS;
        if (fecha >= proximaAbertura(agora)) return null;
        let alvo = ultimaFalaDoLeadEm + LEMBRETE_APOS_MS;
        const l = local(alvo);
        if (l.min >= SILENCIO_INICIO) alvo = instante(l, LEMBRETE_ANTES_DO_SILENCIO);
        else if (l.min < SILENCIO_FIM) alvo = instante(local(alvo - DIA), LEMBRETE_ANTES_DO_SILENCIO);
        return alvo < fecha ? alvo : null;
    }

    return { comercialAtende, inicioDoPlantao, proximaAbertura, decidir, lembreteDaJanelaEm, ABRE, FECHA };
}

// Plantao em andamento (aberto e ainda nao repassado nem encerrado por humano).
function plantaoAberto(lead) {
    const p = lead && lead.plantao;
    return Boolean(p && !p.repassadoEm && !p.encerradoEm);
}

// Fallback do resumo: as ultimas falas do lead, como ele disse.
function ultimasFalasDoLead(historico, n = 3) {
    return (historico || [])
        .filter((h) => h && h.role === 'user' && typeof h.content === 'string' && h.content.trim())
        .slice(-n)
        .map((h) => '- "' + h.content.replace(/\s+/g, ' ').trim().slice(0, 200) + '"');
}

// Texto do lembrete da janela. Termina em pergunta para puxar a resposta.
function textoDoLembrete(lead, quandoRetorna) {
    if (lead && lead.horarioPreferido) {
        return `Deixei tudo anotado pro especialista te chamar ${quandoRetorna}. Ficou alguma dúvida que eu possa adiantar por aqui?`;
    }
    return `Pro especialista já te chamar ${quandoRetorna} com tudo pronto: qual o melhor horário pra ele falar com você?`;
}

module.exports = {
    criarPlantao,
    ehLeadDeFormulario,
    plantaoAberto,
    ultimasFalasDoLead,
    textoDoLembrete,
    minutosDoDia,
    MAX_LEMBRETES
};
