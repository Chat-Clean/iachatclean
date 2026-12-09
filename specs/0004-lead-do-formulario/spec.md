# SPEC 0004 - Ler o lead antes de falar (playbook do agente comercial, dezembro de 2026)

## Problema

O playbook da ORB (dezembro de 2026, secao 01) manda a IA conferir o que ja sabe do lead antes da
primeira mensagem e escolher um de tres caminhos: completo, parcial ou sem informacao. Hoje todo
lead recebe a abertura generica e quem ja respondeu o diagnostico da LP ouve a pergunta da empresa
de novo (divida D-13, deixada fora da spec 0003 por falta da fonte).

A fonte agora existe: as LPs gravam cada etapa do formulario em `lp_forms_leads` (com empresa e
funil desde 01/12, DEV-214/DEV-223) e o formulario nativo da Meta grava em `ig_forms_leads`, no
Supabase das LPs.

## Decisoes

| Assunto | Decisao |
|---|---|
| Acesso | Funcao `ia_lead_formulario(p_whatsapp)` no Supabase (migracao no repo `Chat-Clean/lp-growth`, `20261202_ia_lead_formulario.sql`). `security definer`, execucao so para `service_role`: a chave anon, que esta no site, nao consulta telefone de ninguem |
| O que volta | Origem (funil ou formulario da Meta), se completou, nome, empresa, equipe, volume, segmento e dor. Nada de e-mail, rastreio de anuncio ou controle da automacao |
| Janela | Formulario com atividade nos ultimos 30 dias. Mais antigo, o lead e "sem informacao" (decisao do Felix, 02/12) |
| Numero | Comparacao ignora o 9o digito (DDD 84, 87, 92 chegam sem o 9) |
| Dois formularios | Vale o mais recente |
| Quando consulta | Na primeira mensagem do atendimento (historico vazio), uma vez. Prazo de 2,5 s; erro, demora ou falta de configuracao viram "sem informacao", sem derrubar o turno |
| Completo | A abertura reconhece (nome e uma ou duas respostas), conecta com o que a ChatClean resolve e faz a proxima pergunta do funil, normalmente quem decide. A empresa do formulario conta como respondida |
| Parcial | Reconhece o que ele respondeu e pede so a proxima informacao que falta |
| Sem informacao | Abertura generica da spec 0003, sem mudanca (a troca da pergunta de abertura e o item 3 do plano, fora desta spec) |
| Nome | O nome do formulario conta como nome dito pelo lead; nome com numero e descartado |
| Nota | Linha "Formulario: <origem>, completo/parou no meio - respostas" |

## Criterios de aceite

Todos em `test/unidade/lead-do-formulario.test.js`.

| ID | Criterio |
|---|---|
| CA-001 | Completo traduz os codigos da LP para o texto que o lead escolheu |
| CA-002 | Parcial vira caminho parcial e guarda a origem |
| CA-003 | Sem dado vira sem informacao |
| CA-004 | Formulario da Meta e sempre completo e usa as respostas livres |
| CA-005 | Segmento "Outro" conta como nao respondido; nome com numero e descartado |
| CA-006 | Aplicar nao sobrescreve o que o lead disse na conversa |
| CA-007 | Com a empresa do formulario, o funil vai direto para quem decide |
| CA-008 | Sem informacao so marca o caminho |
| CA-009 | Abertura do completo usa as respostas e vai para quem decide, sem pedir a empresa |
| CA-010 | Abertura do parcial retoma e pede so o que falta |
| CA-011 | Sem informacao mantem a abertura generica |
| CA-012 | O caminho so muda a primeira mensagem; as respostas seguem em "dados ja coletados" |
| CA-013 | A nota diz de onde o lead veio e o que respondeu |
| CA-014 | A consulta chama a funcao com a chave secreta e o telefone |
| CA-015 | Sem configuracao, erro, resposta nula ou demora: null, sem derrubar o atendimento |

## Fora de escopo

- Funil de 4 etapas do playbook (contexto, dor, decisao, momento) e a nova pergunta da abertura
  sem informacao: itens 3 e 6 do plano. Ate la o parcial pede o que falta dentro do funil atual
  (empresa, quem decide, quando).
- Leads de fim de semana e cadencia.

## Configuracao

`SUPABASE_URL` e `SUPABASE_IA_KEY` no Easypanel (ver `.env.example`). Sem elas o comportamento e
o de hoje.

## Riscos

| Risco | Mitigacao |
|---|---|
| Chave secreta no Easypanel | Mesma guarda das outras chaves; pode ser uma secret key so da IA, revogavel sem afetar o resto |
| Lead de outro numero no formulario | So o WhatsApp exato (sem o 9o digito) casa |
| Supabase lento | Prazo de 2,5 s e o turno segue |

## Ajuste depois do primeiro teste real (02/12)

- As tres linhas da abertura chegaram fora de ordem no WhatsApp: no modo sincrono as partes saiam
  no mesmo segundo. A resposta passa a ir numa mensagem so, com as linhas (`enviarMensagensQuebradas`).
- A abertura soava como leitura de ficha ("Vi que na Kekka dev voces acabam perdendo clientes") e a
  pergunta ficou vaga ("sobre isso"). O prompt agora fixa a ordem (oi e o diagnostico, a ligacao com
  a ChatClean, a pergunta citando a empresa) e traz exemplos de tom.
- Segundo teste (02/12): na ordem, mas num bloco so e ainda com cara de relatorio ("Vimos no seu
  diagnostico...", sem o nome). Agora a primeira parte volta no corpo da requisicao e as outras saem
  pela Push API depois, uma por vez, com pausa de digitacao (baloes separados, na ordem). A abertura
  cumprimenta pelo primeiro nome do formulario ("Oi, Nome! Tudo bem?"), diz que e do comercial e viu o
  diagnostico, e pergunta de forma natural; frases de ficha ficam proibidas no prompt.

## Item 3 do plano: abertura sem informacao (02/12, aprovado pelo Felix)

- Lead sem formulario abre com duas linhas: "Oi! Tudo bem? Que bom que voce chamou" e "Pra eu nao te
  mandar texto pronto, me conta rapidinho: quem responde o WhatsApp da empresa hoje, voce ou uma
  equipe?". Sem apresentacao institucional.
- E a unica pergunta da mensagem: a do funil (empresa) fica para a mensagem seguinte.
- Nome so se o lead o disse (regra da spec 0003); nome do perfil nao entra.
- CA-011 revisado, CA-016 e CA-017 novos; CA-005 da spec 0003 revisado.

## Item 5 do plano e cargo da LP (02/12, aprovado pelo Felix)

- Prompt: antes de cada pergunta, uma linha mostrando que entendeu, com as palavras do lead;
  resposta curta basta, sem pedir mais detalhe (CA-021, CA-022).
- A LP passou a perguntar o cargo e grava "Nao tenho empresa" como stage disqualified
  (migracao 20261202_lp_forms_cargo_desqualificado.sql no lp-growth). `ia_lead_formulario` devolve
  cargo e stage. Dono ou autonomo conta como "quem decide" respondido (CA-018); o cargo entra nas
  respostas (CA-019); desqualificado abre como sem informacao (CA-020).

## Atualizacao de 09/12/2026 - botao "Continuar"

O template de formulario incompleto tem um botao "Continuar". O clique chegava como tipo `button`,
caia em "midia nao suportada" e o lead ficava sem resposta (a resposta de fallback ia no corpo da
requisicao, ignorado com `RESPOSTA_VIA_PUSH=true`). Agora resposta de botao ou lista segue como
texto. No clique em "Continuar", a IA rele o formulario, revisa o que falta e retoma dali, uma
pergunta por vez, sem repetir o que ja foi respondido. Testes em `test/unidade/botao-continuar.test.js`.
