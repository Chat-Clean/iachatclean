# SPEC 0006 - Distribuicao alternada do atendimento entre os comerciais

## Problema

Ao terminar a triagem, a IA deixa a nota no ticket e a conversa cai na fila do Comercial sem
dono. Quem pega primeiro fica com o lead e a carga se concentra em uma pessoa. O negocio quer o
atendimento distribuido de forma alternada entre Roni e Lucas, feito pelo back-end.

## Decisoes

| Assunto | Decisao |
|---|---|
| Quando | Em todo repasse ao departamento Comercial (triagem completa, reuniao agendada, pedido de humano, loop e incompreensao). Suporte/CS (cliente atual) nao entra |
| Quem | Os usuarios de `DISTRIBUICAO_VENDEDORES`, pelo ID na ChatClean, nesta ordem: `ID:Roni,ID:Lucas`. O nome depois dos dois-pontos so aparece no log. Nunca por nome |
| Rota | `GET <base do CC_PUSH_URL>` trocando `/external/{uuid}` por `/external/users/{uuid}` (mesmo token). Confere se o ID existe e esta ativo. Lista em cache por 10 min; com a rota fora, vale o ultimo cache e, sem cache, os IDs configurados |
| Tenant | Sem filtro no codigo: a rota ja devolve so os usuarios do tenant do token (o da ChatClean) |
| Grupos | Um rodizio para cada grupo, para os dois receberem a mesma quantidade de cada um: formulario completo, formulario incompleto (parou no meio) e sem formulario. O grupo vem do formulario lido na spec 0004 (`lead.formulario.caminho`) |
| Alternancia | Contador por grupo no Redis (em memoria sem Redis): Roni, Lucas, Roni, Lucas... Se um dos dois sair da lista ou ficar inativo, o outro recebe tudo e o log avisa |
| Como atribui | Na mesma chamada da nota interna ao ticket: `userId` + `forceTicketToUser: true` (API Push) |
| Mesmo lead de novo | Se o lead ja foi atribuido, mantem o mesmo vendedor e nao gasta a vez do rodizio |
| Falha | Nunca derruba o repasse: sem configuracao ou nenhum vendedor ativo, a nota sai como antes (fila sem dono) e o log diz o motivo |
| Log | `Atendimento transferido para Roni (id 12) - lead 5584... - formulario completo, 3o do grupo`, depois que o Push confirma |

## Criterios de aceite

Todos em `test/unidade/distribuicao-comercial.test.js`.

| ID | Criterio |
|---|---|
| CA-001 | Alterna entre os vendedores na ordem configurada, e volta ao primeiro |
| CA-002 | Le os vendedores por ID, com rotulo opcional, na ordem e sem repetidos |
| CA-003 | ID ausente da lista ou inativo sai do rodizio; o outro segue |
| CA-004 | Sem rotulo, o log usa o nome cadastrado na ChatClean |
| CA-005 | A rota de usuarios e montada a partir do CC_PUSH_URL e usa cache |
| CA-006 | Rota fora: ultimo cache; sem cache, os IDs configurados. Nunca lanca |
| CA-007 | Lead ja atribuido mantem o vendedor e nao avanca o rodizio |
| CA-008 | Sem configuracao nao distribui |
| CA-009 | Completos, incompletos e sem formulario alternam cada um no proprio rodizio |

## Fora de escopo

- Horario de trabalho, folga ou carga de cada vendedor (e rodizio simples, nao fila ponderada).
- Reatribuir ticket que um humano ja assumiu.

## Configuracao

`DISTRIBUICAO_VENDEDORES` (ex.: `12:Roni,34:Lucas`) e `DISTRIBUICAO_ENABLED` (`false` desliga).
Documentadas no `.env.example`.
