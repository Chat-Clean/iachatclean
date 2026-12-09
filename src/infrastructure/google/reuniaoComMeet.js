// =============================================================
//  REUNIAO COM MEET (spec 0007) - adapter do Google Agenda.
//
//  Cria o evento ja com a sala do Meet (conferenceData.createRequest). Se o
//  Google recusar a sala, cria o evento sem ela: o agendamento nunca cai por
//  causa do Meet. `convidar` poe o e-mail do lead no evento e o Google envia
//  o convite (sendUpdates: all).
//
//  `cal` e o cliente google.calendar v3; `gerarId` gera o requestId.
// =============================================================

function linkDoEvento(dados) {
    if (!dados) return null;
    if (dados.hangoutLink) return dados.hangoutLink;
    const pontos = (dados.conferenceData && dados.conferenceData.entryPoints) || [];
    const video = pontos.find(p => p.entryPointType === 'video');
    return video ? video.uri : null;
}

function criarReuniaoComMeet({ cal, gerarId, aviso = () => {}, esperar = (ms) => new Promise(r => setTimeout(r, ms)) }) {
    async function criar({ calendarId, requestBody, comMeet = true }) {
        if (comMeet) {
            try {
                const ev = await cal.events.insert({
                    calendarId,
                    conferenceDataVersion: 1,
                    requestBody: {
                        ...requestBody,
                        conferenceData: { createRequest: { requestId: gerarId(), conferenceSolutionKey: { type: 'hangoutsMeet' } } }
                    }
                });
                let dados = ev.data;
                let link = linkDoEvento(dados);
                // A sala pode nascer "pending": uma releitura curta costuma trazer o link.
                const status = dados.conferenceData && dados.conferenceData.createRequest &&
                    dados.conferenceData.createRequest.status && dados.conferenceData.createRequest.status.statusCode;
                if (!link && status === 'pending') {
                    await esperar(1500);
                    try { dados = (await cal.events.get({ calendarId, eventId: dados.id })).data; link = linkDoEvento(dados); } catch (_) {}
                }
                if (!link) aviso('Evento criado sem link do Meet; a IA vai pedir o e-mail do lead.');
                return { id: dados.id, htmlLink: dados.htmlLink, meetLink: link };
            } catch (e) {
                aviso(`Google recusou a sala do Meet (${e.message}); criando o evento sem ela.`);
            }
        }
        const ev = await cal.events.insert({ calendarId, requestBody });
        return { id: ev.data.id, htmlLink: ev.data.htmlLink, meetLink: null };
    }

    async function convidar({ calendarId, eventId, email }) {
        const atual = (await cal.events.get({ calendarId, eventId })).data;
        const convidados = (atual.attendees || []).filter(a => a.email !== email);
        convidados.push({ email });
        const ev = await cal.events.patch({
            calendarId, eventId, sendUpdates: 'all', conferenceDataVersion: 1,
            requestBody: { attendees: convidados }
        });
        return { meetLink: linkDoEvento(ev.data) };
    }

    return { criar, convidar };
}

module.exports = { criarReuniaoComMeet, linkDoEvento };
