# Lead da página de disparos

A página forms.chatclean.com.br/disparos usa o mesmo formulário da LP principal, com duas perguntas próprias: o tamanho da base e o objetivo dos disparos. O lead entra em `lp_forms_leads` com o funil `chatclean_lp_disparos`, e `ia_lead_formulario` devolve `base` e `objetivo`. Sem esta spec a IA trataria esse lead como quem fez o diagnóstico de atendimento.

- CA-001. Reconhecer o funil e traduzir a origem, a dor, a base e o objetivo. As duas respostas novas entram também na nota do vendedor.
- CA-002. Na abertura e no botão "Continuar", falar do formulário sobre disparos, e não de "diagnóstico".
- CA-003. Durante toda a conversa, responder sobre disparos só com o que a plataforma faz. Não citar valores, não garantir que o número não será bloqueado, não recomendar lista comprada e não prometer vendas nem retorno. O custo fica para o especialista, na reunião.
- CA-004. Leads das outras páginas continuam iguais.

As dores novas da LP principal (16/12) e a faixa `11+` de atendentes também passam a ser traduzidas.

O horário não muda: o lead tem fonte `lp`, então vale o plantão da spec 0008. No expediente do Comercial quem atende são os vendedores; fora dele, a IA.
