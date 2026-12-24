// =============================================================
//  SUPABASE — vendedor da vez (spec 0016)
//
//  Chama crm_vendedor_da_vez no projeto das LPs. O mesmo telefone fica com o
//  mesmo vendedor por 30 dias. Sem configuração, erro ou demora: null, e quem
//  chama usa o rodízio local.
// =============================================================

function criarBuscaDeVendedor({ url, chave, prazoMs = 4000, fetchFn = globalThis.fetch, aviso = () => {} }) {
    const base = String(url || '').replace(/\/+$/, '');

    return async function buscarVendedor(whatsapp, ids, origem) {
        if (!base || !chave) return null;
        try {
            const r = await fetchFn(`${base}/rest/v1/rpc/crm_vendedor_da_vez`, {
                method: 'POST',
                headers: { apikey: chave, Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ p_whatsapp: String(whatsapp), p_vendedores: ids, p_origem: origem }),
                signal: AbortSignal.timeout(prazoMs)
            });
            if (!r.ok) throw new Error(`Supabase respondeu ${r.status}`);
            return await r.json();
        } catch (e) {
            aviso(`Rodizio do banco indisponivel (${e.message}); usando o rodizio local.`);
            return null;
        }
    };
}

module.exports = { criarBuscaDeVendedor };
