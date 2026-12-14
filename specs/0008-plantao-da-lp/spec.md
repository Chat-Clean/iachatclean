# SPEC 0008 - Plantao da LP: a IA atende o lead do formulario fora do horario do Comercial

## Problema

O lead que preenche o formulario da LP recebe o template e, quando responde, ninguem fala com
ele ate o Comercial abrir. Dois motivos, vistos no beta em 11/12/2026:

1. O ClickMetrics cria o atendimento pela API e ja o transfere para o Roni ou o Lucas, a qualquer
   hora (log do ticket: "Transferiu o atendimento, executor Augusto", no minuto do push). Ticket
   com dono silencia a IA (invariante 1), entao de noite o lead fica sem resposta.
2. Mesmo quando a IA conversa de noite, ela repassa na hora em que qualifica. O vendedor so ve de
   manha e o lead nao tem com quem falar no resto da noite.

O negocio quer: no horario do Comercial, os vendedores falam com o lead da LP, como hoje. Fora
dele, a IA atende, qualifica e entende a dor, e as 8h46 do dia util passa o lead para o Roni ou o
Lucas, com uma nota interna resumindo a conversa. O lead organico (sem formulario) segue como hoje.

## Decisoes

| Assunto | Decisao |
|---|---|
| Horario do Comercial | Segunda a sexta, das 8h46 as 18h00 (Natal-RN), fora feriado. A partir das 18h01 ate as 8h45 do dia util seguinte e plantao. Sexta 18h01 ate segunda 8h45 tambem. Feriado (os de `horario.js` mais `FERIADOS`) e plantao o dia todo. `PLANTAO_ABRE` e `PLANTAO_FECHA` mudam os limites |
| Lead da LP | Quem tem formulario da LP nos ultimos 30 dias, lido pela `ia_lead_formulario` (spec 0004): caminho completo ou parcial, `fonte` lp. O formulario da Meta nao passa pelo ClickMetrics e segue como hoje, igual ao organico. Sem formulario e organico |
| Lead organico | Nada muda: a IA atende 24h e repassa na hora, com o rodizio da spec 0006 |
| Lead da LP no horario | A IA fica calada, com ou sem dono no ticket. Os vendedores atendem |
| Lead da LP no plantao, ticket sem dono | A IA atende |
| Lead da LP no plantao, ticket com dono | A IA atende so se o formulario chegou neste plantao (`quando` depois do ultimo fechamento). Isso cobre o ticket que o ClickMetrics atribuiu de noite. Formulario de antes (o lead ja esteve com o vendedor de dia) fica com o vendedor |
| Humano assume no plantao | O dono do ticket muda depois que a IA comecou (outro vendedor), ou aparece dono depois de a IA ter visto o ticket sem dono: a IA para e nao repassa |
| Repasse no plantao | Fica para a abertura. Qualificacao completa, reuniao marcada, pedido de humano e loop marcam o repasse e a IA segue tirando duvidas ate a abertura. Cliente atual (Suporte) continua indo na hora |
| Abertura (8h46) | Varredor a cada minuto: cada lead do plantao ainda nao repassado recebe a nota interna com os dados e um resumo da conversa, e o ticket vai para o vendedor. Se o ClickMetrics ja tinha posto um vendedor do rodizio, ele fica (nao gasta a vez); senao, a vez do rodizio da spec 0006 |
| Resumo da conversa | Feito pela IA (ate 5 linhas, so o que o lead disse). Se falhar, as 3 ultimas falas do lead |
| Janela de 24h | Conta da ultima fala do lead; mensagem nossa nao estica. Se a janela fecha antes da abertura, a IA manda uma mensagem curta 22h depois da ultima fala do lead (fora das 21h-8h; cai para as 20h30), puxando uma resposta. No maximo 3 por plantao. Lead com reuniao marcada nao recebe. Se o lead nao responde, o vendedor comeca com template |
| Retomadas | No plantao, so a primeira (30 min). As de 1 e 3 dias saem fora da janela e dariam erro |
| Liga e desliga | `PLANTAO_LP=false` volta ao comportamento anterior |

## Criterios de aceite

Todos em `test/unidade/plantao-da-lp.test.js`, salvo indicacao.

| ID | Criterio |
|---|---|
| CA-001 | O Comercial atende de segunda a sexta das 8h46 as 18h00; 18h01, 8h45, sabado, domingo e feriado sao plantao |
| CA-002 | O inicio do plantao e o ultimo fechamento as 18h01 de um dia util (segunda 8h e sabado contam a partir de sexta 18h01) |
| CA-003 | A proxima abertura e as 8h46 do proximo dia util, pulando fim de semana e feriado |
| CA-004 | Lead organico: atende sem dono e fica calado com dono, a qualquer hora |
| CA-005 | Lead da LP no horario do Comercial: calado, com ou sem dono |
| CA-006 | Lead da LP no plantao, sem dono: atende e abre o plantao |
| CA-007 | Lead da LP no plantao, com dono e formulario deste plantao: atende e guarda o dono; com formulario de antes: calado |
| CA-008 | No plantao, dono diferente do guardado, ou dono depois de ter visto sem dono: humano assumiu, calado |
| CA-009 | Lead ja repassado com dono no ticket fica com o vendedor; sem dono, abre plantao novo |
| CA-010 | O lembrete da janela sai 22h depois da ultima fala do lead so quando a janela fecha antes da abertura, nunca entre 21h e 8h |
| CA-011 | O tradutor, com `manterComDono`, aceita o ticket com dono e devolve `ticketUserId`; sem a opcao, descarta como antes; ticket fechado sempre descarta (`test/unidade/tradutor-com-dono.test.js`) |
| CA-012 | O formulario guarda `quando` e a `fonte` (lp ou meta) |
| CA-013 | A nota da abertura traz o resumo da conversa e a marca do plantao (`test/unidade/plantao-da-lp.test.js`) |

## Fora de escopo

- Configuracao do ClickMetrics (quem atribui o vendedor). A IA convive com a atribuicao dele.
- Detectar vendedor que responde de noite no proprio ticket que o ClickMetrics atribuiu a ele. A
  IA so percebe o humano pela troca de dono. Risco aceito: de noite o time nao atende.
- Mandar mensagem ao lead na abertura. O vendedor cumprimenta.
- Lead da LP que nunca respondeu o template: ja esta com o vendedor do ClickMetrics, nada a fazer.

## Configuracao

`PLANTAO_LP` (padrao ligado), `PLANTAO_ABRE=08:46`, `PLANTAO_FECHA=18:00`. Documentadas no
`.env.example`.
