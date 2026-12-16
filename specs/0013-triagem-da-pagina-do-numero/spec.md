# SPEC 0013 — Triagem da pagina do numero

Card: DEV-279 (reuniao com a Growth em 16/12/2026).

## Problema

A Growth criou uma pagina que pede so o WhatsApp (forms.chatclean.com.br/confirmar/) e manda o
lead direto para a conversa. Ate aqui a IA nao sabia de onde ele vinha: tratava como lead
organico, fazia o funil de cinco etapas e oferecia reuniao. A Growth quer outra coisa:

- uma triagem curta, com as mesmas perguntas do formulario da LP (quantas pessoas atendem,
  cargo, empresa ou @, o que quer resolver);
- o qualificado e transferido para o vendedor da vez (Roni ou Lucas, rodizio da spec 0006 com
  grupo proprio, `pagina-do-numero`), com a nota interna da triagem, e vai tambem para o
  webhook da Growth;
- sem reuniao: o vendedor assume a conversa no proprio ticket.

Decisoes do Felix (16/12): qualificado = quatro respostas, com empresa e duas ou mais pessoas
atendendo. "So eu" e "nao tenho empresa" desqualificam, como na LP. No fim da triagem o
qualificado vai para o Roni ou o Lucas com nota interna (revisto no mesmo dia: antes a IA so
mandaria o webhook). O desqualificado fica sem dono.

## Como a IA reconhece o lead

1. A pagina grava o numero no Supabase (lp_forms_leads, funil `chatclean_lp_redirect`, stage
   partial). `ia_lead_formulario` devolve o funil e a leitura vira o caminho `redirecionamento`.
2. Sem registro (rede, numero diferente), a frase que a pagina poe na mensagem ("Confirmei meu
   numero na pagina da ChatClean...") marca o lead.

Na primeira mensagem a IA chama `ia_redirect_registrar(chegou)`: o lp-forms-crm para de esperar
para mandar o template de recepcao. No fim, `qualificado` ou `desqualificado` com as respostas,
o resumo e o motivo; o lp-forms-crm manda o qualificado ao webhook da Growth.

## Criterios de aceite

| ID | Criterio | Como verificar |
|---|---|---|
| CA-001 | Funil `chatclean_lp_redirect` parcial vira o caminho `redirecionamento` | teste |
| CA-002 | Sem registro, a frase da pagina marca o lead; lead com formulario da LP nao | teste |
| CA-003 | Lead do numero ja triado (complete ou disqualified) segue como lead comum | teste |
| CA-004 | O plantao da LP (spec 0008) nao trata o lead do numero como lead de formulario | teste |
| CA-005 | Perguntas: atendentes, cargo, empresa, dor (com as cinco opcoes da LP), nesta ordem | teste |
| CA-006 | O funil dos outros leads nao muda | teste e suite antiga |
| CA-007 | No maximo seis perguntas (quatro e duas repeticoes) | teste |
| CA-008 | Cargo dito na conversa e capturado | teste |
| CA-009 | Quatro respostas, com empresa e equipe, qualificam | teste |
| CA-010 | "So eu" desqualifica na hora | teste |
| CA-011 | "Nao tenho empresa" desqualifica com motivo `sem_empresa` (e nao pelo fecho de fora do perfil) | teste |
| CA-012 | Triagem que acaba sem todas as respostas nao qualifica (`triagem_incompleta`) | teste |
| CA-013 | A mensagem final nao promete atendente "agora" fora do horario e nao fala de reuniao | teste |
| CA-014 | O registro leva respostas, resumo e motivo; nome do perfil so sem o nome dito | teste |
| CA-015 | A nota do qualificado diz para qual vendedor foi transferido e que foi a Growth; sem vendedor, que ficou na fila; a do desqualificado nao fala de transferencia | teste |
| CA-016 | A abertura diz que ele confirmou o numero e ja faz a primeira pergunta | teste |
| CA-017 | Codigos novos da LP (cinco dores, "Mais de 10") viram texto | teste |
| CA-018 | Respostas do formulario nativo da Meta preenchem empresa, equipe e dor | teste |
| CA-019 | `registrarNumero` chama `ia_redirect_registrar` e nunca derruba o atendimento | teste |
| CA-020 | Lead do numero nunca recebe oferta de horario; so o qualificado passa pelo rodizio, no fim da triagem | revisao do index.js e teste ponta a ponta |
| CA-021 | O lead do numero tem rodizio proprio (`pagina-do-numero`), separado do da LP | teste |

## Fora de escopo

- O template de recepcao (lead que confirmou e nao chamou em 10 min): e do lp-forms-crm, com o
  template do Felix (segredo `TEMPLATE_REDIRECT`).
- Mudar o funil do lead organico ou da LP.

## Riscos

| Risco | Mitigacao |
|---|---|
| Lead que recusa responder some (triagem incompleta nao vai para a Growth) | Fica registrado na planilha com o motivo; a Growth decide se quer receber esses tambem |
| Extracao confundir "sou autonomo" com sem empresa | Prompt: autonomo que atende clientes NAO e semEmpresa; "so eu" desqualifica do mesmo jeito |
| SUPABASE_IA_KEY sem permissao na funcao nova | `ia_redirect_registrar` e so service_role, a mesma chave de `ia_lead_formulario`; falha vira log e o atendimento segue |
