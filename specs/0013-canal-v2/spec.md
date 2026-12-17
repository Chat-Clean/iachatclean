# CCV2-140 / #38 — IA ChatClean no V2

A conta ChatClean quer usar o SDR externo no WhatsApp oficial do V2. A beta permanece em operação até a virada.

- CA-001. Receber somente mensagens de entrada públicas de uma conversa pendente sem atendente, na conta e caixa configuradas.
- CA-002. Confirmar o webhook sem esperar o modelo. Responder pela API da conversa de origem. Nunca usar a API da beta para um evento do V2.
- CA-003. Na passagem à equipe, enviar a nota privada e abrir a conversa. Verificar se a equipe já assumiu antes de responder.
- CA-004. Isolar as instâncias. Sem configuração do V2 o serviço antigo segue atendendo a beta. Sem autorização não ligar canais, importar histórico, fazer envios nem disparar automações.

Fora do escopo deste passo ficam o rodízio da beta, a gravação de oportunidades na beta, o plantão e a reativação automática no V2.
