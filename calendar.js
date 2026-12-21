// =============================================================
//  GOOGLE CALENDAR — disponibilidade do time + criação de reunião
//  Cenário: contas Gmail comuns. Uma conta "central" recebe o
//  compartilhamento das agendas do time (permissão de editar eventos)
//  e o servidor usa o OAuth dessa conta (refresh token gerado uma vez
//  com google-auth.js).
//
//  Env (.env):
//    GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN
//    GOOGLE_TEAM_CALENDARS   = e-mails das agendas do time (vírgula)
//    GOOGLE_BOOKING_CALENDAR = agenda onde criar o evento (padrão: 1ª do time)
//    REUNIAO_DURACAO_MIN     = duração da reunião em minutos (padrão 30)
//
//  Se não estiver configurado, configurado()=false e o bot cai no
//  comportamento atual (coleta horário preferido e a equipe agenda manual).
// =============================================================

const { google } = require('googleapis');
const grade = require('./src/domain/agendamento/GradeDeHorarios');
// Spec 0011: os mesmos feriados do expediente (nacionais fixos + FERIADOS).
const { ehFeriadoIso } = require('./horario');

const TZ = 'America/Recife'; // Natal-RN, UTC-3 fixo (sem horário de verão)
const OFFSET = '-03:00';
// Janela de AGENDAMENTO (horários de reunião oferecidos). Configurável via env
// AGENDA_INICIO / AGENDA_FIM no formato "HH:MM".
// Padrão: primeira reunião às 10:00, última COMEÇANDO às 16:40.
// ATENÇÃO: AGENDA_FIM é quando a reunião precisa TERMINAR, não quando ela pode
// começar. Para que 16:40 seja oferecido com duração de 40 min, o fim é 17:20.
const parseHHMM = grade.parseHHMM;
const INICIO_MIN = parseHHMM(process.env.AGENDA_INICIO, 10 * 60);      // 10:00
const FIM_MIN    = parseHHMM(process.env.AGENDA_FIM, 17 * 60 + 20);    // 17:20 (última às 16:40)
// Horário de almoço — não oferece reuniões que caiam nessa janela.
// Configurável via ALMOCO_INICIO/ALMOCO_FIM ("HH:MM"). Padrão: 12:30 às 13:30.
// Para desativar, use valores iguais (ex.: ALMOCO_INICIO=ALMOCO_FIM=00:00).
const ALMOCO_INI = parseHHMM(process.env.ALMOCO_INICIO, 12 * 60 + 30); // 12:30
const ALMOCO_FIM = parseHHMM(process.env.ALMOCO_FIM, 13 * 60 + 30);    // 13:30

const CLIENT_ID     = process.env.GOOGLE_CLIENT_ID     || '';
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
const REFRESH_TOKEN = process.env.GOOGLE_REFRESH_TOKEN || '';
const TEAM_CALENDARS = (process.env.GOOGLE_TEAM_CALENDARS || '').split(',').map(s => s.trim()).filter(Boolean);
const BOOKING_CALENDAR = process.env.GOOGLE_BOOKING_CALENDAR || TEAM_CALENDARS[0] || 'primary';
const DURACAO_MIN = parseInt(process.env.REUNIAO_DURACAO_MIN || '40', 10);
// Intervalo entre os inícios das reuniões. Por padrão é a própria duração, que
// é o único valor que nunca gera grade sobreposta. Um passo MENOR que a duração
// é ignorado de propósito (ver GradeDeHorarios).
const PASSO_MIN = parseInt(process.env.AGENDA_PASSO_MIN || String(DURACAO_MIN), 10);

function configurado() {
    return !!(CLIENT_ID && CLIENT_SECRET && REFRESH_TOKEN && TEAM_CALENDARS.length);
}

function auth() {
    const o = new google.auth.OAuth2(CLIENT_ID, CLIENT_SECRET);
    o.setCredentials({ refresh_token: REFRESH_TOKEN });
    return o;
}
function api() { return google.calendar({ version: 'v3', auth: auth() }); }

// --- helpers de fuso (Natal-RN é sempre UTC-3) ---
function ymdNatal(date) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
function diaSemanaNatal(date) {
    return new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' }).format(date); // Mon..Sun
}
function slotNatal(ymd, h, m) {
    return new Date(`${ymd}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00${OFFSET}`);
}

// Rótulo amigável em pt-BR (ex.: "segunda 27/07 às 14h30")
const DIAS_PT = { Sun: 'domingo', Mon: 'segunda', Tue: 'terça', Wed: 'quarta', Thu: 'quinta', Fri: 'sexta', Sat: 'sábado' };
function rotuloSlot(date) {
    const dia = DIAS_PT[diaSemanaNatal(date)];
    const dm = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' }).format(date);
    const hm = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
    const [hh, mm] = hm.split(':');
    return `${dia} ${dm} às ${hh}h${mm === '00' ? '' : mm}`;
}

// Gera os slots candidatos (dias úteis, sem fim de semana nem feriado, janela
// AGENDA_INICIO..AGENDA_FIM) a partir de `aPartirDe`. A grade de minutos vem do
// domínio, que é onde ela é testada.
// Minutos do dia em que uma reunião pode começar (janela, passo e almoço).
function minutosDoDia() {
    return grade.gerarMinutosDoDia({
        inicioMin: INICIO_MIN,
        fimMin: FIM_MIN,
        duracaoMin: DURACAO_MIN,
        passoMin: PASSO_MIN,
        almocoIni: ALMOCO_INI,
        almocoFim: ALMOCO_FIM
    });
}

function gerarCandidatos({ dias, aPartirDe }) {
    const minutos = minutosDoDia();

    const slots = [];
    let uteis = 0;
    // Folga para atravessar fins de semana e feriados (Natal e Ano Novo juntos).
    for (let i = 0; i < dias + 10 && uteis < dias; i++) {
        const d = new Date(aPartirDe.getTime() + i * 86400000);
        const wd = diaSemanaNatal(d);
        const ymd = ymdNatal(d);
        if (wd === 'Sat' || wd === 'Sun' || ehFeriadoIso(ymd)) continue;
        uteis++;
        for (const mins of minutos) {
            const start = slotNatal(ymd, Math.floor(mins / 60), mins % 60);
            const end = new Date(start.getTime() + DURACAO_MIN * 60000);
            if (start.getTime() <= aPartirDe.getTime()) continue; // só futuro
            slots.push({ start, end });
        }
    }
    return slots;
}

// Retorna os próximos `max` horários livres em ao menos UMA agenda do time.
// Cada item: { start, end, calendarId, label }.
async function horariosLivres({ dias = 5, max = 3, aPartirDe = new Date() } = {}) {
    if (!configurado()) return [];
    const candidatos = gerarCandidatos({ dias, aPartirDe });
    if (!candidatos.length) return [];

    const cal = api();
    const fb = await cal.freebusy.query({
        requestBody: {
            timeMin: candidatos[0].start.toISOString(),
            timeMax: candidatos[candidatos.length - 1].end.toISOString(),
            timeZone: TZ,
            items: TEAM_CALENDARS.map(id => ({ id }))
        }
    });

    const busyPorCal = {};
    for (const id of TEAM_CALENDARS) {
        busyPorCal[id] = (fb.data.calendars?.[id]?.busy || []).map(b => [new Date(b.start), new Date(b.end)]);
    }

    const livres = [];
    for (const s of candidatos) {
        const calLivre = TEAM_CALENDARS.find(id => !busyPorCal[id].some(([bs, be]) => s.start < be && s.end > bs));
        if (calLivre) {
            livres.push({ start: s.start, end: s.end, calendarId: calLivre, label: rotuloSlot(s.start) });
            if (livres.length >= max) break;
        }
    }
    return livres;
}

// Spec 0014: os horários livres de UM dia ("AAAA-MM-DD" em Natal), a partir de
// agora quando o dia é hoje. Fim de semana e feriado não têm horário.
async function horariosLivresDoDia(ymd, agora = new Date()) {
    const inicioDoDia = slotNatal(ymd, 0, 0);
    const aPartirDe = inicioDoDia > agora ? inicioDoDia : agora;
    const livres = await horariosLivres({ dias: 1, max: 60, aPartirDe });
    return livres.filter((s) => ymdNatal(s.start) === ymd);
}

// Cria o evento (bloqueio na agenda do time — sem convidar o cliente).
// Spec 0007: o evento nasce com a sala do Meet (REUNIAO_COM_MEET=false
// desliga). Sem sala, meetLink volta null e a IA pede o e-mail do lead.
const crypto = require('crypto');
const { criarReuniaoComMeet } = require('./src/infrastructure/google/reuniaoComMeet');
const COM_MEET = process.env.REUNIAO_COM_MEET !== 'false';
function meet() {
    return criarReuniaoComMeet({ cal: api(), gerarId: () => crypto.randomUUID(), aviso: (m) => console.warn('📹 ' + m) });
}

async function agendarReuniao({ start, end, calendarId, titulo, descricao }) {
    if (!configurado()) throw new Error('Google Calendar não configurado');
    const calId = calendarId || BOOKING_CALENDAR;
    const ev = await meet().criar({
        calendarId: calId,
        comMeet: COM_MEET,
        requestBody: {
            summary: titulo,
            description: descricao,
            start: { dateTime: new Date(start).toISOString(), timeZone: TZ },
            end: { dateTime: new Date(end).toISOString(), timeZone: TZ }
        }
    });
    return { id: ev.id, calendarId: calId, htmlLink: ev.htmlLink, meetLink: ev.meetLink, label: rotuloSlot(new Date(start)) };
}

// Poe o e-mail do lead no evento; o Google manda o convite com o link.
async function convidarParaReuniao({ eventId, calendarId, email }) {
    if (!configurado()) throw new Error('Google Calendar não configurado');
    return meet().convidar({ calendarId: calendarId || BOOKING_CALENDAR, eventId, email });
}

// Cancela/remove um evento (para reagendamento ou cancelamento).
async function cancelarReuniao({ eventId, calendarId }) {
    if (!configurado()) throw new Error('Google Calendar não configurado');
    const cal = api();
    await cal.events.delete({ calendarId: calendarId || BOOKING_CALENDAR, eventId });
    return true;
}

// Diagnóstico da config (sem expor valores/segredos) — usado pelo /diag.
function diag() {
    const minutos = grade.gerarMinutosDoDia({
        inicioMin: INICIO_MIN,
        fimMin: FIM_MIN,
        duracaoMin: DURACAO_MIN,
        passoMin: PASSO_MIN,
        almocoIni: ALMOCO_INI,
        almocoFim: ALMOCO_FIM
    });
    return {
        configurado: configurado(),
        clientId: !!CLIENT_ID,
        clientSecret: !!CLIENT_SECRET,
        refreshToken: !!REFRESH_TOKEN,
        teamCalendarsCount: TEAM_CALENDARS.length,
        bookingCalendarSet: !!process.env.GOOGLE_BOOKING_CALENDAR,
        duracaoMin: DURACAO_MIN,
        // A grade que o bot vai oferecer, para conferir a olho sem abrir o
        // código nem gastar chamada no Google.
        janela: `${grade.formatarHHMM(INICIO_MIN)}-${grade.formatarHHMM(FIM_MIN)}`,
        almoco: ALMOCO_FIM > ALMOCO_INI ? `${grade.formatarHHMM(ALMOCO_INI)}-${grade.formatarHHMM(ALMOCO_FIM)}` : null,
        passoMin: PASSO_MIN,
        horariosPorDia: minutos.map(grade.formatarHHMM),
        gradeSobreposta: grade.temSobreposicao(minutos, DURACAO_MIN)
    };
}

module.exports = {
    configurado,
    horariosLivres,
    horariosLivresDoDia,
    minutosDoDia,
    agendarReuniao,
    convidarParaReuniao,
    cancelarReuniao,
    rotuloSlot,
    diag,
    // Exportado para teste: é aqui que moram as três regras que o negócio
    // definiu (sem fim de semana, janela do dia, almoço bloqueado). Testar a
    // função real evita que o teste valide uma cópia da lógica.
    gerarCandidatos,
    DURACAO_MIN,
    TZ
};
