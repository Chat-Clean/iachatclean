# 0016 — Automações da beta no ChatClean V2

Pedido de 24/12/2026: migrar para a plataforma nova (chat.chatclean.com.br, conta 56972, caixa 76) tudo que a IA ainda fazia só na beta. Substitui o CA-004 da spec 0013 no que toca a rodízio, plantão, retomadas e funil. O caminho da beta continua funcionando.

- CA-001. Plantão (spec 0008) também no V2, com o mesmo horário (seg a sex, 8h46 às 18h, fora feriado). Fora dele a IA atende o lead do formulário e guarda o repasse; na abertura saem a nota com resumo, o dono e a conversa aberta.
- CA-002. No horário comercial, lead do formulário que escreve com a conversa ainda pendente vai ao vendedor da vez e a IA não responde. No V2 ninguém mais põe dono no lead (na beta era o ClickMetrics). A nota do formulário é da `lp-forms-crm`.
- CA-003. O vendedor da vez vem de `crm_vendedor_da_vez` (Supabase das LPs), a mesma conta da `lp-forms-crm`. Banco fora: rodízio local.
- CA-004. O dono entra antes de a conversa abrir. Sem conseguir o dono, abre assim mesmo. Cliente atual vai ao time do Suporte.
- CA-005. Repasse que falha no meio não repete a nota. Conversa já aberta pela equipe recebe só a nota; resolvida, nada.
- CA-006. Retomadas e lembrete da janela só com a conversa pendente e a janela de 24h aberta (`can_reply`).
- CA-007. Reunião marcada cria oportunidade na etapa REUNIÃO MARCADA (63) com o vendedor como responsável. Falha não atrapalha o agendamento.
- CA-008. O que a automação já mandou antes da IA é lido na própria conversa, em vez de deduzido.
- CA-009. `/reset` e `/repassar` valem no V2 para os números de `PLANTAO_TESTE_CONTATOS`.
- CA-010. Avisos à equipe (robô, loop, agenda fora, repasse falho) viram nota na conversa.

## Configuração

`CC_V2_USER_TOKEN` (token de acesso de um administrador), `CC_V2_VENDEDORES`, `CC_V2_TIME_SUPORTE` e `CC_V2_ETAPA_REUNIAO`. Só o primeiro é obrigatório; os outros têm padrão no código.

## Verificação

`test/unidade/equipe-v2.test.js` e `test/unidade/v2-ponta-a-ponta.test.js` (o serviço inteiro com CRM, Supabase, agenda e OpenAI simulados).
