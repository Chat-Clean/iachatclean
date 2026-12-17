# Resultado de 17/12/2026

A adaptação do PR 39 passou em 461 testes de 34 arquivos, lint, verificação de tipos e sintaxe. Uma simulação local com rede bloqueada, modelo e HTTP substituídos verificou o recebimento, a rejeição de token inválido, a restrição de conta e caixa, o descarte de nota, eco e conversa aberta, a deduplicação e a sequência de resposta, nota privada e abertura para a equipe. As chamadas foram simuladas. A entrega real e os anexos de produção continuam sem validação.

Na conta 1, o robô IA ChatClean foi cadastrado sem vínculos. A leitura confirmou zero caixas vinculadas, conversas atribuídas e mensagens. Ainda não há caixa WhatsApp nessa conta. Não atribuir conversas nem vincular canais enquanto o endereço cadastrado for o da beta. Nenhum histórico faz parte deste escopo.

## Preparação da publicação isolada

1. Após autorização, publicar o código em serviço próprio com domínio HTTPS. Preservar a instância comercial e os seus segredos. Usar um Redis separado ou prefixo exclusivo em `REDIS_PREFIX`. Deixar `CC_PUSH_URL` e `EQUIPE_NUMERO` vazios. Manter a agenda e demais integrações reais desligadas nos testes.
2. Configurar `CC_V2_URL=https://chat.chatclean.com.br`, `CC_V2_ACCOUNT_ID=1` e `CC_V2_INBOX_ID` com o identificador da caixa autorizada. Sem essa caixa, manter o processo parado. Definir `CC_V2_BOT_TOKEN` com o token de acesso do robô. Armazenar as chaves somente nas configurações protegidas.
3. Criar um `WEBHOOK_SECRET` exclusivo. No robô, trocar o endereço pelo domínio novo com caminho `/webhook` e definir o cabeçalho Authorization com Bearer seguido de espaço e do novo segredo. O token usado na API de conversas é distinto.
4. Validar o serviço sem ligação a canais. Antes de qualquer piloto, envio, automação ou reconexão, obter autorização com o escopo do teste. Restringir o piloto por `IA_ALLOWED_CONTACTS`. Se necessário, desvincular somente o robô do V2 e parar o serviço novo.
