# Plano

- `horario.js`: feriados fixos com nome e `nomeDoFeriado(ymd)`; `FERIADOS` aceita `data=Nome`.
- `calendar.js`: `minutosDoDia()` (janela das reuniões) e `horariosLivresDoDia(ymd, agora)`.
- `src/domain/agendamento/PedidoDeHorario.js` (puro): data do pedido, motivo sem horário e textos.
- `OfertaDeHorarios.js`: dia pedido fora da oferta, datas, `pedidoDoTexto` e mensagem longa aceita quando a extração confirma o horário preferido.
- `index.js`: `atenderPedido` substitui `horarioLivrePedido`, na resposta à oferta e antes da primeira oferta.
