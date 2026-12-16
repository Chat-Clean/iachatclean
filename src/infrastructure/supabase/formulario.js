// =============================================================
//  SUPABASE — formulario que o lead preencheu antes de chamar (spec 0004)
//
//  Chama a funcao ia_lead_formulario(p_whatsapp) do projeto Supabase das LPs.
//  Ela devolve so o necessario para a abertura: origem, se completou e as
//  respostas. A funcao so aceita a chave secreta (service_role), nunca a anon.
//
//  Nunca derruba o atendimento: sem configuracao, erro, resposta estranha ou
//  demora acima do prazo, devolve null e o lead segue como "sem informacao".
//
//  O cliente HTTP entra por parametro (fetch nos testes); quem le o ambiente e
//  o chamador.
// =============================================================

const PRAZO_PADRAO_MS = 2500;

function criarBuscaDeFormulario({ url, chave, prazoMs = PRAZO_PADRAO_MS, fetchFn = globalThis.fetch, aviso = () => {} }) {
    const base = String(url || '').replace(/\/+$/, '');
    const ativo = Boolean(base && chave && fetchFn);

    async function buscar(whatsapp) {
        if (!ativo || !whatsapp) return null;
        const controle = new AbortController();
        const timer = setTimeout(() => controle.abort(), prazoMs);
        try {
            const r = await fetchFn(`${base}/rest/v1/rpc/ia_lead_formulario`, {
                method: 'POST',
                headers: {
                    apikey: chave,
                    Authorization: `Bearer ${chave}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ p_whatsapp: String(whatsapp) }),
                signal: controle.signal
            });
            if (!r.ok) {
                aviso(`Formulario: Supabase respondeu ${r.status}; lead segue sem informacao.`);
                return null;
            }
            const dados = await r.json();
            return dados && typeof dados === 'object' && !Array.isArray(dados) ? dados : null;
        } catch (e) {
            aviso(`Formulario: ${e.name === 'AbortError' ? 'passou de ' + prazoMs + 'ms' : e.message}; lead segue sem informacao.`);
            return null;
        } finally {
            clearTimeout(timer);
        }
    }

    // Spec 0013: evento da pagina do numero (chegou, qualificado, desqualificado)
    // na funcao ia_redirect_registrar. Devolve o lead_id ou null; nunca lanca.
    async function registrarNumero(whatsapp, evento, dados = {}) {
        if (!ativo || !whatsapp || !evento) return null;
        const controle = new AbortController();
        const timer = setTimeout(() => controle.abort(), prazoMs);
        try {
            const r = await fetchFn(`${base}/rest/v1/rpc/ia_redirect_registrar`, {
                method: 'POST',
                headers: {
                    apikey: chave,
                    Authorization: `Bearer ${chave}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ p_whatsapp: String(whatsapp), p_evento: String(evento), p_dados: dados || {} }),
                signal: controle.signal
            });
            if (!r.ok) {
                aviso(`Pagina do numero: Supabase respondeu ${r.status} ao registrar "${evento}".`);
                return null;
            }
            const id = await r.json();
            return typeof id === 'string' && id ? id : null;
        } catch (e) {
            aviso(`Pagina do numero: ${e.name === 'AbortError' ? 'passou de ' + prazoMs + 'ms' : e.message} ao registrar "${evento}".`);
            return null;
        } finally {
            clearTimeout(timer);
        }
    }

    return { ativo, buscar, registrarNumero };
}

module.exports = { criarBuscaDeFormulario };
