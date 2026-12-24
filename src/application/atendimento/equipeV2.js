// =============================================================
//  EQUIPE NO CHATCLEAN V2 (spec 0016)
//
//  Passa a conversa da IA para as pessoas: nota, dono e conversa aberta. O
//  vendedor da vez vem do banco das LPs (crm_vendedor_da_vez), a mesma conta
//  que a função lp-forms-crm usa: o lead cai com a mesma pessoa pelos dois
//  caminhos. Banco fora: rodízio local, para o lead não ficar sem dono.
//
//  O dono entra ANTES de abrir: conversa aberta sem dono é distribuída pelo
//  próprio canal a qualquer usuário.
// =============================================================

const { escolherDaVez, grupoDoLead } = require('../../domain/atendimento/DistribuicaoComercial');

// Nomes dos rodízios no banco, iguais aos da lp-forms-crm.
const ORIGEM = Object.freeze({ 'formulario-completo': 'completo', 'formulario-incompleto': 'parcial' });

/**
 * @param {{ cliente: any, vendedores: { id: number, nome: string | null }[], timeSuporte?: number,
 *   buscarVendedor: (chatId: string, ids: number[], origem: string) => Promise<number | null>,
 *   proximoContador: (chave: string) => Promise<number>, aviso?: (mensagem: string) => void }} deps
 */
function criarEquipeV2({ cliente, vendedores, timeSuporte = 0, buscarVendedor, proximoContador, aviso = () => {} }) {
    const falha = (e) => e.response?.status || e.code || e.message;

    async function vendedorDoLead(lead, chatId) {
        if (!vendedores.length) return null;
        const jaTem = lead.vendedorAtribuido && vendedores.find((v) => v.id === lead.vendedorAtribuido.id);
        if (jaTem) return jaTem;
        const grupo = grupoDoLead(lead);
        const ids = vendedores.map((v) => v.id);
        const id = await buscarVendedor(chatId, ids, ORIGEM[grupo.chave] || grupo.chave);
        const vendedor =
            vendedores.find((v) => v.id === id) ||
            escolherDaVez(vendedores, await proximoContador(`rodizio-v2:${grupo.chave}`));
        lead.vendedorAtribuido = { id: vendedor.id, nome: vendedor.nome, grupo: grupo.rotulo };
        return vendedor;
    }

    // Dono e conversa aberta. Sem conseguir o dono, abre assim mesmo: melhor na
    // distribuição do canal do que parada com a IA calada.
    async function entregar({ destino, lead, chatId, suporte = false }) {
        const vendedor = suporte ? null : await vendedorDoLead(lead, chatId);
        const alvo = suporte ? (timeSuporte ? { time: timeSuporte } : null) : vendedor && { usuario: vendedor.id };
        if (alvo) {
            try {
                await cliente.atribuir(destino, alvo);
            } catch (e) {
                aviso(`V2: conversa ${destino.conversationId} aberta sem o dono escolhido (${falha(e)}).`);
            }
        }
        await cliente.passarParaEquipe(destino);
        return vendedor;
    }

    // Repasse com nota. Devolve true quando a equipe ficou com a conversa. Se a
    // nota saiu e a transferência falhou, a próxima tentativa não repete a nota.
    async function repassar({ destino, lead, chatId, nota, suporte = false }) {
        try {
            const s = await cliente.situacao(destino);
            if (!s.pendente && !s.aberta) return true; // resolvida ou adiada por alguém: nada a passar
            if (!lead.notaDoRepasseEm) {
                await cliente.enviarNota(destino, nota);
                lead.notaDoRepasseEm = Date.now();
            }
            if (s.pendente) await entregar({ destino, lead, chatId, suporte });
            lead.notaDoRepasseEm = null;
            return true;
        } catch (e) {
            aviso(`V2: repasse da conversa ${destino.conversationId} falhou (${falha(e)}).`);
            return false;
        }
    }

    return { vendedorDoLead, entregar, repassar };
}

module.exports = { criarEquipeV2 };
