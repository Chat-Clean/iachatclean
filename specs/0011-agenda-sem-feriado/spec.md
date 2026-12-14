# SPEC 0011 - Agenda sem feriado e modo teste com a agenda de depois do fechamento

## Problema

A frase "o time retorna ..." ja pula feriado (horario.js), mas os horarios de reuniao oferecidos
pela agenda (calendar.js) so pulavam sabado e domingo. Na vespera de Natal a noite a IA diria "Nosso
time retorna na segunda-feira as 9h" e ofereceria "Amanha as 10h", no dia 25. O mesmo em 31/12 com o
dia 1o e em qualquer feriado de `FERIADOS`.

No modo teste (spec 0010) o numero de teste ouve que o time ja fechou hoje, mas a agenda lia o
relogio real e oferecia horario de hoje a tarde junto com "o time volta amanha" (teste real de
14/12, ticket 990873).

## Decisoes

| Assunto | Decisao |
|---|---|
| Feriado | A agenda pula os mesmos feriados do expediente: nacionais fixos e `FERIADOS` (env). Feriado nao conta como dia util nos `dias` pedidos |
| Fonte | Uma so funcao de feriado (`ehFeriadoIso` do horario.js) para o expediente, o plantao e a agenda |
| Modo teste | Quando o expediente do numero de teste fecha por teste, a agenda procura horarios a partir do fim do expediente de hoje (18h de Natal): o primeiro horario oferecido e o do proximo dia util |
| Pedido do lead | O horario que o lead pede fora da oferta ("pode ser as 16h?") segue a mesma regra |
| Resto | Janela do dia, almoco, duracao e "so futuro" sem mudanca |

## Criterios de aceite

Todos em `test/unidade/agenda-sem-feriado.test.js`.

| ID | Criterio |
|---|---|
| CA-001 | A agenda nao oferece horario em feriado nacional fixo (25/12, 01/01) |
| CA-002 | Feriado nao conta como dia util: pedindo 5 dias, vem 5 dias uteis sem o feriado |
| CA-003 | Na vespera de Natal (quinta 24/12/2026) a noite, o primeiro horario e segunda 28/12 as 10h |
| CA-004 | O fim do expediente de hoje e as 18h de Natal do dia; a agenda a partir dele nao oferece horario de hoje e comeca no proximo dia util |

A escolha do inicio da agenda no `index.js` (numero de teste com o expediente fechado por teste)
segue o padrao do legado, sem teste de unidade.

## Configuracao

Nenhuma nova. `FERIADOS` (ja existente) passa a valer tambem para a agenda.
