# SPEC 0007 - Link do Meet na confirmacao da reuniao

## Problema

Quando o lead escolhe um horario, a IA cria o evento no Google Agenda e confirma so o dia e a hora.
O link da reuniao fica para o especialista mandar depois. O negocio quer o link ja na confirmacao
e, se nao der para gerar, o convite por e-mail.

## Decisoes

| Assunto | Decisao |
|---|---|
| Sala | O evento nasce com a sala do Meet (`conferenceData.createRequest`, `hangoutsMeet`). `REUNIAO_COM_MEET=false` desliga |
| Com link | Confirmacao: "Fechado: <dia>, <dd/mm>, as <hora>. O link da reuniao e <link>. <especialista> te espera la. Ate la!". Conta como fecho |
| Sem link | Google recusou a sala ou ela nao saiu: o evento e criado sem sala e a confirmacao pede o e-mail do lead |
| E-mail | A proxima mensagem com e-mail entra como convidado do evento e o Google manda o convite (`sendUpdates: all`). Texto com "@" mas sem e-mail valido: pede de novo. Sem "@": segue o fluxo normal |
| Falha no convite | A IA diz que o especialista manda o convite e deixa nota interna no ticket para enviar manualmente |
| Nota | A nota do vendedor leva o link do Meet |
| Agendamento | O Meet nunca derruba o agendamento |

## Criterios de aceite

Todos em `test/unidade/convite-da-reuniao.test.js`.

| ID | Criterio |
|---|---|
| CA-001 | Com link, a confirmacao leva dia, hora e link |
| CA-002 | Sem link, a confirmacao pede o e-mail |
| CA-003 | O e-mail e lido no meio do texto |
| CA-004 | O evento e criado com a sala do Meet; sala pendente e relida uma vez |
| CA-005 | Sala recusada: evento sem sala, sem erro |
| CA-006 | Convidar adiciona o e-mail e pede o envio do convite |
