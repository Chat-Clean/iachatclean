// =============================================================
//  DISTRIBUICAO COMERCIAL (spec 0006) - rodizio entre os vendedores.
//
//  Os vendedores sao configurados pelo ID do usuario na ChatClean, com um
//  rotulo opcional para o log: "12:Roni,34:Lucas". A rota de usuarios so
//  confirma que o ID existe e esta ativo; ela ja vem filtrada pelo tenant do
//  token, entao nao ha filtro de tenant aqui.
//
//  Modulo puro: sem I/O e sem process.env.
// =============================================================

// "12:Roni, 34:Lucas" -> [{ id: 12, nome: 'Roni' }, { id: 34, nome: 'Lucas' }]
// Ordem preservada; item sem ID numerico ou repetido e ignorado.
function lerVendedores(texto) {
    const vistos = new Set();
    const vendedores = [];
    for (const item of String(texto || '').split(',')) {
        const [idBruto, ...resto] = item.split(':');
        const id = Number(String(idBruto || '').trim());
        if (!Number.isInteger(id) || id <= 0 || vistos.has(id)) continue;
        vistos.add(id);
        const nome = resto.join(':').trim();
        vendedores.push({ id, nome: nome || null });
    }
    return vendedores;
}

function usuarioAtivo(u) {
    if (!u || u.deletedAt) return false;
    return u.isActive !== false && u.active !== false;
}

/**
 * Confere os vendedores configurados na lista de usuarios da ChatClean.
 *   vendedores: os que existem e estao ativos, na ordem configurada, com o
 *               nome do rotulo (ou o cadastrado, se nao houver rotulo)
 *   ausentes:   IDs que nao estao na lista ou estao inativos
 * Sem lista (rota fora), confia nos IDs configurados.
 * @param {{ id: number, nome: string | null }[]} configurados
 * @param {any[] | null} usuarios
 */
function conferirVendedores(configurados, usuarios) {
    if (!Array.isArray(usuarios)) {
        return { vendedores: configurados.map(v => ({ id: v.id, nome: v.nome || `usuario ${v.id}` })), ausentes: [] };
    }
    const porId = new Map(usuarios.filter(u => u && u.id !== undefined && u.id !== null).map(u => [Number(u.id), u]));
    const vendedores = [];
    const ausentes = [];
    for (const v of configurados) {
        const u = porId.get(v.id);
        if (!usuarioAtivo(u)) { ausentes.push(v.id); continue; }
        vendedores.push({ id: v.id, nome: v.nome || u.name || `usuario ${v.id}` });
    }
    return { vendedores, ausentes };
}

// Cada grupo de lead tem o proprio rodizio, para os dois vendedores receberem
// a mesma quantidade de formularios completos, de incompletos e de leads sem
// formulario. O caminho vem da spec 0004 (lead.formulario.caminho); o da
// pagina do numero (spec 0013) tem rodizio proprio.
const GRUPOS = Object.freeze({
    completo: { chave: 'formulario-completo', rotulo: 'formulario completo' },
    incompleto: { chave: 'formulario-incompleto', rotulo: 'formulario incompleto' },
    paginaDoNumero: { chave: 'pagina-do-numero', rotulo: 'pagina do numero' },
    semFormulario: { chave: 'sem-formulario', rotulo: 'sem formulario' }
});

function grupoDoLead(lead) {
    const caminho = lead && lead.formulario && lead.formulario.caminho;
    if (caminho === 'completo') return GRUPOS.completo;
    if (caminho === 'parcial') return GRUPOS.incompleto;
    if (caminho === 'redirecionamento') return GRUPOS.paginaDoNumero;
    return GRUPOS.semFormulario;
}

// `contador` e o numero da vez (0, 1, 2...): a vez N cai em N % quantidade.
function escolherDaVez(vendedores, contador) {
    if (!vendedores || !vendedores.length) return null;
    const n = Number.isInteger(contador) && contador >= 0 ? contador : 0;
    return vendedores[n % vendedores.length];
}

module.exports = { GRUPOS, grupoDoLead, lerVendedores, conferirVendedores, escolherDaVez };
