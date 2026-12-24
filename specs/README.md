# Specs

Spec-Driven Development. Fatias de risco real nao comecam sem spec aprovada.

```
SPEC (o que / por que)  ->  PLAN (como)  ->  TASKS (passos)  ->  CODE + TESTS  ->  VERIFY
```

## Estrutura

```
specs/
  NNNN-nome-curto/
    spec.md       o problema, os criterios de aceite (CA-NNN), o que fica fora
    plan.md       a abordagem, os riscos, a ordem das etapas
    tasks.md      passos verificaveis, um por commit
    resultado.md  o que de fato saiu, incluindo o que mudou de plano
```

## Regras

- Numeracao sequencial de quatro digitos, sem reuso.
- Todo criterio de aceite tem ID `CA-NNN` e e referenciado pelo teste que o cobre.
- Achado fora de escopo nao vira correcao: vira divida em
  `docs/13-estado-e-continuacao.md` e, quando couber, teste que CONGELA o comportamento atual.
- `resultado.md` e escrito ao fim, com o que realmente aconteceu — inclusive o que deu errado.

## Indice

| Spec | Assunto | Estado |
|---|---|---|
| — | Fases 0 e 1 foram executadas direto, com teste de caracterizacao antes de cada extracao | concluidas |
| [0001](0001-prompt-gpt-6-luna/spec.md) | Prompt e medicao prontos para o gpt-6-luna | concluida |
| [0002](0002-oferece-reuniao-com-interesse/spec.md) | Oferecer a reuniao quando o lead demonstra interesse | concluida |
| [0003](0003-regras-do-agente-comercial/spec.md) | Regras do agente comercial (documento ORB) | concluida, menos D-13 |
| [0008](0008-plantao-da-lp/spec.md) | Plantao da LP: a IA atende o lead do formulario fora do horario do Comercial e repassa as 8h46 | em producao, testada pelo modo teste em 14/12 (falta o repasse das 8h46 num plantao real) |
| [0009](0009-conversa-aberta-pela-automacao/spec.md) | A IA continua a conversa que a automacao abriu (saudacao do ClickMetrics, template da LP) | em producao, testada com o template da LP em 14/12 (falta a saudacao do anuncio) |
| [0010](0010-modo-teste-do-plantao/spec.md) | Modo teste do plantao: numero de teste sempre fora do horario, repasse pelo /repassar | em producao, testada em 14/12 |
| [0011](0011-agenda-sem-feriado/spec.md) | Agenda sem feriado e, no numero de teste, a partir do fim do expediente de hoje | em producao |
| [0012](0012-tempo-do-empresario/spec.md) | Confirmacao da reuniao diz que o tempo do empresario vale dinheiro (card DEV-242) | implementada |
| [0013](0013-canal-v2/spec.md) | Canal do Agent Bot do ChatClean V2 (CCV2-140, #38) | validado localmente, sem ativação |
| [0014](0014-agenda-do-dia-pedido/spec.md) | Agenda do dia que o lead pede, com o motivo de fim de semana, feriado e janela (CCV2-140) | validado localmente |
| [0015](0015-lead-da-pagina-de-disparos/spec.md) | Lead da pagina de disparos: a IA reconhece a origem, a base e o objetivo | validado localmente |
| [0016](0016-automacoes-no-v2/spec.md) | Plantão, rodízio, retomadas, repasse e oportunidade na plataforma nova | validado localmente |
