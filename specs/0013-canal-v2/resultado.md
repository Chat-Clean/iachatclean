# Resultado de 17/12/2026

A versão de atendimento simultâneo substitui a proposta inicial de duas instâncias. Passaram os 461 testes em 34 arquivos, lint, checagem de tipos e sintaxe. As simulações locais adicionais usaram rede bloqueada, modelo e HTTP simulados.

- A beta respondeu também com o V2 ausente ou incompleto. Os quatro caminhos da beta permaneceram registrados.
- No mesmo processo e com telefone e ID de mensagem iguais, a beta retornou a resposta síncrona e usou o Push para a equipe. O V2 confirmou o evento e usou somente a API da conversa para resposta, nota e transferência.
- O teste verificou rejeição de credenciais trocadas, filtros de conta e caixa, notas privadas, eco, atendimento humano, reenvio e reinício de conversa. Em memória e em Redis simulado, as rotinas de retomada da beta não encontraram o estado do V2.
- A verificação local com os parsers do Express aceitou um JSON UTF-8 assinado pelo OpenSSL e rejeitou o corpo modificado, a assinatura ausente, a chave errada e o horário fora da janela. A rota da beta aceitou tanto JSON quanto formulário.
- O robô IA ChatClean foi cadastrado sem canal na conta 1. A entrega real não foi testada. Não atribuir conversas até configurar e validar o serviço.

## Configuração após revisão

1. Preservar no EasyPanel a configuração da beta, inclusive `WEBHOOK_SECRET`, `CC_PUSH_URL`, `EQUIPE_NUMERO` e `REDIS_PREFIX`. Publicar primeiro com `CC_V2_ENABLED=false` e validar a saúde do serviço.
2. Usar `CC_V2_URL=https://chat.chatclean.com.br`, `CC_V2_ACCOUNT_ID=1` e `CC_V2_INBOX_ID` da caixa aprovada. Guardar o token do robô em `CC_V2_BOT_TOKEN`. Usar o Segredo do Webhook do próprio robô em `CC_V2_WEBHOOK_SECRET`. Não copiar as credenciais da beta.
3. No robô do V2, usar a origem HTTPS da IA com caminho `/v2/webhook`. Deixar o campo de autenticação adicional vazio. O V2 assina cada evento usando HMAC-SHA256 sobre o instante, um ponto e os bytes originais do JSON. A IA verifica `X-Chatwoot-Timestamp` (tolerância de cinco minutos) e `X-Chatwoot-Signature` antes de processar o evento. A IA usa o token do robô em `api_access_token` para consultar a conversa e fazer os POSTs em `/api/v1/accounts/{conta}/conversations/{id}/messages` e `/toggle_status`.
4. Para um piloto autorizado, restringir `CC_V2_ALLOWED_CONTACTS` aos números aprovados antes de ativar `CC_V2_ENABLED=true`. Lista vazia permite a caixa inteira. O piloto e a reconexão de WhatsApp dependem de autorização explícita. Não importar históricos.
