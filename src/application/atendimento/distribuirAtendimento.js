// =============================================================
//  DISTRIBUIR ATENDIMENTO (spec 0006)
//
//  No repasse ao Comercial, escolhe o vendedor da vez (rodizio entre os IDs
//  configurados, um rodizio para cada grupo: formulario completo, incompleto
//  e sem formulario) e devolve o que precisa ir na chamada do Push para o ticket
//  cair com ele. Nunca lanca: sem vendedor, devolve null e o repasse segue
//  como antes (fila sem dono). Quem chama registra no log, depois que o Push
//  confirmar, para qual vendedor foi o atendimento.
//
//  Portas recebidas por parametro:
//    listarUsuarios()       -> usuarios da ChatClean (do tenant do token), ou null
//    proximoContador(chave) -> numero da vez (0, 1, 2...), atomico se houver Redis
// =============================================================

const { conferirVendedores, escolherDaVez, grupoDoLead } = require('../../domain/atendimento/DistribuicaoComercial');

const CHAVE_DO_RODIZIO = 'rodizio-comercial';

/**
 * @param {{ vendedores?: { id: number, nome: string | null }[], habilitado?: boolean,
 *   listarUsuarios: () => Promise<any[] | null>, proximoContador: (chave: string) => Promise<number>,
 *   aviso?: (mensagem: string) => void }} deps
 */
function criarDistribuidor({ vendedores = [], habilitado = true, listarUsuarios, proximoContador, aviso = () => {} }) {
    const ativo = habilitado && Array.isArray(vendedores) && vendedores.length > 0;
    let ultimoAviso = '';

    function avisarAusentes(ausentes) {
        const resumo = ausentes.join(',');
        if (resumo === ultimoAviso) return; // nao repete o mesmo aviso a cada lead
        ultimoAviso = resumo;
        if (ausentes.length) aviso(`Distribuicao: usuario(s) ${resumo} nao encontrado(s) ou inativo(s) na ChatClean; fora do rodizio.`);
    }

    return {
        ativo: () => ativo,

        // `lead` e o estado da conversa: o vendedor fica gravado nele e se repete
        // quando o mesmo lead e repassado de novo (nao gasta a vez do rodizio).
        async escolher(lead, chatId) {
            if (!ativo) return null;
            try {
                if (lead && lead.vendedorAtribuido) {
                    const v = lead.vendedorAtribuido;
                    return { userId: v.id, nome: v.nome, grupo: v.grupo || grupoDoLead(lead).rotulo, vez: null, repetido: true };
                }
                const usuarios = await listarUsuarios();
                if (!usuarios) aviso('Distribuicao: rota de usuarios indisponivel; usando os IDs configurados.');
                const conferido = conferirVendedores(vendedores, usuarios);
                avisarAusentes(conferido.ausentes);
                if (!conferido.vendedores.length) {
                    aviso(`Distribuicao: nenhum vendedor ativo; lead ${chatId} segue na fila sem dono.`);
                    return null;
                }
                const grupo = grupoDoLead(lead);
                const vez = await proximoContador(`${CHAVE_DO_RODIZIO}:${grupo.chave}`);
                const vendedor = escolherDaVez(conferido.vendedores, vez);
                if (lead) lead.vendedorAtribuido = { id: vendedor.id, nome: vendedor.nome, grupo: grupo.rotulo };
                return { userId: vendedor.id, nome: vendedor.nome, grupo: grupo.rotulo, vez: vez + 1, repetido: false };
            } catch (e) {
                aviso(`Distribuicao falhou (${e.message}); lead ${chatId} segue na fila sem dono.`);
                return null;
            }
        }
    };
}

module.exports = { criarDistribuidor, CHAVE_DO_RODIZIO };
