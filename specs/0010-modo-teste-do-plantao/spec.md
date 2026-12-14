# SPEC 0010 - Modo teste do plantao da LP

## Problema

O plantao da LP (spec 0008) so liga fora do horario do Comercial. Para testar de dia, com o
servidor de producao rodando para todo mundo, nao havia como fazer um numero se comportar como se
fosse noite, nem como ver o repasse das 8h46 sem esperar a abertura.

## Decisoes

| Assunto | Decisao |
|---|---|
| Quem | So os numeros de `PLANTAO_TESTE_CONTATOS` (separados por virgula, tolerante ao 9o digito). Vazio: modo teste desligado |
| Horario | Para esses numeros o Comercial nunca esta atendendo: a IA atende o lead da LP a qualquer hora, inclusive com o ticket atribuido pelo ClickMetrics, e o ticket com dono passa no tradutor. O inicio do plantao e a proxima abertura seguem o relogio real |
| Expediente | De dia, esses numeros ouvem o que se diz fora do horario ("o time volta amanha as 9h"), como se o time ja tivesse fechado hoje |
| Repasse | O varredor nunca repassa esses numeros. O comando `/repassar`, mandado do proprio numero, faz o repasse da abertura na hora: nota interna com o resumo e ticket para o vendedor (o mesmo da spec 0008). Sem plantao aberto, sai uma nota interna dizendo isso |
| Recomecar | `/reset` do numero de teste apaga a conversa antes de qualquer regra de quem fala, mesmo com o plantao encerrado |
| Resto | Os outros numeros seguem o horario real, sem mudanca nenhuma |

## Criterios de aceite

Todos em `test/unidade/modo-teste-do-plantao.test.js`.

| ID | Criterio |
|---|---|
| CA-001 | O relogio de teste nunca da o Comercial atendendo; o inicio do plantao e a proxima abertura sao os do relogio real |
| CA-002 | Com o relogio de teste, o lead da LP e atendido em pleno horario do Comercial, sem dono ou com dono e formulario deste plantao |
| CA-003 | O expediente do numero de teste, de dia, diz quando o time volta como se ja tivesse fechado hoje (terca: amanha; sexta e vespera de feriado: o proximo dia util) |

A ligacao no `index.js` (lista de numeros, tradutor, `/repassar`, `/reset`, varredor) segue o padrao
do legado, sem teste de unidade; conferida no teste real.

## Configuracao

`PLANTAO_TESTE_CONTATOS` (padrao vazio). Documentada no `.env.example`.
