# CCV2-140 — Agenda do dia que o lead pede

Antes, quando o lead pedia um dia fora dos dois horários oferecidos ("segunda-feira às 10h"), a IA só procurava aquela hora nos próximos dias úteis e respondia que não havia horário. Ela não olhava a agenda do dia pedido nem explicava o motivo.

- CA-001. Entender o dia pedido mesmo fora da oferta: dia da semana (inclusive sábado, domingo e "segunda-feira"), hoje, amanhã, depois de amanhã, "dia 28" e "28/12". "A segunda" sozinha continua sendo a segunda opção.
- CA-002. Dia útil com a hora pedida livre: agendar nesse horário, como já acontecia.
- CA-003. Dia útil com a hora ocupada, ou sem hora: oferecer até quatro horários livres daquele dia, espalhados entre manhã e tarde, respeitando o período pedido ("de manhã", "à tarde").
- CA-004. Fim de semana: explicar que o time não faz reuniões aos sábados e domingos, dizer a janela de reuniões e oferecer os próximos horários.
- CA-005. Feriado: dizer qual é o feriado ("O dia 25/12 é feriado de Natal") e oferecer os próximos horários. Os feriados extras do env `FERIADOS` aceitam nome (`2027-02-09=Carnaval`). O formato sem nome continua valendo.
- CA-006. Hora fora da janela de reuniões (antes das 10h ou depois do último início, 16h40): explicar a janela e oferecer os horários livres do dia pedido. Sem dia, oferecer os próximos horários.
- CA-007. Dia cheio: avisar e oferecer os próximos horários.
- CA-008. Vale também quando o lead diz o dia ou a hora antes de qualquer oferta, desde que a extração confirme um horário preferido.

Fora do escopo: feriados móveis automáticos (Carnaval, Sexta-feira Santa, Corpus Christi) e feriados estaduais ou municipais; esses continuam entrando pelo env `FERIADOS`.
