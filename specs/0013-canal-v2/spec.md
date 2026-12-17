# CCV2-140 / #38 — IA ChatClean na beta e no V2

A mesma aplicação atende as duas versões em paralelo. Não migrar históricos.

- CA-001. Manter as rotas, autenticação, resposta síncrona e Push da beta, inclusive quando o V2 estiver desativado ou incompleto.
- CA-002. Aceitar em `POST /v2/webhook` somente o evento autenticado de entrada pública em conversa pendente sem atendente na conta e caixa autorizadas. Confirmar sem esperar a IA.
- CA-003. Responder pela API do V2 na conversa de origem. Consultar o estado antes do envio. Na transferência, registrar nota privada e abrir a conversa.
- CA-004. Separar os dois canais mesmo quando coincidirem telefone e ID de mensagem. Não encaminhar dados do V2 ao Push, rodízio, histórico, plantão, retomadas ou funil da beta.
- CA-005. Manter a rota do V2 desativada por padrão. Piloto, envios, automações e reconexão de WhatsApp exigem autorização separada.

O escopo do V2 inclui atendimento e transferência. A operação de CRM específica do V2 fica fora desta etapa.
