# Plano

Preservar o serviço Express da beta e adicionar uma rota distinta que não conflite com `/webhook/:token`. Reaproveitar o tradutor e o cliente do PR 39. A rota do V2 valida a autenticação e o evento, deduplica em registro próprio e entrega o destino ao motor do SDR. Usar uma chave por conta e conversa para estado, bloqueios e agrupamento. A resposta do V2 mantém o contexto assíncrono até a chamada à API de conversas. As varreduras existentes só leem as chaves da beta.

Validar os dois canais no mesmo processo com HTTP e modelo simulados, inclusive com a configuração do V2 ausente e incompleta. Manter o V2 desligado na publicação inicial. Para desativar a integração, desvincular o robô e retirar a ativação do V2 sem mudar a configuração da beta.
