# SPEC 0009 - A IA continua a conversa que a automacao abriu

## Problema

Antes de a IA responder, a automacao ja falou com o lead. Visto nos tickets do Comercial entre
10 e 14/12/2026:

1. O ClickMetrics manda "Oi {nome}. Vi que voce chamou a gente pelo anuncio. Como posso te
   ajudar?" para todo lead de anuncio, a qualquer hora: o da LP (ticket criado pela API) e o que
   clica no WhatsApp do anuncio. Sem nome salvo, ele usa o telefone ("Oi +5584...").
2. A `lp-forms-crm` (Supabase) manda o template do formulario da LP: "Notamos que seu atendimento
   ... ficou parado. Deseja continuar de onde parou?" (parcial) ou "Sua solicitacao ... ainda esta
   aguardando retorno" (completo). As vezes chega antes da saudacao, as vezes saem dois.

A IA nao sabe de nenhuma das duas e abre como se fosse a primeira mensagem. No ticket 989746
(13/12, lead do anuncio), depois do "Oi Manoel... Como posso te ajudar?" do ClickMetrics, a IA
mandou "Oi! Que bom que voce chamou..." por cima. Com o plantao da LP (spec 0008), o mesmo
aconteceria com todo lead da LP de noite.

O negocio quer que a IA trate essas mensagens como se ela mesma as tivesse mandado e siga a
conversa a partir delas.

## Decisoes

| Assunto | Decisao |
|---|---|
| Quando | Na primeira fala do lead na conversa (historico vazio), depois da leitura do formulario e da decisao do plantao |
| Lead da LP | Formulario da LP (`fonte` lp), completo ou parcial, preenchido ha menos de 24h: saudacao do anuncio e template do formulario (parcial ou completo), nessa ordem. Formulario mais antigo ou sem data: nada, porque nao da para saber o que o lead viu por ultimo |
| Lead do anuncio | Mensagem com rastreio de anuncio (clique no WhatsApp): a saudacao do anuncio |
| Resto | Organico e formulario da Meta sem anuncio: nada muda |
| Como entra | No historico, antes da fala do lead, como fala nossa marcada `autor: 'automacao'`. Texto sem o nome, porque a automacao as vezes usa o telefone |
| Primeira resposta | Continua a conversa: a fala do lead responde a mensagem automatica. Proibido cumprimentar de novo ("Oi", "Ola", "Tudo bem?", "Que bom que voce chamou"), se apresentar e perguntar de novo como pode ajudar. O resto da abertura (formulario, pergunta da vez, Continuar) segue igual |
| Primeira resposta da IA | Mensagem automatica nao conta como fala da IA: a abertura ainda vale ate a IA responder |
| Resumo do plantao | A mensagem automatica aparece como automatica, nao como fala da IA |
| Liga e desliga | `CONVERSA_JA_ABERTA=false` volta ao comportamento anterior |

## Criterios de aceite

Todos em `test/unidade/conversa-ja-aberta.test.js`.

| ID | Criterio |
|---|---|
| CA-001 | Lead da LP com formulario parcial de menos de 24h: saudacao do anuncio e template "continuar de onde parou"; completo: saudacao e template "aguardando retorno" |
| CA-002 | Lead que chega de anuncio, sem formulario: so a saudacao do anuncio; LP que tambem veio de anuncio: a saudacao uma vez so |
| CA-003 | Organico, formulario da Meta, formulario da LP de mais de 24h ou sem data: nada |
| CA-004 | As mensagens entram no historico antes da fala do lead, como fala nossa marcada como automatica, so na conversa vazia; mensagem automatica nao conta como fala da IA |
| CA-005 | Com a conversa ja aberta, a primeira resposta mostra o que foi enviado e proibe cumprimentar, se apresentar e "como posso te ajudar?", nos caminhos sem informacao, completo, parcial e no Continuar |
| CA-006 | Sem mensagem automatica, a abertura fica como antes |
| CA-007 | O resumo do plantao marca a mensagem automatica como automatica |

## Fora de escopo

- Ler do webhook as mensagens que a automacao de fato mandou (eventos `fromMe`). O formato desses
  eventos para mensagem de API nao foi visto; a regra acima segue o comportamento observado.
- O nome errado que o ClickMetrics usa quando nao tem o nome do contato.
- A ordem em que a saudacao e o template chegam: a IA so precisa saber que os dois sairam.

## Configuracao

`CONVERSA_JA_ABERTA` (padrao ligado). Documentada no `.env.example`.
