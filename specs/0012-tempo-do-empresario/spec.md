# SPEC 0012 - Tempo do empresario na confirmacao da reuniao

## Problema

Card DEV-242: ao agendar, se nao der para mandar o link da reuniao direto, a IA pede o e-mail (ja
feito na spec 0007). Falta dizer, de forma empatica, que a gente entende o valor do tempo do
empresario (tempo e dinheiro) e que tudo o que der para resolver na reuniao sera resolvido.

## Decisoes

| Assunto | Decisao |
|---|---|
| Frase | "Sei que seu tempo vale dinheiro, então tudo o que der para resolver na reunião a gente resolve." |
| Onde | Na confirmacao do agendamento, logo depois do dia e da hora, com e sem o link do Meet |
| Sem link | A frase vem antes do pedido do e-mail (spec 0007), que continua igual |
| Texto fixo | A frase e fixa no codigo, nao gerada pelo modelo, para sair sempre igual |

## Criterios de aceite

Em `test/unidade/convite-da-reuniao.test.js`.

| ID | Criterio |
|---|---|
| CA-001 | Com e sem link, a confirmacao traz a frase do tempo do empresario logo depois do dia e da hora |
| CA-002 | Sem link, depois da frase vem o pedido do e-mail |

## Configuracao

Nenhuma.
