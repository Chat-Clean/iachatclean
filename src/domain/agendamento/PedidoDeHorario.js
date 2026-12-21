// =============================================================
//  PEDIDO DE HORARIO — o dia e a hora que o lead pede (spec 0014).
//
//  Antes, "segunda as 10h" fora da oferta virava "nao tenho": a IA so olhava
//  os dois horarios oferecidos e os proximos dias uteis, sem o dia pedido.
//  Agora o dia pedido vira uma data, e a data passa por tres perguntas:
//  e fim de semana? e feriado (qual)? a hora fica fora da janela de reunioes?
//  Os textos explicam o motivo ao lead.
//
//  Modulo puro: sem I/O e sem process.env. O nome do feriado e a janela do dia
//  chegam por parametro. Natal-RN e UTC-3 fixo.
// =============================================================

const { partesLocais, rotuloHora } = require('./OfertaDeHorarios');

const INDICE_DO_DIA = { domingo: 0, segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6 };
const NOME_DO_DIA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const OPCOES_DO_DIA = 4;

const pad = (n) => String(n).padStart(2, '0');
const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);

function somarDias(ymd, n) {
    const d = new Date(ymd + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

const diaDaSemana = (ymd) => new Date(ymd + 'T12:00:00Z').getUTCDay();

// "AAAA-MM-DD" valido? (31/02 nao e)
function dataValida(ano, mes, dia) {
    const d = new Date(Date.UTC(ano, mes - 1, dia));
    return d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

/**
 * O dia pedido (de OfertaDeHorarios.pedidoDoTexto) como "AAAA-MM-DD" em Natal.
 * Dia da semana: a proxima ocorrencia depois de hoje. Data sem mes: o proximo
 * dia com esse numero. Data que ja passou: no ano seguinte.
 */
function dataDoPedido(dia, agora = new Date()) {
    if (!dia) return null;
    const hoje = partesLocais(agora).ymd;
    if (dia.relativo !== undefined) return somarDias(hoje, dia.relativo);
    if (dia.semana && INDICE_DO_DIA[dia.semana] !== undefined) {
        const faltam = (INDICE_DO_DIA[dia.semana] - diaDaSemana(hoje) + 7) % 7 || 7;
        return somarDias(hoje, faltam);
    }
    if (dia.data) {
        let [ano, mes] = hoje.split('-').map(Number);
        const { d, m } = dia.data;
        if (m) mes = m;
        const montar = () => (dataValida(ano, mes, d) ? `${ano}-${pad(mes)}-${pad(d)}` : null);
        let alvo = montar();
        if (alvo && alvo < hoje) {
            if (m) ano += 1;
            else if (++mes > 12) {
                mes = 1;
                ano += 1;
            }
            alvo = montar();
        }
        return alvo;
    }
    return null;
}

/**
 * Por que o pedido nao tem horario, ou null quando o dia e a hora podem ter.
 * @param {{ymd: string|null, hora: {h:number,min:number|null}|null}} pedido
 * @param {{nomeDoFeriado: (ymd:string)=>string|null, minutosDoDia: number[]}} regras
 * @returns {{tipo:'fim-de-semana'}|{tipo:'feriado',nome:string}|{tipo:'fora-da-janela'}|null}
 */
function motivoSemHorario({ ymd, hora }, { nomeDoFeriado, minutosDoDia }) {
    if (ymd) {
        const dia = diaDaSemana(ymd);
        if (dia === 0 || dia === 6) return { tipo: 'fim-de-semana' };
        const nome = nomeDoFeriado(ymd);
        if (nome !== null && nome !== undefined) return { tipo: 'feriado', nome };
    }
    if (hora && minutosDoDia.length) {
        const pedido = hora.h * 60 + (hora.min || 0);
        const primeiro = minutosDoDia[0];
        const ultimo = minutosDoDia[minutosDoDia.length - 1];
        // "16h" sem minuto vale para qualquer inicio dentro da hora (16h40).
        const fimDoPedido = hora.min === null ? pedido + 59 : pedido;
        if (fimDoPedido < primeiro || pedido > ultimo) return { tipo: 'fora-da-janela' };
    }
    return null;
}

const rotuloMinutos = (m) => rotuloHora({ h: Math.floor(m / 60), min: m % 60 });

// "de segunda a sexta, entre 10h e 16h40"
function janelaDeReunioes(minutosDoDia) {
    if (!minutosDoDia.length) return 'de segunda a sexta';
    const primeiro = rotuloMinutos(minutosDoDia[0]);
    const ultimo = rotuloMinutos(minutosDoDia[minutosDoDia.length - 1]);
    return `de segunda a sexta, entre ${primeiro} e ${ultimo}`;
}

const dataCurta = (ymd) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;

// "hoje", "amanhã" ou "na segunda (28/12)"
function quando(ymd, agora) {
    const hoje = partesLocais(agora).ymd;
    if (ymd === hoje) return 'hoje';
    if (ymd === somarDias(hoje, 1)) return 'amanhã';
    const dia = diaDaSemana(ymd);
    const artigo = dia === 0 || dia === 6 ? 'no' : 'na';
    return `${artigo} ${NOME_DO_DIA[dia]} (${dataCurta(ymd)})`;
}

function textoDoMotivo(motivo, { ymd, hora }, minutosDoDia, agora = new Date()) {
    const janela = janelaDeReunioes(minutosDoDia);
    if (motivo.tipo === 'fim-de-semana') {
        return `${maiuscula(quando(ymd, agora))} cai no fim de semana, e o nosso time não faz reuniões aos sábados e domingos. As reuniões acontecem ${janela}.`;
    }
    if (motivo.tipo === 'feriado') {
        const qual = motivo.nome ? ` de ${motivo.nome}` : '';
        return `O dia ${dataCurta(ymd)} é feriado${qual}, e o nosso time não atende nesse dia.`;
    }
    const em = ymd ? ` ${quando(ymd, agora)}` : '';
    return `Às ${rotuloHora(hora)}${em} fica fora do nosso horário de reuniões, que acontecem ${janela}.`;
}

function textoOcupado({ ymd, hora }, agora = new Date()) {
    return `Às ${rotuloHora(hora)} ${quando(ymd, agora)} já está ocupado.`;
}

function textoDiaCheio(ymd, agora = new Date()) {
    return `${maiuscula(quando(ymd, agora))} a agenda já está cheia.`;
}

// Ate quatro horarios espalhados pelo dia, do mais cedo ao mais tarde.
function escolherDoDia(slots, n = OPCOES_DO_DIA) {
    if (slots.length <= n) return slots.slice();
    const passo = (slots.length - 1) / (n - 1);
    return Array.from({ length: n }, (_, i) => slots[Math.round(i * passo)]);
}

// "Na segunda (28/12) tenho livre às 10h, 11h20, 14h e 15h20. Qual fica melhor?"
// Depois de uma frase que ja citou o dia: "Nesse dia tenho livre às...".
function textoOpcoesDoDia(ymd, slots, agora = new Date(), { diaJaCitado = false } = {}) {
    const horas = slots.map((s) => rotuloHora(partesLocais(s.start)));
    const lista = horas.length === 1 ? horas[0] : `${horas.slice(0, -1).join(', ')} e ${horas[horas.length - 1]}`;
    const pergunta = horas.length === 1 ? 'Pode ser?' : 'Qual fica melhor?';
    const dia = diaJaCitado ? 'Nesse dia' : maiuscula(quando(ymd, agora));
    return `${dia} tenho livre às ${lista}. ${pergunta}`;
}

module.exports = {
    dataDoPedido,
    motivoSemHorario,
    textoDoMotivo,
    textoOcupado,
    textoDiaCheio,
    escolherDoDia,
    textoOpcoesDoDia
};
