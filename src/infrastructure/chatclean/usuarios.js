// =============================================================
//  USUARIOS DA CHATCLEAN (spec 0006) - rota de listar atendentes.
//
//  A URL autenticada do Push (CC_PUSH_URL) e
//      https://host/v1/api/external/{uuid}/?token=JWT
//  e a de usuarios, no mesmo modelo da API de templates, e
//      https://host/v1/api/external/users/{uuid}/?token=JWT
//
//  Guarda a lista em cache. Se a rota falhar, devolve o ultimo cache; sem
//  cache, devolve null. Nunca lanca.
// =============================================================

function urlDeUsuarios(pushUrl) {
    const bruta = String(pushUrl || '').trim();
    if (!bruta) return null;
    const idx = bruta.indexOf('?');
    const caminho = (idx === -1 ? bruta : bruta.slice(0, idx)).replace(/\/+$/, '');
    const consulta = idx === -1 ? '' : bruta.slice(idx);
    const m = /^(.*\/external)\/([^/]+)$/.exec(caminho);
    if (!m) return null;
    return `${m[1]}/users/${m[2]}/${consulta}`;
}

function listaDe(corpo) {
    if (Array.isArray(corpo)) return corpo;
    if (corpo && Array.isArray(corpo.users)) return corpo.users;
    if (corpo && Array.isArray(corpo.data)) return corpo.data;
    return null;
}

function criarListaDeUsuarios({ pushUrl, http, aviso = () => {}, ttlMs = 10 * 60 * 1000, agora = Date.now, timeout = 15000 }) {
    const url = urlDeUsuarios(pushUrl);
    let cache = null; // { lista, em }

    return {
        configurado: () => Boolean(url),
        async listar() {
            if (!url) return null;
            if (cache && agora() - cache.em < ttlMs) return cache.lista;
            try {
                const { data } = await http.get(url, { timeout });
                const lista = listaDe(data);
                if (!lista) throw new Error('resposta da rota de usuarios sem lista');
                cache = { lista, em: agora() };
                return lista;
            } catch (e) {
                const motivo = (e.response && e.response.status) ? `HTTP ${e.response.status}` : e.message;
                aviso(cache
                    ? `Rota de usuarios falhou (${motivo}); usando a lista guardada.`
                    : `Rota de usuarios falhou (${motivo}); sem lista guardada.`);
                return cache ? cache.lista : null;
            }
        }
    };
}

module.exports = { urlDeUsuarios, criarListaDeUsuarios };
