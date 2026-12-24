// =============================================================
//  STORE — estado da conversa persistido em Redis
//  Fallback automático para memória se REDIS_URL não estiver definido
//  (mantém o comportamento em dev/local, sem quebrar nada).
//
//  Env:
//    REDIS_URL     = redis://:senha@host:6379  (ex.: instância do Easypanel)
//    REDIS_PREFIX  = namespace das chaves (padrão: chatclean-sdr)
// =============================================================

const REDIS_URL    = process.env.REDIS_URL || '';
const PREFIX       = process.env.REDIS_PREFIX || 'chatclean-sdr';
const LEAD_TTL_SEG = 60 * 60 * 24 * 30;   // 30 dias — conversas paradas expiram sozinhas

let redis = null;
let usingRedis = false;
const mem = new Map();   // fallback: estado das conversas
const memLeads = [];     // fallback: leads qualificados (histórico)

if (REDIS_URL) {
    try {
        const Redis = require('ioredis');
        redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 3 });
        redis.on('connect', () => console.log('🗄️  Redis conectado'));
        redis.on('error', (e) => console.error('❌ Redis:', e.message));
        usingRedis = true;
    } catch (e) {
        console.error('❌ Falha ao iniciar o Redis, usando memória:', e.message);
        usingRedis = false;
    }
}

// Beta: uma chave por número. V2: uma por conversa ("v2:conta:conversa").
const leadKey = (id) => id.startsWith('v2:') ? `${PREFIX}:${id}` : `${PREFIX}:lead:${id}`;
const idsEmMemoria = (v2) => [...mem.keys()].filter(id => id.startsWith('v2:') === v2);
const leadsListKey = `${PREFIX}:leads`;
const lockKey      = (chatId) => `${PREFIX}:lock:${chatId}`;

function isRedis() { return usingRedis; }

// Lock de processamento CROSS-INSTÂNCIA (Redis SET NX PX). Garante que, se
// houver mais de um container, o mesmo lead não seja processado em paralelo.
// Sem Redis, retorna true (o lock em memória do index.js já basta numa instância).
// Fail-open: se o Redis falhar, não trava o atendimento.
async function acquireLock(chatId, ttlMs = 60000) {
    if (!usingRedis) return true;
    try {
        const r = await redis.set(lockKey(chatId), '1', 'PX', ttlMs, 'NX');
        return r === 'OK';
    } catch (e) {
        console.error('❌ acquireLock:', e.message);
        return true; // fail-open
    }
}
async function releaseLock(chatId) {
    if (!usingRedis) return;
    try { await redis.del(lockKey(chatId)); }
    catch (e) { console.error('❌ releaseLock:', e.message); }
}

// Estado da conversa (leadData) por número
async function getLead(chatId) {
    if (usingRedis) {
        try {
            const s = await redis.get(leadKey(chatId));
            return s ? JSON.parse(s) : null;
        } catch (e) {
            console.error('❌ getLead:', e.message);
            return mem.get(chatId) || null;
        }
    }
    return mem.get(chatId) || null;
}

async function saveLead(chatId, leadData) {
    if (usingRedis) {
        try {
            await redis.set(leadKey(chatId), JSON.stringify(leadData), 'EX', LEAD_TTL_SEG);
            return;
        } catch (e) {
            console.error('❌ saveLead:', e.message);
        }
    }
    mem.set(chatId, leadData);
}

async function deleteLead(chatId) {
    if (usingRedis) {
        try { await redis.del(leadKey(chatId)); return; }
        catch (e) { console.error('❌ deleteLead:', e.message); }
    }
    mem.delete(chatId);
}

// Lista os chatIds com estado ativo (para o varredor de follow-up).
// Redis: SCAN por prefixo. Memória: chaves do Map. Com { v2: true }, as do V2.
async function scanLeadIds({ v2 = false } = {}) {
    if (usingRedis) {
        try {
            const ids = [];
            const prefixo = v2 ? `${PREFIX}:` : `${PREFIX}:lead:`;
            let cursor = '0';
            do {
                const [next, keys] = await redis.scan(cursor, 'MATCH', v2 ? `${prefixo}v2:*` : `${prefixo}*`, 'COUNT', 200);
                cursor = next;
                for (const k of keys) ids.push(k.slice(prefixo.length));
            } while (cursor !== '0');
            return ids;
        } catch (e) {
            console.error('❌ scanLeadIds:', e.message);
            return idsEmMemoria(v2);
        }
    }
    return idsEmMemoria(v2);
}

// Leads qualificados (histórico append-only)
async function appendLeadFinalizado(registro) {
    if (usingRedis) {
        try { await redis.rpush(leadsListKey, JSON.stringify(registro)); return; }
        catch (e) { console.error('❌ appendLeadFinalizado:', e.message); }
    }
    memLeads.push(registro);
}

// Contador atomico para rodizios (INCR no Redis; em memoria sem Redis).
// Devolve 0, 1, 2... Se o Redis falhar, cai no contador em memoria: o rodizio
// pode repetir uma vez, mas o atendimento nao trava.
const contadores = new Map();
async function proximoContador(nome) {
    if (usingRedis) {
        try { return (await redis.incr(`${PREFIX}:contador:${nome}`)) - 1; }
        catch (e) { console.error('❌ proximoContador:', e.message); }
    }
    const atual = contadores.get(nome) || 0;
    contadores.set(nome, atual + 1);
    return atual;
}

module.exports = { proximoContador, isRedis, getLead, saveLead, deleteLead, appendLeadFinalizado, scanLeadIds, acquireLock, releaseLock };
