# SPEC 0005 - Quatro etapas, atalho, objecoes e checklist (playbook ORB dez/2026, itens 6 a 17)

## Problema

A frente IA do war room de Growth (01/12/2026) lista 18 itens. A spec 0004 cobriu os itens 1 a 5
(ler o formulario, tres caminhos, abertura, nome, linha de entendimento). Faltavam:

- item 6: o funil perguntava empresa, quem decide e quando. O playbook (secao 03) manda quatro
  etapas, nesta ordem: contexto (quem atende o WhatsApp e o ramo), dor, decisao e momento, no
  maximo 4 perguntas antes do convite;
- item 7: "gostei" ou "tenho interesse" ofereciam a reuniao no meio da qualificacao (spec 0002).
  No diagnostico, 25 das 48 reunioes foram marcadas sem qualificar;
- item 8: o atalho para o convite (preco, demonstracao, como funciona, pressa) nao existia como regra;
- item 9: as objecoes respondiam com textos antigos (ancora de preco, "no maximo 1 emoji");
- item 16: o checklist antes de cada mensagem nao estava no prompt.

Os itens 10 a 15 (preco, agenda, retomada, parar, silencio, nota) ja estavam na spec 0003; aqui so
a nota ganhou a dor, o ramo e quem atende. O item 17 (fim de semana) ja e atendido pelo codigo:
a IA responde 24h e fora do horario oferece a reuniao do proximo dia util. Lead de fim de semana
sem resposta depende de o fluxo da plataforma encaminhar a mensagem para a IA nesse horario. O
item 18 e o teste real do negocio.

## Decisoes

| Assunto | Decisao |
|---|---|
| Ordem do funil | `equipe`, `segmento`, `dor`, `decisor`, `urgencia`. Equipe e segmento formam a etapa de contexto |
| Limite | `MAX_PERGUNTAS = 4`, contando a pergunta da abertura. Atingido, a qualificacao vale como completa e o sistema oferece dois horarios |
| O que conta como pergunta | Uma por turno, so quando a resposta pergunta de fato: nao conta com oferta de horarios aberta ou vindo em seguida, nem no turno de entender o "nao" ou de "vou pensar" repetido |
| Nome da empresa | Deixa de ser perguntado. Entra quando o lead fala ou vem do formulario, e segue na nota |
| Ramo | Perguntado so quando o nome da empresa ou o oficio nao o entrega. Autonomo: o oficio e o ramo, e ele atende e decide (exemplo do playbook: instrutor de transito) |
| Abertura sem formulario | Se a primeira fala ja diz quem atende, a abertura pergunta a proxima etapa |
| Convite | Fim da qualificacao, pedido explicito de reuniao ou atalho: `atalhoConvite` (demonstracao, como funciona no geral, proposta, como contratar, pressa), preco/teste/app/integracao, "me manda um material" e "agora nao tenho tempo". "Gostei" sozinho nao convida |
| Recusou a reuniao | So o pedido explicito volta a oferecer (como na spec 0002) |
| Ja uso outra ferramenta | Vira a pergunta de dor ("E o que ela ainda nao resolve pra voces?"), no lugar da pendente |
| Vou pensar | Primeira vez: "Ficou alguma duvida que eu possa tirar agora?". Segunda: fica a disposicao, sem pergunta |
| Checklist | As 8 perguntas do playbook no system prompt. Os itens "nao envio" seguem cuidados pelo sistema (regras de parada e janela 21h-8h) |
| Nota | Ramo, quem atende e dor principal entram quando o lead disse. Duvida principal deixa de cair na dor |
| Duracao da reuniao | O playbook fala em 15 min; a grade usa `REUNIAO_DURACAO_MIN` (40 em producao). O texto segue sem citar duracao |

## Criterios de aceite

| ID | Criterio | Onde |
|---|---|---|
| CA-001 | Funil na ordem equipe, ramo, dor, quem decide, quando | `flow-funil.test.js` |
| CA-002 | Lead completo do formulario comeca na decisao | `flow-funil.test.js` |
| CA-003 | Depois de 4 perguntas, convite | `flow-funil.test.js` |
| CA-004 | Campo respondido de graca nao gasta pergunta | `flow-funil.test.js` |
| CA-005 | Nome da empresa nao e perguntado; nome que entrega o ramo pula o ramo | `flow-funil.test.js`, `segmento-pela-empresa.test.js` |
| CA-006 | Autonomo responde ramo, quem atende e quem decide | `segmento-pela-empresa.test.js` |
| CA-007 | Interesse sozinho nao oferece reuniao; atalho, preco, material e sem tempo oferecem | `oferta-de-reuniao.test.js` |
| CA-008 | Recusou: atalho nao reoferece | `oferta-de-reuniao.test.js` |
| CA-009 | Abertura sem formulario pergunta a proxima etapa quando o lead ja contou quem atende | `playbook-etapas.test.js` |
| CA-010 | "Ja uso outra" vira a pergunta de dor, sem a pendente junto | `playbook-etapas.test.js` |
| CA-011 | "Vou pensar" uma tentativa so | `playbook-etapas.test.js` |
| CA-012 | Checklist com as 8 perguntas no prompt | `playbook-etapas.test.js` |
| CA-013 | Nota com ramo, quem atende e dor principal | `regras-agente-comercial.test.js` |

## Riscos

| Risco | Mitigacao |
|---|---|
| Uma pergunta a mais (a dor) atrasa o convite | Limite de 4 perguntas; atalho pula as etapas |
| Menos reunioes marcadas no curto prazo (interesse sozinho nao convida) | E o objetivo do item 7: reuniao qualificada. Medir no funil de dezembro |
| Extracao confundir pergunta de recurso com atalho | Prompt separa "funciona no Instagram?" (recurso) de "como funciona?" (atalho). Medir no teste real |
