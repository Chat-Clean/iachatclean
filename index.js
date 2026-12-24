require('dotenv').config();
const express = require('express');
const OpenAI = require('openai');
const { criarCompletar } = require('./src/infrastructure/openai/completar');
const axios = require('axios');
const FormData = require('form-data');
const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');

const app = express();

// =============================================================
//  CONFIGURAÇÃO — ChatClean (Webhook de entrada + Push API de saída)
//  Variáveis no .env (ver .env.example):
//
//  CC_PUSH_URL     = URL autenticada gerada em Configurações → API/Webhook → Adicionar
//                    (o token JWT já vem embutido como ?token=...; sem header)
//  WEBHOOK_SECRET  = Token opcional para validar o webhook de entrada
//                    (o ChatClean hoje NÃO envia token no header → deixe vazio)
//  EQUIPE_NUMERO   = WhatsApp interno que recebe o resumo dos leads qualificados
//  IA_ALLOWED_CONTACTS = Números liberados na fase de teste (vazio = responde a todos)
//  PORT            = Porta do servidor (padrão: 3000)
// =============================================================
const CC_PUSH_URL    = process.env.CC_PUSH_URL    || '';
const WEBHOOK_SECRET  = (process.env.WEBHOOK_SECRET || '').trim();
const EQUIPE_NUMERO  = process.env.EQUIPE_NUMERO  || '';
const IA_ALLOWED_CONTACTS = (process.env.IA_ALLOWED_CONTACTS || '').split(',').map(s => s.trim()).filter(Boolean);
const PORT           = process.env.PORT           || 3000;
// Chave para proteger os endpoints administrativos (/leads, /diag), que expõem
// dados de leads e config. Sem ela, esses endpoints ficam BLOQUEADOS (não abertos).
const ADMIN_KEY      = process.env.ADMIN_KEY      || '';
// A IA NÃO responde em grupos por padrão (só conversa individual). Para permitir
// grupos no futuro, defina IGNORAR_GRUPOS=false.
const IGNORAR_GRUPOS = (process.env.IGNORAR_GRUPOS || 'true') !== 'false';
// A IA só responde tickets PENDENTES (na fila). Quando um humano aceita a
// conversa (ticket sai de "pending"), a IA para de responder. Para desativar
// esse filtro, defina IA_SO_PENDENTES=false.
const IA_SO_PENDENTES = (process.env.IA_SO_PENDENTES || 'true') !== 'false';
// Rate-limit por número: no máximo RATE_LIMIT_MSGS mensagens por janela de
// RATE_LIMIT_JANELA_S segundos (proteção contra loop/spam e custo OpenAI).
// 0 desativa. Padrão: 20 msgs / 60s.
const RATE_LIMIT_MSGS   = parseInt(process.env.RATE_LIMIT_MSGS   || '20', 10);
const RATE_LIMIT_JANELA = parseInt(process.env.RATE_LIMIT_JANELA_S || '60', 10) * 1000;
// Blindagem anti-loop (contra outras IAs / auto-respondedores): se um mesmo
// contato trocar mais de LOOP_MAX_TURNOS mensagens em LOOP_JANELA_MIN minutos,
// ou repetir a mesma mensagem, a IA PAUSA as respostas para não entrar em
// ping-pong infinito com outro bot.
const LOOP_MAX_TURNOS = parseInt(process.env.LOOP_MAX_TURNOS || '15', 10);
const LOOP_JANELA_MS  = parseInt(process.env.LOOP_JANELA_MIN || '3', 10) * 60 * 1000;
// Janela (ms) para AGRUPAR mensagens rápidas do mesmo cliente antes de responder.
// No WhatsApp o cliente costuma mandar várias mensagens seguidas; juntamos tudo
// num único turno em vez de responder só a primeira e ignorar o resto.
const AGRUPAR_MS     = parseInt(process.env.AGRUPAR_MENSAGENS_MS || '2000', 10);
// Log do payload BRUTO. Desligado por padrao: o corpo traz nome, telefone, URL
// da foto e o wamid (que carrega o numero embutido) — PII sob LGPD no stdout.
// Ligue so para depurar um formato novo, e desligue depois.
const LOG_PAYLOAD_RAW = (process.env.LOG_PAYLOAD_RAW || 'false') === 'true';
// COMO a resposta chega ao lead. Por padrao ela volta no CORPO da requisicao
// (`respostas`) e quem envia e a plataforma que chamou o webhook. Se a
// plataforma NAO le o corpo da resposta, o lead fica sem receber nada: ligue
// esta flag para a resposta sair pela Push API (CC_PUSH_URL), como antes da
// migracao para request/response. Ligada, `respostas` volta vazio de proposito,
// para a mensagem nao ser entregue duas vezes.
const RESPOSTA_VIA_PUSH = (process.env.RESPOSTA_VIA_PUSH || 'false') === 'true';
// Spec 0008: plantao da LP. Fora do horario do Comercial a IA atende o lead que
// veio do formulario da LP e repassa ao vendedor na abertura (8h46). No horario,
// os vendedores atendem. PLANTAO_LP=false volta ao comportamento anterior.
const PLANTAO_LP = (process.env.PLANTAO_LP || 'true') !== 'false';
// Spec 0009: antes da primeira resposta da IA a automacao ja falou com o lead
// (saudacao do ClickMetrics, template do formulario da LP). A IA continua dali.
// CONVERSA_JA_ABERTA=false volta ao comportamento anterior.
const CONVERSA_JA_ABERTA = (process.env.CONVERSA_JA_ABERTA || 'true') !== 'false';
// Modelos da OpenAI por tarefa. Estavam fixos no meio do codigo, em quatro
// lugares diferentes; agora sao uma decisao de configuracao.
const MODELO_RESPOSTA  = process.env.MODELO_RESPOSTA  || 'gpt-4o-mini';
const MODELO_EXTRACAO  = process.env.MODELO_EXTRACAO  || 'gpt-4o-mini';
const MODELO_VISAO     = process.env.MODELO_VISAO     || 'gpt-4o';
// Esforco de raciocinio dos modelos que o suportam (gpt-5, gpt-6-luna): none,
// low, medium, high, xhigh, max. Modelos que nao suportam nao recebem o
// parametro. A resposta ao lead e onde o raciocinio paga; extracao e visao sao
// tarefas mecanicas e, em esforco alto, so comeriam o prazo da resposta.
const MODELO_ESFORCO_RESPOSTA = process.env.MODELO_ESFORCO_RESPOSTA || '';
const MODELO_ESFORCO_APOIO    = process.env.MODELO_ESFORCO_APOIO    || 'low';
// Prazo da fase de resposta. Se o esforco alto nao terminar a tempo, a resposta
// e refeita com esforco "low" nos ultimos RESERVA_RESPOSTA_MS do prazo.
const PRAZO_RESPOSTA_IA_MS = parseInt(process.env.PRAZO_RESPOSTA_IA_MS || '30000', 10);
const RESERVA_RESPOSTA_MS  = 8000;
// Prazo da extracao. Medido com gpt-6-luna: mediana ~4s, mas casos isolados de
// 26s e 36s, com qualquer esforco, vindos da API. Sem prazo, um desses estoura
// o turno. Com 2s de agrupamento + 8s + 30s da resposta, o pior turno fica em ~40s.
const PRAZO_EXTRACAO_MS   = 8000;
const RESERVA_EXTRACAO_MS = 3000;
// Reinicia o atendimento após N horas sem interação do cliente (padrão: 24h).
const RESET_INATIVIDADE = parseInt(process.env.RESET_INATIVIDADE_HORAS || '24', 10) * 3600 * 1000;
// Quem fala com o lead na reuniao, citado na confirmacao ("Lucas te chama aqui
// 5 min antes"). Vazio = "Um especialista do time".
const NOME_ESPECIALISTA = (process.env.NOME_ESPECIALISTA || '').trim();

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const { criarClienteV2 } = require('./src/infrastructure/chatclean/v2/clienteV2');
const { configurarV2, criarWebhookV2 } = require('./src/infrastructure/chatclean/v2/webhookV2');
const canalV2 = configurarV2(process.env);
const clienteV2 = canalV2 && criarClienteV2({ ...canalV2, http: axios });
// Spec 0016: vendedores, time do Suporte e etapa do funil na conta nova.
const V2_TIME_SUPORTE = parseInt(process.env.CC_V2_TIME_SUPORTE || '2', 10);
const V2_ETAPA_REUNIAO = parseInt(process.env.CC_V2_ETAPA_REUNIAO || '63', 10);
const { completar, completarNoPrazo } = criarCompletar({ cliente: openai, aviso: (m) => console.warn('🧠 ' + m) });

const { EMPRESA_INFO, SEGMENTOS, DEPARTAMENTOS } = require('./data');
const {
    SYSTEM_SDR,
    promptExtracao,
    promptResposta,
    promptPosEncaminhamento,
    promptRetomada,
    respostaPadraoPosEncaminhamento,
    mensagemEncaminhamentoSuporte,
    promptResumoDoPlantao
} = require('./prompts');
const { determinarProximoCampo, aplicarCampos, detectarSegmento, registrarTentativa, pediuReuniaoAgora, deveOferecerReuniao, ofertaDepoisDaResposta, pedeEspecialista } = require('./flow');
const ofertaDeHorarios = require('./src/domain/agendamento/OfertaDeHorarios');
const pedidoDeHorario = require('./src/domain/agendamento/PedidoDeHorario');
const convite = require('./src/domain/agendamento/ConviteDaReuniao');
const { decidirParada, respostaInstantanea } = require('./src/domain/atendimento/RegrasDeParada');
const retomadas = require('./src/domain/atendimento/Retomadas');
const { estaEmExpediente, ehFeriadoIso, nomeDoFeriado, proximoExpedienteDepoisDoFechamento, fimDoExpedienteDeHoje } = require('./horario');
const plantaoDaLP = require('./src/domain/atendimento/PlantaoDaLP');
const conversaJaAberta = require('./src/domain/atendimento/ConversaJaAberta');
const relogioDoPlantao = plantaoDaLP.criarPlantao({
    abre: process.env.PLANTAO_ABRE,
    fecha: process.env.PLANTAO_FECHA,
    feriado: ehFeriadoIso
});
// Spec 0010: modo teste. Para os numeros de PLANTAO_TESTE_CONTATOS e sempre
// fora do horario do Comercial, a qualquer hora; o repasse da abertura sai pelo
// comando /repassar. Todo o resto segue o horario real.
const relogioDeTeste = plantaoDaLP.criarPlantao({
    abre: process.env.PLANTAO_ABRE,
    fecha: process.env.PLANTAO_FECHA,
    feriado: ehFeriadoIso,
    sempreForaDoHorario: true
});
const PLANTAO_TESTE_CONTATOS = (process.env.PLANTAO_TESTE_CONTATOS || '').split(',').map(s => s.trim()).filter(Boolean);
const cal = require('./calendar'); // Google Calendar (inerte se não configurado)
const pipeline = require('./pipeline'); // Oportunidades no CRM (inerte se não configurado)
const store = require('./store'); // estado das conversas (Redis + fallback em memória)
// Spec 0006: no repasse ao Comercial, o atendimento cai com um vendedor por vez
// (Roni, Lucas...), pelo ID do usuario na ChatClean. A rota de usuarios so
// confere se o ID existe e esta ativo.
const { lerVendedores } = require('./src/domain/atendimento/DistribuicaoComercial');
const { criarListaDeUsuarios } = require('./src/infrastructure/chatclean/usuarios');
const { criarDistribuidor } = require('./src/application/atendimento/distribuirAtendimento');
const listaDeUsuarios = criarListaDeUsuarios({
    pushUrl: CC_PUSH_URL, http: axios, aviso: (m) => console.warn('👥 ' + m)
});
const VENDEDORES_DO_RODIZIO = lerVendedores(process.env.DISTRIBUICAO_VENDEDORES);
const distribuidor = criarDistribuidor({
    vendedores: VENDEDORES_DO_RODIZIO,
    habilitado: process.env.DISTRIBUICAO_ENABLED !== 'false',
    listarUsuarios: () => listaDeUsuarios.listar(),
    proximoContador: store.proximoContador,
    aviso: (m) => console.warn('👥 ' + m)
});

const VENDEDORES_V2 = lerVendedores(process.env.CC_V2_VENDEDORES || '13:Roni,14:Lucas');
const { criarEquipeV2 } = require('./src/application/atendimento/equipeV2');
const { criarBuscaDeVendedor } = require('./src/infrastructure/supabase/rodizio');
const equipeV2 = canalV2 && criarEquipeV2({
    cliente: clienteV2,
    vendedores: VENDEDORES_V2,
    timeSuporte: V2_TIME_SUPORTE,
    buscarVendedor: criarBuscaDeVendedor({
        url: process.env.SUPABASE_URL,
        chave: process.env.SUPABASE_IA_KEY,
        aviso: (m) => console.warn('👥 ' + m)
    }),
    proximoContador: store.proximoContador,
    aviso: (m) => console.warn('👥 ' + m)
});

const processandoMensagem = new Map(); // lock de processamento (por instância)

// =============================================================
//  UTILITÁRIOS
// =============================================================
// Normalizacao de telefone vive em src/shared/telefone.js (camada pura,
// coberta por test/unidade/telefone.test.js). O legado apenas delega: a
// allow-list continua sendo lida do ambiente aqui, fora da camada pura.
const telefone = require('./src/shared/telefone');

const normalizarPhone = telefone.normalizarPhone;
const contatoPermitido = (numero) => telefone.contatoPermitido(numero, IA_ALLOWED_CONTACTS);
const ehContatoDeTeste = (numero) => PLANTAO_TESTE_CONTATOS.length > 0 && telefone.contatoPermitido(numero, PLANTAO_TESTE_CONTATOS);
// Relogio e expediente de cada lead: o numero de teste vive fora do horario.
const relogioPara = (chatId) => (ehContatoDeTeste(chatId) ? relogioDeTeste : relogioDoPlantao);
function expedientePara(chatId) {
    const real = estaEmExpediente();
    if (!real.aberto || !ehContatoDeTeste(chatId)) return real;
    return { aberto: false, motivo: 'teste', proximoExpediente: proximoExpedienteDepoisDoFechamento() };
}
// Spec 0011: de onde a agenda procura horarios. Com o expediente fechado por
// teste, a partir do fim do expediente de hoje: nada de "hoje as 14h40" junto
// com "o time volta amanha".
function inicioDaAgenda(exp) {
    return exp && exp.motivo === 'teste' ? fimDoExpedienteDeHoje() : new Date();
}

// =============================================================
//  CHATCLEAN — ENVIO VIA PUSH API
//  Um único endpoint autenticado (CC_PUSH_URL) entrega as mensagens.
//  O token JWT já vem embutido na URL como ?token=... (sem header).
// =============================================================
// Contexto do MODO SÍNCRONO (/api/mensagem). Quando ativo, as mensagens
// destinadas ao próprio lead são CAPTURADAS (devolvidas no corpo da resposta)
// em vez de saírem pela Push API. Mensagens para outros números (EQUIPE_NUMERO)
// continuam saindo normalmente por HTTP.
const capturaCtx = new AsyncLocalStorage();
const destinoV2 = () => capturaCtx.getStore()?.destino;
const chaveConversa = ({ chatId, destino }) =>
    destino ? `v2:${destino.accountId}:${destino.conversationId}` : chatId;
// Fora de um turno (varredores): roda fn como se fosse a conversa do lead no V2.
const noCanalV2 = ({ destino, chatId }, fn) =>
    capturaCtx.run({ destino, chatId, mensagens: [], expirado: false, enviadasPorPush: 0 }, fn);
// Espera antes de mandar pela Push API o resto de uma resposta quebrada, para a
// primeira parte (que vai no corpo da requisicao) chegar antes.
const PAUSA_ANTES_DO_RESTO_MS = 2000;

// Lead que chegou pelo V2: a mensagem ou a nota vai para a conversa dele.
async function enviarPeloV2(destino, payloadExtra) {
    try {
        if (!(await clienteV2.pendente(destino))) return false;
        if (payloadExtra.onlyNote) {
            await clienteV2.enviarNota(destino, (payloadExtra.note && payloadExtra.note.body) || payloadExtra.body);
        } else {
            await clienteV2.enviarMensagem(destino, payloadExtra.body);
        }
        return true;
    } catch (e) {
        console.error('Falha na entrega ao ChatClean V2', e.response?.status || e.code);
        return false;
    }
}

async function ccPush(number, payloadExtra = {}) {
    const cap = capturaCtx.getStore();
    if (cap?.destino) {
        if (cap.chatId !== normalizarPhone(number)) return false;
        const enviou = await enviarPeloV2(cap.destino, payloadExtra);
        if (enviou && !payloadExtra.onlyNote) cap.enviadasPorPush += 1;
        return enviou;
    }
    // Resposta ao lead durante um turno síncrono: não sai por push, é devolvida
    // no corpo da requisição. Todo o resto — nota interna no ticket (onlyNote),
    // resumo para a equipe (outro número) e follow-up de reativação (fora de
    // qualquer requisição) — continua saindo normalmente pela Push API.
    // Resposta AO LEAD dentro de um turno — o que distingue de nota interna,
    // resumo para a equipe (outro numero) e follow-up fora de requisicao.
    const respostaAoLead = Boolean(
        cap && payloadExtra.body && !payloadExtra.onlyNote
        && normalizarPhone(number) === cap.chatId
    );
    if (!RESPOSTA_VIA_PUSH && respostaAoLead && !cap.expirado) {
        cap.mensagens.push(String(payloadExtra.body));
        return true;
    }
    if (!CC_PUSH_URL) { console.warn('⚠️ CC_PUSH_URL não configurado no .env — envio ignorado'); return false; }
    try {
        await axios.post(CC_PUSH_URL, {
            number: normalizarPhone(number),
            externalKey: crypto.randomUUID(),
            ...payloadExtra
        }, { headers: { 'Content-Type': 'application/json' }, timeout: 30000 });
        // Sem esta contagem o turno em modo push se declarava silencioso: a
        // captura fica vazia de proposito e o log dizia "nao gerou resposta"
        // logo depois de responder.
        if (respostaAoLead) cap.enviadasPorPush = (cap.enviadasPorPush || 0) + 1;
        return true;
    } catch (e) {
        console.error('❌ Erro no Push ChatClean:', e.response?.data || e.message);
        return false;
    }
}

// Aviso para a equipe: na beta vai ao WhatsApp interno; no V2, nota na conversa.
async function avisarEquipe(chatId, body) {
    if (destinoV2()) return ccPush(chatId, { body, onlyNote: true, note: { body } });
    return EQUIPE_NUMERO ? ccPush(EQUIPE_NUMERO, { body }) : false;
}

async function enviarMensagem(chatId, texto) {
    // Emoji sai aqui, no unico ponto por onde passa toda mensagem ao lead. A
    // regra no prompt e a guarda sao probabilisticas; esta nao e.
    const limpo = removerEmojis(texto);
    if (!limpo || !String(limpo).trim()) return false;
    return ccPush(chatId, { body: limpo });
}

// Quebra a resposta em mensagens curtas (registro de WhatsApp), a menos que
// seja um resumo/encaminhamento (mandado inteiro).
async function enviarMensagensQuebradas(chatId, textoCompleto) {
    if (destinoV2() || /encaminhando|especialista|resumo|repassando/i.test(textoCompleto)) {
        await enviarMensagem(chatId, textoCompleto);
        return;
    }
    const partes = String(textoCompleto).split('\n').filter(p => p.trim());
    const emCaptura = !!capturaCtx.getStore();
    // No modo sincrono as partes saiam juntas, no mesmo segundo, e o WhatsApp
    // as entregava fora de ordem (02/12: a frase do meio chegou antes do "Oi").
    // Um bloco so ficou com cara de robo. Agora a primeira parte volta no corpo
    // da requisicao e as outras saem pela Push API depois, uma de cada vez, com
    // pausa de digitacao: baloes separados e sempre na ordem escrita.
    if (emCaptura) {
        await enviarMensagem(chatId, partes[0] || '');
        const resto = partes.slice(1);
        if (resto.length) {
            capturaCtx.exit(() => setTimeout(async () => {
                for (const parte of resto) {
                    await new Promise(r => setTimeout(r, 1200 + parte.length * 25));
                    await enviarMensagem(chatId, parte);
                }
            }, PAUSA_ANTES_DO_RESTO_MS));
        }
        return;
    }
    for (const parte of partes) {
        // No modo síncrono não faz sentido simular digitação: o fluxo está
        // esperando a resposta e o delay só aumentaria o tempo da requisição.
        if (!emCaptura) await new Promise(r => setTimeout(r, 900 + parte.length * 18));
        await enviarMensagem(chatId, parte);
    }
}

// Notifica a equipe (nota interna no ticket + WhatsApp interno) quando um lead
// é qualificado, e sinaliza a transferência de departamento no CRM.
// Monta o resumo estruturado do lead (reusado na nota da equipe e na descrição do evento).
// Spec 0003: a nota registra so o que o lead disse. Montada em
// src/domain/atendimento/NotaDoVendedor.js; o legado delega.
const { montarNota } = require('./src/domain/atendimento/NotaDoVendedor');
// Spec 0004: formulario que o lead preencheu antes de chamar (Supabase das LPs).
// Sem SUPABASE_URL ou SUPABASE_IA_KEY, todo lead segue como "sem informacao".
const { lerFormulario, aplicarFormulario } = require('./src/domain/atendimento/LeadDoFormulario');
const { criarBuscaDeFormulario } = require('./src/infrastructure/supabase/formulario');
const buscaFormulario = criarBuscaDeFormulario({
    url: process.env.SUPABASE_URL,
    chave: process.env.SUPABASE_IA_KEY,
    aviso: (m) => console.warn('📋 ' + m)
});
function montarResumo(leadData, chatId, opcoes = {}) {
    return montarNota(leadData, chatId, { ...opcoes, departamento: opcoes.departamento || DEPARTAMENTOS.comercial });
}

// Spec 0008: no plantao da LP o repasse ao Comercial espera a abertura. A IA
// segue tirando duvidas e o varredor do plantao manda a nota as 8h46.
function repasseFicaParaAbertura(leadData, chatId) {
    return PLANTAO_LP && plantaoDaLP.plantaoAberto(leadData) && !relogioPara(chatId).comercialAtende(Date.now());
}

// Histórico append-only de leads qualificados
async function registrarLeadFinalizado(leadData, chatId, departamento, segNome) {
    try {
        await store.appendLeadFinalizado({
            chatId, nome: leadData.nome || leadData.nomeContato || null, empresa: leadData.empresa || null,
            segmento: segNome, objetivo: leadData.objetivo || null, dor: leadData.dor || null,
            urgencia: leadData.urgencia || null, decisor: leadData.decisor || null,
            origemAnuncio: leadData.origemAnuncio || null,
            departamento, data: new Date().toISOString()
        });
    } catch (e) { console.error('❌ appendLeadFinalizado:', e.message); }
}

async function notificarEquipe(leadData, chatId, opcoes = {}) {
    const departamento = opcoes.departamento || DEPARTAMENTOS.comercial;
    if (departamento === DEPARTAMENTOS.comercial && !opcoes.naAbertura && repasseFicaParaAbertura(leadData, chatId)) {
        leadData.plantao.repasse = { tagExtra: opcoes.tagExtra || null, em: Date.now() };
        console.log(`Plantao LP: repasse de ${chatId} ao Comercial guardado para a abertura.`);
        return true;
    }
    const segNome = leadData.segmentoKey && SEGMENTOS[leadData.segmentoKey]
        ? SEGMENTOS[leadData.segmentoKey].nome : (leadData.segmento || 'Não informado');
    const resumo = montarResumo(leadData, chatId, opcoes);

    // Spec 0016: no V2 a nota, o dono e a abertura saem pela API da conversa.
    const destino = destinoV2();
    if (destino) {
        const suporte = departamento !== DEPARTAMENTOS.comercial;
        const ok = await equipeV2.repassar({ destino, lead: leadData, chatId, nota: resumo, suporte });
        if (!ok) return false;
        if (suporte && plantaoDaLP.plantaoAberto(leadData)) {
            leadData.plantao.repassadoEm = Date.now();
            leadData.plantao.departamento = departamento;
            leadData.plantao.manterJanelaEm = null;
        }
        await registrarLeadFinalizado(leadData, chatId, departamento, segNome);
        console.log(`✅ V2: conversa ${destino.conversationId} passada para ${suporte ? departamento : leadData.vendedorAtribuido?.nome || 'a equipe'}`);
        return true;
    }

    // Nota interna no ticket do próprio cliente (fica no CRM p/ o atendente).
    // Repasse ao Comercial: o ticket já cai com o vendedor da vez (spec 0006).
    const vendedor = departamento === DEPARTAMENTOS.comercial ? await distribuidor.escolher(leadData, chatId) : null;
    const notaOk = await ccPush(chatId, {
        body: resumo, onlyNote: true, note: { body: resumo },
        ...(vendedor ? { userId: vendedor.userId, forceTicketToUser: true } : {})
    });
    if (vendedor && notaOk) {
        const fila = vendedor.vez ? `, ${vendedor.vez}º do grupo` : ', mesmo vendedor de antes';
        console.log(`🎯 Atendimento transferido para ${vendedor.nome} (id ${vendedor.userId}) — lead ${chatId} — ${vendedor.grupo}${fila}`);
    } else if (vendedor) {
        console.warn(`⚠️ Não foi possível transferir o atendimento de ${chatId} para ${vendedor.nome}: o Push falhou.`);
        leadData.vendedorAtribuido = null;
    }
    // Spec 0008: repasse a outro departamento (Suporte) no plantao fecha o
    // plantao; senao o varredor tambem mandaria o lead ao Comercial na abertura.
    if (departamento !== DEPARTAMENTOS.comercial && notaOk && plantaoDaLP.plantaoAberto(leadData)) {
        leadData.plantao.repassadoEm = Date.now();
        leadData.plantao.departamento = departamento;
        leadData.plantao.manterJanelaEm = null;
    }
    // Resumo também por WhatsApp interno, se houver número da equipe
    if (EQUIPE_NUMERO) await ccPush(EQUIPE_NUMERO, { body: resumo });

    await registrarLeadFinalizado(leadData, chatId, departamento, segNome);

    console.log(`✅ Equipe notificada — lead ${leadData.nome || ''} (${chatId}) → ${departamento}`);
    return notaOk;
}

// A state machine (determinarProximoCampo / aplicarCampos / detectarSegmento)
// vive em ./flow para ser reusada pelo tester local sem duplicar lógica.

// =============================================================
//  FOLLOW-UP DE REATIVAÇÃO (durável — sobrevive a redeploy)
//  Guarda leadData.followUpDueAt e um varredor dispara os vencidos.
// =============================================================
// Spec 0003: ate 3 retomadas (30 min, 1 dia, 3 dias depois da ultima fala do
// lead), nunca entre 21h e 8h. A terceira deixa a porta aberta e encerra.
// Prazos e janela de silencio em src/domain/atendimento/Retomadas.js.
const FOLLOWUP_SWEEP = 2 * 60 * 1000;  // varre a cada 2 min

function agendarFollowUpReativacao(leadData) {
    if (leadData.finalizado || leadData.encerrado) { leadData.followUpDueAt = null; return; }
    // Spec 0008: no plantao da LP so a primeira retomada (30 min). As de 1 e 3
    // dias sairiam com a janela de 24h fechada; o lembrete da janela cuida disso.
    if (PLANTAO_LP && plantaoDaLP.plantaoAberto(leadData) && (leadData.retomadasEnviadas || 0) >= 1) {
        leadData.followUpDueAt = null;
        return;
    }
    leadData.followUpDueAt = retomadas.proximaRetomadaEm(leadData);
}

// A retomada e escrita pela IA, ligada ao que o lead contou, e passa pela
// mesma guarda da resposta. Falha ou violacao cai no texto pronto.
async function gerarRetomada(leadData, n) {
    const proximo = determinarProximoCampo({ ...leadData });
    const final = retomadas.ehUltimaRetomada(n);
    const padrao = retomadas.retomadaPadrao(n, proximo && proximo.campo);
    if (final) return padrao;
    try {
        const completion = await completarNoPrazo({
            model: MODELO_RESPOSTA,
            messages: [
                { role: 'system', content: SYSTEM_SDR },
                ...leadData.conversationHistory.slice(-6).map(h => ({ role: h.role === 'user' ? 'user' : 'assistant', content: h.content })),
                { role: 'user', content: promptRetomada({ leadData, numero: n + 1, final, campoPendente: proximo && proximo.pergunta }) }
            ],
            temperature: 0.7,
            reasoning_effort: MODELO_ESFORCO_RESPOSTA
        }, { ate: Date.now() + PRAZO_RESPOSTA_IA_MS, reservaMs: RESERVA_RESPOSTA_MS });
        const texto = (completion.choices[0].message.content || '').trim();
        if (!texto || !guarda.avaliar(texto, contextoDeQualidade(leadData, estaEmExpediente())).ok) return padrao;
        return texto;
    } catch (e) {
        console.error('❌ Erro ao gerar retomada:', e.message);
        return padrao;
    }
}

// Leads das duas plataformas, para os varredores. No V2 a chave é a conversa;
// o número e o destino ficam no estado, e fn roda dentro do canal dela.
async function paraCadaLead(fn) {
    const ids = await store.scanLeadIds();
    if (canalV2) ids.push(...await store.scanLeadIds({ v2: true }));
    for (const chave of ids) {
        if (processandoMensagem.has(chave)) continue;
        let leadData;
        try { leadData = await store.getLead(chave); } catch (_) { continue; }
        if (!leadData) continue;
        if (!chave.startsWith('v2:')) { await fn({ chave, chatId: chave, leadData }); continue; }
        const canal = leadData.canalV2;
        if (canal) await noCanalV2(canal, () => fn({ chave, chatId: canal.chatId, leadData }));
    }
}

// Mensagem que a IA manda sem o lead ter falado agora: no V2 só com a conversa
// ainda com ela e a janela de 24h aberta. Na beta, sempre (quem barra é o CRM).
async function podePuxarConversa() {
    const destino = destinoV2();
    if (!destino) return true;
    const s = await clienteV2.situacao(destino);
    return s.pendente && s.podeResponder;
}

async function dispararFollowUpReativacao(chave, chatId, leadData) {
    const n = leadData.retomadasEnviadas || 0;
    leadData.followUpDueAt = null;
    if (n >= retomadas.MAX_RETOMADAS || !(await podePuxarConversa())) {
        try { await store.saveLead(chave, leadData); } catch (_) {}
        return;
    }
    const msg = await gerarRetomada(leadData, n);
    leadData.retomadasEnviadas = n + 1;
    leadData.conversationHistory.push({ role: 'assistant', content: msg });
    // A retomada conta como interacao: o lead que responde no dia seguinte
    // segue de onde parou, em vez de cair no reset por inatividade.
    leadData.ultimaInteracao = Date.now();
    if (retomadas.ehUltimaRetomada(n)) {
        leadData.encerrado = true;
        leadData.fechoEnviado = true;
        leadData.motivoEncerramento = 'sem-resposta';
    } else {
        agendarFollowUpReativacao(leadData);
    }
    try { await store.saveLead(chave, leadData); } catch (_) {}
    await enviarMensagem(chatId, msg);
    console.log(`📩 Retomada ${n + 1}/${retomadas.MAX_RETOMADAS} enviada para ${chatId}`);
}

async function varrerFollowUps() {
    try {
        const agora = Date.now();
        await paraCadaLead(async ({ chave, chatId, leadData }) => {
            if (leadData.finalizado || leadData.encerrado) return;
            if (!leadData.followUpDueAt || leadData.followUpDueAt > agora) return;
            // Spec 0008: no horario do Comercial o lead da LP e dos vendedores.
            if (PLANTAO_LP && plantaoDaLP.ehLeadDeFormulario(leadData) && relogioPara(chatId).comercialAtende(agora)) {
                leadData.followUpDueAt = null;
                try { await store.saveLead(chave, leadData); } catch (_) {}
                return;
            }
            try { await dispararFollowUpReativacao(chave, chatId, leadData); }
            catch (e) { console.error(`Erro na retomada de ${chatId}:`, e.message); }
        });
    } catch (e) {
        console.error('Erro no varredor de follow-up:', e.message);
    }
}
setInterval(varrerFollowUps, FOLLOWUP_SWEEP).unref?.();

// =============================================================
//  PLANTAO DA LP (spec 0008): repasse na abertura e janela de 24h
// =============================================================
const PLANTAO_SWEEP = 60 * 1000; // a cada minuto: o repasse sai as 8h46, nao as 8h48
const MAX_TENTATIVAS_REPASSE = 5;
const PRAZO_RESUMO_MS = 20000;
const RESERVA_RESUMO_MS = 6000;

// Depois de cada turno do plantao: quando lembrar o lead para a janela de 24h
// nao fechar antes da abertura (null quando nao precisa).
function agendarLembreteDaJanela(leadData, chatId) {
    if (!plantaoDaLP.plantaoAberto(leadData)) return;
    const p = leadData.plantao;
    const pode = (p.lembretes || 0) < plantaoDaLP.MAX_LEMBRETES
        && !leadData.reuniaoAgendada && !leadData.encerrado && !leadData.roboDetectado;
    p.manterJanelaEm = pode
        ? relogioPara(chatId).lembreteDaJanelaEm({ ultimaFalaDoLeadEm: leadData.ultimaFalaDoLeadEm, agora: Date.now() })
        : null;
}

// Resumo da conversa do plantao para a nota do vendedor. Falha cai nas ultimas
// falas do lead, como ele disse.
async function resumirPlantao(leadData) {
    const reserva = plantaoDaLP.ultimasFalasDoLead(leadData.conversationHistory).join('\n') || null;
    try {
        const completion = await completarNoPrazo({
            model: MODELO_EXTRACAO,
            messages: [{ role: 'user', content: promptResumoDoPlantao({ historico: leadData.conversationHistory }) }],
            temperature: 0.2,
            reasoning_effort: MODELO_ESFORCO_APOIO
        }, { ate: Date.now() + PRAZO_RESUMO_MS, reservaMs: RESERVA_RESUMO_MS, esforcoDeReserva: 'none' });
        const texto = removerEmojis(String(completion.choices[0].message.content || '')).trim().slice(0, 1200);
        return texto || reserva;
    } catch (e) {
        console.warn(`Plantao LP: resumo da conversa falhou (${e.message}); vao as ultimas falas do lead.`);
        return reserva;
    }
}

function marcaDoRepasse(leadData) {
    const base = 'ATENDIDO PELA IA FORA DO HORÁRIO';
    if (leadData.reuniaoAgendada) return base + ' — REUNIÃO AGENDADA';
    if (!leadData.qualificacaoCompleta) return base + ' — QUALIFICAÇÃO INCOMPLETA';
    return base;
}

// Abertura do Comercial: nota com resumo e o ticket vai para o vendedor. O
// vendedor do rodizio que o ClickMetrics ja tinha posto fica com o lead.
async function repassarNaAbertura(chave, chatId) {
    if (!(await store.acquireLock(chave, 60000))) return;
    processandoMensagem.set(chave, true); // no horario o lead da LP fica calado de todo jeito
    try {
        const leadData = await store.getLead(chave);
        if (!plantaoDaLP.plantaoAberto(leadData)) return;
        await repassarLead(chatId, leadData);
        await store.saveLead(chave, leadData);
    } catch (e) {
        console.error(`Plantao LP: erro ao repassar ${chatId}:`, e.message);
    } finally {
        processandoMensagem.delete(chave);
        await store.releaseLock(chave);
    }
}

// Nucleo do repasse: muda o leadData; quem chama segura o lock e salva.
// Devolve true quando a nota saiu.
async function repassarLead(chatId, leadData) {
    const p = leadData.plantao;
    if (leadData.roboDetectado) {
        p.encerradoEm = Date.now();
        p.manterJanelaEm = null;
        return false;
    }
    const doClickMetrics = p.dono ? VENDEDORES_DO_RODIZIO.find((x) => String(x.id) === String(p.dono)) : null;
    if (doClickMetrics) leadData.vendedorAtribuido = { id: doClickMetrics.id, nome: doClickMetrics.nome };
    const resumoDaConversa = await resumirPlantao(leadData);
    const ok = await notificarEquipe(leadData, chatId, {
        departamento: DEPARTAMENTOS.comercial,
        tagExtra: marcaDoRepasse(leadData),
        resumoDaConversa,
        naAbertura: true
    });
    if (ok) {
        p.repassadoEm = Date.now();
        p.manterJanelaEm = null;
        leadData.finalizado = true;
        leadData.followUpDueAt = null;
        console.log(`Plantao LP: ${chatId} repassado ao Comercial na abertura.`);
        return true;
    }
    p.tentativasRepasse = (p.tentativasRepasse || 0) + 1;
    console.warn(`Plantao LP: repasse de ${chatId} falhou (tentativa ${p.tentativasRepasse}/${MAX_TENTATIVAS_REPASSE}).`);
    if (p.tentativasRepasse >= MAX_TENTATIVAS_REPASSE) {
        p.repassadoEm = Date.now();
        p.repasseFalhou = true;
        p.manterJanelaEm = null;
        await avisarEquipe(chatId, `Plantao da LP: nao consegui repassar o lead ${chatId} ao Comercial. Conferir o atendimento no CRM.`);
    }
    return false;
}

// Lembrete para a janela de 24h nao fechar antes da abertura. Termina em
// pergunta: so a resposta do lead estica a janela.
async function lembrarDaJanela(chave, chatId, leadData) {
    const p = leadData.plantao;
    p.manterJanelaEm = null;
    if ((p.lembretes || 0) >= plantaoDaLP.MAX_LEMBRETES || leadData.reuniaoAgendada || leadData.encerrado || leadData.roboDetectado || !(await podePuxarConversa())) {
        try { await store.saveLead(chave, leadData); } catch (_) {}
        return;
    }
    const msg = plantaoDaLP.textoDoLembrete(leadData, expedientePara(chatId).proximoExpediente || 'no próximo dia útil');
    p.lembretes = (p.lembretes || 0) + 1;
    leadData.conversationHistory.push({ role: 'assistant', content: msg });
    leadData.ultimaInteracao = Date.now(); // nao cai no reset por inatividade
    try { await store.saveLead(chave, leadData); } catch (_) {}
    await enviarMensagem(chatId, msg);
    console.log(`Plantao LP: lembrete ${p.lembretes}/${plantaoDaLP.MAX_LEMBRETES} da janela de 24h enviado para ${chatId}.`);
}

async function varrerPlantao() {
    if (!PLANTAO_LP) return;
    try {
        const agora = Date.now();
        await paraCadaLead(async ({ chave, chatId, leadData }) => {
            if (!plantaoDaLP.plantaoAberto(leadData)) return;
            // Numero de teste: o Comercial nunca abre sozinho; repasse pelo /repassar.
            if (relogioPara(chatId).comercialAtende(agora)) return repassarNaAbertura(chave, chatId);
            if (!leadData.plantao.manterJanelaEm || leadData.plantao.manterJanelaEm > agora) return;
            try { await lembrarDaJanela(chave, chatId, leadData); }
            catch (e) { console.error(`Plantao LP: erro no lembrete de ${chatId}:`, e.message); }
        });
    } catch (e) {
        console.error('Plantao LP: erro no varredor:', e.message);
    }
}
setInterval(varrerPlantao, PLANTAO_SWEEP).unref?.();

// =============================================================
//  IA — EXTRAÇÃO DE INFORMAÇÕES (gpt-4o-mini, temperatura 0)
// =============================================================
async function extrairInformacoesComIA(mensagem, campoAtual, historicoRecente = []) {
    try {
        const mensagemSanitizada = mensagem.replace(/[<>]/g, '').substring(0, 1000);
        const prompt = promptExtracao({ mensagemSanitizada, campoAtual });
        const completion = await completarNoPrazo({
            model: MODELO_EXTRACAO,
            messages: [...historicoRecente, { role: 'user', content: prompt }],
            temperature: 0,
            reasoning_effort: MODELO_ESFORCO_APOIO,
            response_format: { type: 'json_object' } // garante JSON válido (o prompt já pede JSON)
        }, { ate: Date.now() + PRAZO_EXTRACAO_MS, reservaMs: RESERVA_EXTRACAO_MS, esforcoDeReserva: 'none' });
        let res = completion.choices[0].message.content.trim();
        if (res.includes('```')) res = res.replace(/```json?/g, '').replace(/```/g, '').trim();
        return JSON.parse(res);
    } catch (e) {
        console.error('Erro ao extrair informações:', e.message);
        return null;
    }
}

// =============================================================
//  IA — GERAÇÃO DE RESPOSTA (gpt-4o-mini, temperatura 0.7)
// =============================================================
// Contexto que os analisadores precisam para as regras que dependem do
// historico (nome repetido, pergunta repetida) e do expediente.
function contextoDeQualidade(leadData, exp = null) {
    const primeiroNome = (leadData.nome || '').split(' ')[0];
    const respostasAnteriores = (leadData.conversationHistory || []).filter((h) => h.role === 'assistant');
    const ultima = respostasAnteriores[respostasAnteriores.length - 1];
    return {
        primeiroNome,
        // Spec 0003: o nome do perfil do WhatsApp nunca vai para a conversa.
        nomeContato: leadData.nomeContato || '',
        empresa: leadData.empresa || '',
        // Citar hora so e legitimo depois de o SISTEMA oferecer os horarios.
        sistemaOfereceuHorarios: Boolean(
            leadData.aguardandoEscolhaSlot && (leadData.slotsOferecidos || []).length
        ),
        usouNomeNaAnterior: Boolean(
            ultima && primeiroNome.length > 1 && String(ultima.content).toLowerCase().includes(primeiroNome.toLowerCase())
        ),
        perguntasAnteriores: respostasAnteriores
            .map((h) => extrairPergunta(h.content))
            .filter(Boolean),
        // Fora do horario, prometer atendente a caminho e promessa falsa.
        expedienteAberto: exp ? exp.aberto : true,
        proximoExpediente: exp ? exp.proximoExpediente : null
    };
}

async function gerarRespostaIA(leadData, mensagemCliente, proximoCampo, historicoRecente = [], expediente = null) {
    const mensagemSanitizada = mensagemCliente.replace(/[<>]/g, '').substring(0, 1000);
    // Spec 0009: mensagem automatica no historico nao conta como fala da IA.
    const isInicioConversa = !conversaJaAberta.iaJaFalou(leadData.conversationHistory);
    const exp = expediente || estaEmExpediente();
    const prompt = promptResposta({ isInicioConversa, mensagemSanitizada, proximoCampo, leadData, expediente: exp });
    leadData.clicouContinuar = false; // vale so para a resposta deste turno
    const mensagens = [
        { role: 'system', content: SYSTEM_SDR },
        ...historicoRecente,
        { role: 'user', content: prompt }
    ];

    // Um prazo so para a fase inteira: a segunda tentativa da guarda usa o que
    // sobrou dele, em vez de ganhar outro prazo cheio.
    const ate = Date.now() + PRAZO_RESPOSTA_IA_MS;
    const pedir = async (extra) => {
        const completion = await completarNoPrazo({
            model: MODELO_RESPOSTA,
            messages: extra ? [...mensagens, { role: 'user', content: extra }] : mensagens,
            temperature: 0.7,
            reasoning_effort: MODELO_ESFORCO_RESPOSTA
        }, { ate, reservaMs: RESERVA_RESPOSTA_MS });
        return completion.choices[0].message.content.trim();
    };

    let resposta = await pedir(null);

    // GUARDA: instrucao em linguagem natural e probabilistica; invariante de
    // negocio nao pode ser. Medido pelo eval, o modelo inventou faixa de preco
    // em 2 de 6 turnos do roteiro de pressao de preco, apesar de o prompt
    // proibir. Aqui a violacao critica vira uma segunda tentativa dirigida e,
    // se ela tambem falhar, uma resposta enlatada que nunca quebra a regra.
    const ctx = contextoDeQualidade(leadData, exp);
    const veredito = guarda.avaliar(resposta, ctx);
    if (!veredito.ok) {
        const ids = veredito.corrigiveis.map((v) => v.id).join(', ');
        console.warn(`🛡️ Resposta violou [${ids}] — regerando.`);
        try {
            const segunda = await pedir(veredito.instrucaoDeCorrecao);
            const vereditoSegunda = guarda.avaliar(segunda, ctx);
            if (vereditoSegunda.ok) {
                resposta = segunda;
            } else if (vereditoSegunda.respostaSegura) {
                console.warn('🛡️ Segunda tentativa também violou — usando resposta segura.');
                resposta = vereditoSegunda.respostaSegura;
            } else {
                resposta = segunda; // violação alta remanescente: melhor que a primeira
            }
        } catch (e) {
            console.error('🛡️ Falha ao regerar:', e.message);
            if (veredito.respostaSegura) resposta = veredito.respostaSegura;
        }
    }

    return resposta;
}

// A IA "enxerga" a imagem enviada pelo cliente (gpt-4o com visão) e descreve
// o conteúdo para usar no atendimento. Retorna null se falhar.
async function analisarImagem(mediaUrl) {
    if (!mediaUrl) return null;
    try {
        const instrucao = `Você é atendente SDR da ChatClean (plataforma de CRM e atendimento digital). O cliente enviou esta imagem no WhatsApp durante o atendimento. Descreva de forma curta e útil (1 a 3 frases, tom natural, SEM markdown) o que é e o que há de relevante para entender a necessidade dele:
- Se for um PRINT de conversa/atendimento, resuma o que dá pra entender (do que se trata: reclamação, dúvida, volume de mensagens, atendimento demorado etc.).
- Se for uma tela de sistema/site, diga o que aparenta ser.
- Se for logo, foto da empresa, produto ou documento, diga o que é.
Não invente o que não dá pra ver.`;
        const completion = await completar({
            model: MODELO_VISAO,
            messages: [{
                role: 'user',
                content: [
                    { type: 'text', text: instrucao },
                    { type: 'image_url', image_url: { url: mediaUrl } }
                ]
            }],
            // Em modelo de raciocinio o teto inclui os tokens de raciocinio; 300
            // deixaria a descricao vazia.
            max_completion_tokens: 1000,
            temperature: 0.3,
            reasoning_effort: MODELO_ESFORCO_APOIO
        });
        return completion.choices[0].message.content.trim();
    } catch (e) {
        console.error('❌ Erro ao analisar imagem (visão):', e.message);
        return null;
    }
}

// Resposta quando o lead JÁ foi encaminhado ao especialista: tira dúvidas
// pontuais de forma natural, sem refazer a qualificação nem repetir o resumo.
// O expediente vale AGORA, nao o da hora do encaminhamento: o lead encaminhado
// as 17h que escreve as 19h ja nao tem ninguem do time por perto.
async function gerarRespostaPosEncaminhamento(leadData, mensagemCliente, historicoRecente = [], expediente = null) {
    const exp = expediente || estaEmExpediente();
    const fallback = respostaPadraoPosEncaminhamento(exp);
    try {
        const prompt = promptPosEncaminhamento({ mensagemCliente, expediente: exp });
        const completion = await completarNoPrazo({
            model: MODELO_RESPOSTA,
            messages: [
                { role: 'system', content: 'Você é o SDR virtual da ChatClean. Escrita natural, curta, registro de WhatsApp.' },
                ...historicoRecente,
                { role: 'user', content: prompt }
            ],
            temperature: 0.6,
            reasoning_effort: MODELO_ESFORCO_RESPOSTA
        }, { ate: Date.now() + PRAZO_RESPOSTA_IA_MS, reservaMs: RESERVA_RESPOSTA_MS });
        const resposta = completion.choices[0].message.content.trim();
        if (!resposta) return fallback;
        // Mesmo instruido, o modelo copia "ja vai falar com voce" do historico.
        // Fora do horario isso e promessa falsa: cai na resposta padrao.
        if (!naoPrometeAtendenteForaDoExpediente(resposta, contextoDeQualidade(leadData, exp)).ok) {
            console.warn('Guarda: resposta pos-encaminhamento prometia atendente fora do expediente; usando a padrao.');
            return fallback;
        }
        return resposta;
    } catch (e) {
        console.error('❌ Erro na resposta pós-encaminhamento:', e.message);
        return fallback;
    }
}

// =============================================================
//  ENCAMINHAMENTO PARA HUMANO
// =============================================================
async function encaminhar(chatId, leadData, departamento, mensagemCliente, historico, expediente = null) {
    const exp = expediente || expedientePara(chatId);
    // Deixa a IA escrever o handoff de forma calorosa (usa o branch de qualificação completa)
    leadData.qualificacaoCompleta = true;
    let msg;
    try {
        msg = await gerarRespostaIA(leadData, mensagemCliente, null, historico, exp);
    } catch (_) {
        msg = exp.aberto
            ? 'Perfeito! Já estou repassando tudo para um especialista da ChatClean. Ele entra aqui rapidinho pra te atender melhor 😊'
            : `Perfeito, deixei tudo registrado! Nosso especialista te retorna ${exp.proximoExpediente}, combinado? 😊`;
    }
    await enviarMensagem(chatId, msg);
    leadData.conversationHistory.push({ role: 'assistant', content: msg });
    await notificarEquipe(leadData, chatId, { departamento, tagExtra: exp.aberto ? undefined : 'FORA DE EXPEDIENTE', proximoExpediente: exp.aberto ? null : exp.proximoExpediente });
    leadData.finalizado = true;
    leadData.followUpDueAt = null;
}

// =============================================================
//  AGENDAMENTO (Google Calendar) — inerte se não configurado.
//  Retorna true se já tratou o turno (o chamador deve dar return).
// =============================================================
// A falha do Google Calendar era SILENCIOSA: o bot caía no fluxo normal, parava
// de agendar e ninguém ficava sabendo até alguém notar que não havia reunião
// nova. O caso mais comum é `invalid_grant` — refresh token expirado, o que
// acontece a cada 7 dias enquanto a tela de consentimento estiver em "Teste"
// (ver GOOGLE_CALENDAR_SETUP.md). Aqui a equipe é avisada, no máximo uma vez a
// cada AVISO_AGENDA_INTERVALO_MS, para não virar spam.
const AVISO_AGENDA_INTERVALO_MS = 6 * 60 * 60 * 1000; // 6h
let ultimoAvisoAgenda = 0;

async function avisarFalhaDeAgenda(erro, chatId) {
    const msg = erro && erro.message ? erro.message : String(erro);
    console.error('❌ Erro ao consultar horários livres:', msg);

    const ehAuth = /invalid_grant|invalid_client|unauthorized|401|403/i.test(msg);
    const agora = Date.now();
    if ((!destinoV2() && !EQUIPE_NUMERO) || agora - ultimoAvisoAgenda < AVISO_AGENDA_INTERVALO_MS) return;
    ultimoAvisoAgenda = agora;

    const detalhe = ehAuth
        ? 'A autorização do Google expirou (invalid_grant). Rode "npm run gauth", atualize GOOGLE_REFRESH_TOKEN no EasyPanel e faça redeploy. Para não repetir, mude a tela de consentimento OAuth para "Em produção".'
        : `Erro: ${msg}`;
    try {
        await avisarEquipe(chatId, `⚠️ A IA parou de agendar reuniões — o Google Calendar não respondeu.\n${detalhe}\nEnquanto isso os leads seguem sendo atendidos, mas NENHUMA reunião está sendo marcada.`);
    } catch (_) {}
}

async function tratarAgendamento(chatId, leadData, texto, extraido, exp) {
    if (!cal.configurado()) return false;

    // 1) Cliente respondendo a uma oferta de horarios. Spec 0003: aceita "1",
    //    "10h", "as 10", "de manha", "pode ser"; resposta ambigua fica com o
    //    horario mais proximo; hora fora da oferta e procurada na grade livre.
    if (leadData.aguardandoEscolhaSlot) {
        const slots = leadData.slotsOferecidos || [];
        const escolha = ofertaDeHorarios.interpretarEscolha(texto, slots, extraido || {});
        // Spec 0014: dia ou hora fora da oferta vai para a agenda daquele dia.
        if (escolha && escolha.pedido) return atenderPedido(chatId, leadData, texto, escolha.pedido, exp);
        const slot = escolha && escolha.indice !== undefined ? slots[escolha.indice] : null;
        if (slot && ofertaDeHorarios.slotVencido(slot)) {
            // Oferta antiga (o lead respondeu horas depois): nunca agenda horario
            // que ja passou. Oferece de novo.
            leadData.aguardandoEscolhaSlot = false;
            return oferecerHorarios(chatId, leadData, exp, texto, 'Esse horário já passou.');
        }
        if (slot) return agendarHorario(chatId, leadData, texto, slot);

        // Não escolheu um horário. Se RECUSOU a reunião, encerra a espera para o
        // fluxo normal seguir. Se só trouxe uma dúvida, segue aguardando (o fluxo
        // responde a dúvida e repete os dois horários).
        if (extraido?.recusouReuniao) {
            leadData.recusouReuniao = true; // interesse sozinho nao reoferece
            leadData.aguardandoEscolhaSlot = false;
            leadData.slotsOferecidos = null;
            leadData.ofertaTexto = null;
        }
        return false;
    }

    // 2) Deve oferecer horários? Após a qualificação (dentro OU fora do
    //    expediente), quando o cliente pede para agendar, demonstra interesse ou
    //    pergunta algo que só o especialista responde. Regras em flow.js. Com
    //    pergunta junto, quem oferece é o fluxo normal, depois de responder.
    if (deveOferecerReuniao(leadData, extraido) && !ofertaDepoisDaResposta(leadData, extraido)) {
        // Spec 0014: o lead ja disse o dia ou a hora ("pode ser segunda as 10h?").
        const pedido = extraido && extraido.horarioPreferido ? ofertaDeHorarios.pedidoDoTexto(texto) : null;
        if (pedido) return atenderPedido(chatId, leadData, texto, pedido, exp);
        return oferecerHorarios(chatId, leadData, exp, texto);
    }

    return false;
}

// Spec 0014: o lead pediu dia e/ou hora fora da oferta ("segunda as 10h").
// Fim de semana, feriado e hora fora da janela de reunioes recebem o motivo;
// dia pedido com a hora livre agenda; senao oferece os horarios livres daquele
// dia. So hora ou periodo, sem dia: o primeiro compativel nos proximos dias.
async function atenderPedido(chatId, leadData, texto, pedido, exp) {
    const agora = new Date();
    const ymd = pedidoDeHorario.dataDoPedido(pedido.dia, agora);
    const minutosDoDia = cal.minutosDoDia();
    const motivo = pedidoDeHorario.motivoSemHorario({ ymd, hora: pedido.hora }, { nomeDoFeriado, minutosDoDia });
    const explicacao = motivo ? pedidoDeHorario.textoDoMotivo(motivo, { ymd, hora: pedido.hora }, minutosDoDia, agora) : '';
    leadData.aguardandoEscolhaSlot = false;

    // Dia sem reunioes (fim de semana, feriado) ou hora fora da janela sem dia:
    // o motivo e a oferta normal.
    if (motivo && (motivo.tipo !== 'fora-da-janela' || !ymd)) {
        return oferecerHorarios(chatId, leadData, exp, texto, explicacao);
    }

    let livres;
    try {
        livres = ymd
            ? await cal.horariosLivresDoDia(ymd, inicioDaAgenda(exp))
            : await cal.horariosLivres({ dias: 5, max: 60, aPartirDe: inicioDaAgenda(exp) });
    } catch (e) {
        await avisarFalhaDeAgenda(e, chatId);
        return false;
    }
    livres = livres.filter((s) => !ofertaDeHorarios.slotVencido(s));

    if (!ymd) {
        const compativeis = ofertaDeHorarios.filtrarPorPedido(livres, pedido);
        if (compativeis.length) return agendarHorario(chatId, leadData, texto, livres[compativeis[0]]);
        const semHorario = pedido.hora
            ? `Às ${ofertaDeHorarios.rotuloHora(pedido.hora)} não tenho livre nos próximos dias.`
            : `Não tenho horário livre ${pedido.periodo === 'manha' ? 'de manhã' : 'à tarde'} nos próximos dias.`;
        return oferecerHorarios(chatId, leadData, exp, texto, semHorario);
    }

    if (pedido.hora && !motivo) {
        const naHora = ofertaDeHorarios.filtrarPorPedido(livres, { hora: pedido.hora });
        if (naHora.length) return agendarHorario(chatId, leadData, texto, livres[naHora[0]]);
    }
    let doDia = livres;
    if (pedido.periodo) {
        const noPeriodo = ofertaDeHorarios.filtrarPorPedido(livres, { periodo: pedido.periodo });
        if (noPeriodo.length) doDia = noPeriodo.map((i) => livres[i]);
    }
    if (!doDia.length) {
        return oferecerHorarios(chatId, leadData, exp, texto, pedidoDeHorario.textoDiaCheio(ymd, agora));
    }
    const prefixo = explicacao || (pedido.hora ? pedidoDeHorario.textoOcupado({ ymd, hora: pedido.hora }, agora) : '');
    const slots = pedidoDeHorario.escolherDoDia(doDia);
    leadData.slotsOferecidos = slots.map(s => ({ start: s.start, end: s.end, calendarId: s.calendarId, label: s.label }));
    leadData.aguardandoEscolhaSlot = true;
    leadData.ofertaTexto = pedidoDeHorario.textoOpcoesDoDia(ymd, slots, agora, { diaJaCitado: Boolean(prefixo) });
    const msg = [prefixo, leadData.ofertaTexto].filter(Boolean).join(' ');
    await enviarMensagem(chatId, msg);
    leadData.conversationHistory.push({ role: 'user', content: texto });
    leadData.conversationHistory.push({ role: 'assistant', content: msg });
    return true;
}

// Spec 0007: o lead mandou o e-mail depois da confirmacao sem link. Poe o
// e-mail no evento (o Google manda o convite com o link do Meet). Texto sem
// e-mail: so insiste se parece uma tentativa (tem "@"); senao segue o fluxo.
async function tratarEmailDoConvite(chatId, leadData, texto) {
    const email = convite.extrairEmail(texto);
    if (!email) {
        if (!String(texto || '').includes('@')) return false;
        await enviarMensagem(chatId, convite.EMAIL_NAO_ENTENDIDO);
        leadData.conversationHistory.push({ role: 'user', content: texto });
        leadData.conversationHistory.push({ role: 'assistant', content: convite.EMAIL_NAO_ENTENDIDO });
        return true;
    }
    const r = leadData.reuniaoAgendada;
    let msg;
    try {
        await cal.convidarParaReuniao({ eventId: r.id, calendarId: r.calendarId, email });
        leadData.emailDoConvite = email;
        msg = convite.conviteEnviado(email);
        console.log(`📹 ${chatId}: convite da reunião enviado por e-mail.`);
    } catch (e) {
        console.error('❌ Erro ao enviar o convite da reunião:', e.message);
        msg = 'Anotei seu e-mail. O especialista te manda o convite por lá antes da reunião.';
        await ccPush(chatId, { body: `Lead pediu o convite da reunião no e-mail ${email}, mas o envio automático falhou. Enviar manualmente.`, onlyNote: true, note: { body: `Lead pediu o convite da reunião no e-mail ${email}, mas o envio automático falhou. Enviar manualmente.` } });
    }
    leadData.aguardandoEmailConvite = false;
    leadData.fechoEnviado = true;
    await enviarMensagem(chatId, msg);
    leadData.conversationHistory.push({ role: 'user', content: texto });
    leadData.conversationHistory.push({ role: 'assistant', content: msg });
    return true;
}

// Reunião marcada pelo V2: negócio na etapa REUNIÃO MARCADA, já com o vendedor
// que vai receber a conversa. Falha não atrapalha o agendamento.
async function criarOportunidadeV2(chatId, leadData, inicio) {
    if (!leadData.contactId || !V2_ETAPA_REUNIAO) return;
    try {
        const vendedor = await equipeV2.vendedorDoLead(leadData, chatId);
        const base = leadData.nome || leadData.nomeContato || 'REUNIÃO MARCADA';
        const opp = await clienteV2.criarOportunidade(destinoV2(), {
            etapa: V2_ETAPA_REUNIAO,
            contato: leadData.contactId,
            titulo: `${base}${leadData.empresa ? ' — ' + leadData.empresa : ''}`,
            valor: Number(String(process.env.PIPELINE_VALOR || '1').replace(',', '.')) || 1,
            // Dia da reunião em Natal (UTC-3).
            data: new Date(new Date(inicio).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10),
            responsavel: vendedor?.id
        });
        leadData.oportunidadeId = opp?.id || null;
        console.log(`💼 V2: oportunidade ${opp?.id} criada para a conversa ${destinoV2().conversationId}.`);
    } catch (e) {
        console.error('❌ V2: oportunidade não criada:', e.response?.status || e.message);
    }
}

async function agendarHorario(chatId, leadData, texto, s) {
    try {
        const nomeLead = leadData.nome || leadData.nomeContato || 'Lead';
        const ev = await cal.agendarReuniao({
            start: s.start, end: s.end, calendarId: s.calendarId,
            titulo: `Reunião ChatClean — ${nomeLead}${leadData.empresa ? ' (' + leadData.empresa + ')' : ''}`,
            descricao: montarResumo(leadData, chatId, { departamento: DEPARTAMENTOS.comercial })
        });
        leadData.reuniaoAgendada = { label: ev.label, id: ev.id, calendarId: ev.calendarId, meetLink: ev.meetLink || null };
        leadData.aguardandoEscolhaSlot = false;
        leadData.slotsOferecidos = null;
        leadData.ofertaTexto = null;
        // Spec 0003: dia da semana, data e hora. Spec 0007: com o link do Meet a
        // confirmacao leva o link e conta como fecho (agradecimento depois dela
        // fica sem resposta). Sem link, pede o e-mail para mandar o convite.
        const msg = convite.confirmacaoComConvite(ofertaDeHorarios.textoDoSlot(s), { link: ev.meetLink, quem: NOME_ESPECIALISTA });
        if (ev.meetLink) {
            leadData.fechoEnviado = true;
            console.log(`📹 ${chatId}: reunião com link do Meet enviado ao lead.`);
        } else {
            leadData.aguardandoEmailConvite = true;
            console.log(`📹 ${chatId}: reunião sem link do Meet — pedindo o e-mail para o convite.`);
        }
        await enviarMensagem(chatId, msg);
        leadData.conversationHistory.push({ role: 'user', content: texto });
        leadData.conversationHistory.push({ role: 'assistant', content: msg });
        // Cria a oportunidade no funil comercial (etapa "REUNIÃO MARCADA").
        // Best-effort: falha aqui NÃO impacta o agendamento nem o atendimento.
        if (destinoV2()) {
            await criarOportunidadeV2(chatId, leadData, s.start);
        } else if (pipeline.configurado()) {
            if (leadData.contactId) {
                // Nome do card = nome do lead (+ empresa) para bater o olho no
                // Kanban. Sem nome dito, o do perfil do WhatsApp: o card é
                // interno, nunca vai para o lead.
                const base = leadData.nome || leadData.nomeContato;
                const nomeCard = base ? `${base}${leadData.empresa ? ' — ' + leadData.empresa : ''}` : undefined;
                const opp = await pipeline.criarOportunidade({
                    contactId: leadData.contactId,
                    nome: nomeCard,
                    descricao: `Reunião marcada para ${ev.label}`
                });
                if (opp) leadData.oportunidadeId = opp.id;
            } else {
                console.warn(`⚠️ ${chatId}: reunião agendada sem contactId — oportunidade não criada no CRM.`);
            }
        }
        await notificarEquipe(leadData, chatId, { departamento: DEPARTAMENTOS.comercial, tagExtra: 'REUNIÃO AGENDADA' });
        leadData.finalizado = true;
        return true;
    } catch (e) {
        console.error('❌ Erro ao agendar reunião:', e.message);
        leadData.aguardandoEscolhaSlot = false; // deixa o fluxo normal seguir
        return false;
    }
}

// Oferece DOIS horarios do Google Calendar em texto corrido (spec 0003):
// "Amanha as 10h ou as 14h?". `texto` é a fala do cliente, que entra no
// histórico junto; null quando ela já entrou (oferta depois da resposta).
// Retorna false sem enviar nada se a agenda falhar ou não tiver horário.
async function oferecerHorarios(chatId, leadData, exp, texto, prefixo = '') {
    let livres = [];
    try { livres = await cal.horariosLivres({ dias: 5, max: 20, aPartirDe: inicioDaAgenda(exp) }); }
    catch (e) { await avisarFalhaDeAgenda(e, chatId); return false; }
    const slots = ofertaDeHorarios.escolherDoisHorarios(livres.filter(s => !ofertaDeHorarios.slotVencido(s)));
    if (!slots.length) return false; // sem horários → fluxo normal (coleta preferência)

    leadData.slotsOferecidos = slots.map(s => ({ start: s.start, end: s.end, calendarId: s.calendarId, label: s.label }));
    leadData.aguardandoEscolhaSlot = true;
    leadData.ofertaTexto = ofertaDeHorarios.textoDaOferta(slots);
    const intro = exp.aberto
        ? 'Consigo uma conversa rápida com um especialista.'
        : `Nosso time retorna ${exp.proximoExpediente}, e já consigo deixar uma conversa marcada com um especialista.`;
    const msg = [prefixo, intro, leadData.ofertaTexto].filter(Boolean).join(' ');
    await enviarMensagem(chatId, msg);
    if (texto !== null) leadData.conversationHistory.push({ role: 'user', content: texto });
    leadData.conversationHistory.push({ role: 'assistant', content: msg });
    return true;
}

// =============================================================
//  PROCESSAMENTO DE MENSAGEM
// =============================================================
// Sinais da mensagem para as regras de parada (spec 0003, secao 07). Depois do
// encaminhamento nada mais esta pendente, entao agradecimento vale despedida.
function sinaisDeParada(extraido, instantanea, posEncaminhamento) {
    const e = extraido || {};
    return {
        despedida: Boolean(e.despedida || (posEncaminhamento && e.soAgradecimento)),
        soAgradecimento: Boolean(e.soAgradecimento),
        semInteresse: Boolean(e.semInteresse),
        foraDoPerfil: Boolean(e.foraDoPerfil),
        pareceRobo: Boolean(e.pareceRobo),
        respostaInstantanea: instantanea
    };
}

// Executa a decisao das regras de parada. Retorna true se o turno acabou.
async function aplicarParada(chatId, leadData, texto, parada, usuarioNoHistorico = false) {
    if (parada.acao === 'perguntarMotivo') { leadData.perguntarMotivoAgora = true; return false; }
    if (parada.acao !== 'silencio' && parada.acao !== 'fecho') return false;
    if (!usuarioNoHistorico) leadData.conversationHistory.push({ role: 'user', content: texto });
    leadData.followUpDueAt = null;
    if (parada.acao === 'silencio') {
        console.log(`🤫 ${chatId}: conversa encerrada — mensagem sem resposta.`);
        return true;
    }
    await enviarMensagem(chatId, parada.texto);
    leadData.conversationHistory.push({ role: 'assistant', content: parada.texto });
    console.log(`🔚 ${chatId}: conversa encerrada (${parada.motivo}).`);
    if (parada.motivo === 'robo') {
        try { await avisarEquipe(chatId, `⚠️ O contato ${chatId} parece ser outro robô (resposta automática). A IA respondeu uma vez e parou. Verificar manualmente.`); } catch (_) {}
    }
    return true;
}

// Ultimas mensagens que a automacao ou a equipe mandou antes da IA (template do formulario).
async function enviadasAntesDaIA(destino) {
    try { return (await clienteV2.mensagensEnviadas(destino)).slice(-2); }
    catch (e) {
        console.warn('V2: histórico da conversa indisponível', e.response?.status || e.code);
        return [];
    }
}

async function processarMensagem({ chatId, destino, contactId, texto, tipo, mediaBase64, mediaUrl, mediaMimetype, quotedText, nomeContato, anuncio, recebidaEm, ticketUserId = null }) {
    const chave = chaveConversa({ chatId, destino });
    const usarPlantao = PLANTAO_LP;
    if (processandoMensagem.get(chave)) {
        console.log(`⚠️ Já processando mensagem de ${chatId}. Ignorando.`);
        return;
    }
    processandoMensagem.set(chave, true);
    const timeoutId = setTimeout(() => {
        if (processandoMensagem.get(chave)) {
            console.log(`⏱️ Timeout: liberando processamento para ${chatId}`);
            processandoMensagem.delete(chave);
        }
    }, 60000);

    // Lock cross-instância (Redis): impede que outro container processe o mesmo
    // lead ao mesmo tempo. Sem Redis, é no-op (o lock em memória acima já basta).
    const lockRedis = await store.acquireLock(chave, 60000);
    if (!lockRedis) {
        console.log(`🔒 ${chatId} já está sendo processado por outra instância — pulando.`);
        clearTimeout(timeoutId);
        processandoMensagem.delete(chave);
        return;
    }

    let leadData = null;
    try {
        leadData = await store.getLead(chave);
        // Reset automático por inatividade: se passou do limite (padrão 24h) sem
        // interação, descarta o atendimento antigo e começa um novo do zero.
        if (leadData && leadData.ultimaInteracao && (Date.now() - leadData.ultimaInteracao) > RESET_INATIVIDADE) {
            console.log(`🕛 ${chatId}: inativo há mais de ${(RESET_INATIVIDADE / 3600000).toFixed(0)}h — reiniciando atendimento.`);
            await store.deleteLead(chave);
            leadData = null;
        }
        if (!leadData) leadData = { conversationHistory: [] };
        if (destino) leadData.canalV2 = { chatId, destino }; // os varredores acham a conversa por aqui
        // Spec 0010: comandos do numero de teste, antes da regra de quem fala
        // (um plantao encerrado calaria o /reset).
        if (usarPlantao && ehContatoDeTeste(chatId)) {
            const comando = String(texto || '').trim().toLowerCase();
            if (comando === '/reset') {
                await store.deleteLead(chave);
                leadData = null;
                await enviarMensagem(chatId, 'Conversa resetada! Vamos começar de novo.');
                return;
            }
            if (comando === '/repassar') {
                if (plantaoDaLP.plantaoAberto(leadData)) {
                    const ok = await repassarLead(chatId, leadData);
                    console.log(`Plantao LP (teste): /repassar de ${chatId} — ${ok ? 'repassado' : 'repasse falhou'}.`);
                } else {
                    await ccPush(chatId, { body: 'Teste do plantão: nenhum plantão aberto para repassar.', onlyNote: true, note: { body: 'Teste do plantão: nenhum plantão aberto para repassar.' } });
                    console.log(`Plantao LP (teste): /repassar de ${chatId} sem plantao aberto.`);
                }
                return;
            }
        }
        // Spec 0003: o nome do perfil do WhatsApp ("chacara", "Deus") nao e o
        // nome do lead. Fica em nomeContato, so para o CRM e a nota da equipe.
        if (nomeContato) leadData.nomeContato = nomeContato;
        if (leadData.nome && leadData.nome === leadData.nomeContato && !leadData.nomeDito) leadData.nome = null; // lead salvo antes da spec 0003
        if (contactId && !leadData.contactId) leadData.contactId = contactId; // p/ criar oportunidade no CRM ao agendar
        // Primeiro toque vindo de anúncio: a mensagem pré-pronta identifica a campanha.
        if (anuncio && !leadData.origemAnuncio) leadData.origemAnuncio = { ...anuncio, em: new Date().toISOString() };
        // Spec 0004: antes da primeira mensagem, le o formulario do lead e escolhe
        // o caminho (completo, parcial, sem informacao). Falha vira sem informacao.
        let buscouAgora = false;
        if (leadData.conversationHistory.length === 0 && !leadData.formulario) {
            aplicarFormulario(leadData, lerFormulario(await buscaFormulario.buscar(chatId)));
            buscouAgora = true;
            if (leadData.formulario.caminho !== 'sem_info') console.log(`📋 ${chatId}: formulario ${leadData.formulario.caminho} (${leadData.formulario.origem}).`);
        }
        // Botao "Continuar" do template de formulario incompleto: rele o
        // formulario (o lead pode ter avancado) e retoma o que falta.
        leadData.clicouContinuar = tipo === 'button' && /continuar/i.test(String(texto || ''));
        if (leadData.clicouContinuar) {
            if (!buscouAgora) aplicarFormulario(leadData, lerFormulario(await buscaFormulario.buscar(chatId)));
            console.log(`▶️ ${chatId} clicou em Continuar — formulario ${leadData.formulario ? leadData.formulario.caminho : 'sem_info'}: retomando o que falta.`);
        }
        // Spec 0008: quem fala com o lead agora. Lead da LP no horario do
        // Comercial fica com os vendedores; fora dele a IA atende (plantao).
        // Organico segue como sempre: atende sem dono, calado com dono.
        if (usarPlantao) {
            const agoraMs = Date.now();
            const decisao = relogioPara(chatId).decidir({ lead: leadData, ticketUserId, agora: agoraMs });
            // V2: ninguem mais poe dono no lead. A conversa ainda esta com a IA,
            // entao calar deixaria o lead sozinho: entrega ao vendedor da vez.
            if (destino && decisao.acao === 'silencio') {
                leadData.conversationHistory.push({ role: 'user', content: texto });
                leadData.ultimaInteracao = agoraMs;
                leadData.followUpDueAt = null;
                if (plantaoDaLP.plantaoAberto(leadData)) await repassarLead(chatId, leadData);
                else await equipeV2.entregar({ destino, lead: leadData, chatId });
                leadData.finalizado = true;
                console.log(`V2: conversa ${destino.conversationId} entregue a ${leadData.vendedorAtribuido?.nome || 'equipe'} (${decisao.motivo}).`);
                return;
            }
            if (decisao.acao === 'silencio') {
                if (decisao.encerrar && leadData.plantao) {
                    leadData.plantao.encerradoEm = agoraMs;
                    leadData.plantao.manterJanelaEm = null;
                    leadData.followUpDueAt = null;
                    console.log(`Plantao LP: ${chatId} assumido por outro atendente (${ticketUserId}); a IA para e nao repassa.`);
                } else {
                    console.log(`Plantao LP: ${chatId} sem resposta da IA (${decisao.motivo}).`);
                    leadData = null; // nada muda no estado salvo
                }
                return;
            }
            if (decisao.novo) {
                leadData.plantao = { ...decisao.novo, lembretes: 0 };
                console.log(`Plantao LP: ${chatId} atendido pela IA ate a abertura do Comercial${decisao.novo.dono ? ' (ticket com ' + decisao.novo.dono + ')' : ''}.`);
            } else if (decisao.viuSemDono && leadData.plantao) {
                leadData.plantao.viuSemDono = true;
            }
        }
        // Spec 0009: o que a automacao ja mandou entra no historico antes da
        // fala do lead, para a IA continuar a conversa em vez de abrir outra.
        if (CONVERSA_JA_ABERTA && leadData.conversationHistory.length === 0) {
            // No V2 a conversa diz o que ja saiu; na beta e deduzido.
            const jaEnviadas = destino
                ? await enviadasAntesDaIA(destino)
                : conversaJaAberta.mensagensJaEnviadas({ formulario: leadData.formulario, veioDeAnuncio: Boolean(anuncio), agora: Date.now() });
            if (conversaJaAberta.abrirConversa(leadData, jaEnviadas)) {
                console.log(`${chatId}: conversa ja aberta pela automacao (${jaEnviadas.length} mensagem(ns)); a IA continua dela.`);
            }
        }
        leadData.ultimaInteracao = Date.now(); // marca esta interação
        leadData.followUpDueAt = null; // nova mensagem cancela reativação pendente
        // Resposta em segundos depois da nossa: sinal de robo do outro lado.
        const instantanea = respostaInstantanea(leadData, recebidaEm);
        leadData.ultimaFalaDoLeadEm = Date.now();
        leadData.retomadasEnviadas = 0; // o lead voltou: a cadencia recomeca

        // Mídia (imagem/vídeo/documento) já registra o turno do cliente no
        // histórico com uma descrição rica; quando isso acontece, marcamos aqui
        // para NÃO empurrar de novo o texto-placeholder no fim (evita duplicar).
        let usuarioNoHistorico = false;

        // Reset
        if (String(texto).toLowerCase() === '/reset') {
            await store.deleteLead(chave);
            leadData = null;
            await enviarMensagem(chatId, 'Conversa resetada! Vamos começar de novo.');
            return;
        }

        // --- Blindagem anti-loop (contra outras IAs / auto-respondedores) ---
        // Se o contato dispara muitas mensagens numa janela curta, ou repete a
        // mesma mensagem, PAUSA as respostas — evita ping-pong infinito com outro
        // bot (ex.: IA da operadora). Cobre também o caminho pós-encaminhamento.
        {
            const agoraMs = Date.now();
            leadData.turnosTs = (leadData.turnosTs || []).filter(t => agoraMs - t < LOOP_JANELA_MS);
            leadData.turnosTs.push(agoraMs);
            if (leadData.turnosTs.length <= 2) leadData.loopAvisado = false; // conversa normalizou
            const textoNorm = String(texto || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 200);
            leadData.ultimasMsgs = leadData.ultimasMsgs || [];
            const repetida = textoNorm.length > 1 && leadData.ultimasMsgs.filter(t => t === textoNorm).length >= 2;
            leadData.ultimasMsgs.push(textoNorm);
            if (leadData.ultimasMsgs.length > 6) leadData.ultimasMsgs.shift();

            if (leadData.turnosTs.length > LOOP_MAX_TURNOS || repetida) {
                if (!leadData.loopAvisado) {
                    leadData.loopAvisado = true;
                    console.warn(`🔁 Possível loop em ${chatId} (${leadData.turnosTs.length} msgs/${LOOP_JANELA_MS / 60000}min${repetida ? ', msg repetida' : ''}).`);

                    // Repetir a MESMA mensagem quase sempre é gente, não bot: o
                    // cliente não está sendo entendido e insiste. Emudecer aqui é
                    // o pior desfecho possível — o ciclo vira "bot confunde ->
                    // humano repete -> bot cala". Então transferimos para uma
                    // pessoa em vez de sumir.
                    if (repetida && !leadData.finalizado) {
                        console.warn(`🙋 ${chatId} repetiu a mesma mensagem — transferindo para humano em vez de silenciar.`);
                        try {
                            const histLoop = leadData.conversationHistory.slice(-8).map(h => ({ role: h.role === 'user' ? 'user' : 'assistant', content: h.content }));
                            if (!usuarioNoHistorico) leadData.conversationHistory.push({ role: 'user', content: texto });
                            await encaminhar(chatId, leadData, DEPARTAMENTOS.comercial, texto, histLoop);
                            return;
                        } catch (e) {
                            console.error('❌ Falha ao transferir por loop:', e.message);
                        }
                    }

                    // Volume alto sem repetição: mais provável ping-pong com outro
                    // bot. Aqui pausar É o certo — mas a equipe precisa saber.
                    try { await avisarEquipe(chatId, `⚠️ Possível loop com outro bot/IA no contato ${chatId}. A IA pausou as respostas para não entrar em ping-pong. Verificar manualmente.`); } catch (_) {}
                }
                return; // não responde — corta o loop
            }
        }

        // Robo do outro lado ja identificado: silencio, sem gastar extracao.
        if (leadData.roboDetectado) return;

        // Spec 0007: reuniao marcada sem link do Meet; a IA pediu o e-mail.
        if (leadData.finalizado && leadData.aguardandoEmailConvite && leadData.reuniaoAgendada) {
            if (await tratarEmailDoConvite(chatId, leadData, texto)) return;
        }

        // Lead já encaminhado → só tira dúvidas pontuais, sem refazer o funil
        if (leadData.finalizado) {
            const histExt = leadData.conversationHistory.slice(-4).map(h => ({
                role: h.role === 'user' ? 'user' : 'assistant', content: h.content
            }));
            const extraidoPos = await extrairInformacoesComIA(texto, null, histExt);
            if (extraidoPos && extraidoPos.horarioPreferido && !leadData.horarioPreferido) leadData.horarioPreferido = extraidoPos.horarioPreferido;
            // Spec 0003: despedida depois da confirmacao ou do encaminhamento nao
            // vira outra despedida; robo para em no maximo 3 trocas.
            const paradaPos = decidirParada(leadData, sinaisDeParada(extraidoPos, instantanea, true));
            leadData.perguntarMotivoAgora = null; // encaminhado: a resposta pos-encaminhamento cuida
            if (await aplicarParada(chatId, leadData, texto, paradaPos)) return;
            // Encaminhado mas ainda sem reunião: ele pode pedir a reunião agora ou
            // estar escolhendo um horário já oferecido. Antes disto a agenda nunca
            // era consultada aqui e o lead ouvia "o especialista já vai falar com
            // você e combinar o horário".
            if (cal.configurado() && !leadData.reuniaoAgendada) {
                if (extraidoPos?.demonstrouInteresse) leadData.demonstrouInteresse = true;
                if (extraidoPos && (leadData.aguardandoEscolhaSlot || pediuReuniaoAgora(extraidoPos)) &&
                    await tratarAgendamento(chatId, leadData, texto, extraidoPos, expedientePara(chatId))) return;
            }
            const histPos = leadData.conversationHistory.slice(-30).map(h => ({
                role: h.role === 'user' ? 'user' : 'assistant', content: h.content
            }));
            const respPos = await gerarRespostaPosEncaminhamento(leadData, texto, histPos, expedientePara(chatId));
            await enviarMensagensQuebradas(chatId, respPos);
            leadData.conversationHistory.push({ role: 'user', content: texto });
            leadData.conversationHistory.push({ role: 'assistant', content: respPos });
            return;
        }

        // Imagem → a IA ENXERGA (visão gpt-4o) e usa o conteúdo na resposta.
        if (tipo === 'image') {
            const desc = await analisarImagem(mediaUrl);
            if (desc) {
                leadData.analiseImagem = desc; // consumido na geração da resposta
                console.log(`🖼️ Visão: ${desc}`);
                leadData.conversationHistory.push({ role: 'user', content: `[O cliente enviou uma imagem] — ${desc}` });
            } else {
                leadData.conversationHistory.push({ role: 'user', content: '[O cliente enviou uma imagem]' });
            }
            texto = 'Enviei uma imagem.';
            usuarioNoHistorico = true;
        }

        // Documento (PDF/planilha/arquivo) → registra p/ o especialista (não é imagem).
        // Acusa o recebimento e ENCERRA o turno (sem gerar outra mensagem em seguida);
        // a próxima mensagem do cliente retoma a qualificação normalmente.
        if (tipo === 'document') {
            const ack = 'Recebi o arquivo! Vou deixar registrado pro nosso especialista analisar junto com você 😊';
            await enviarMensagem(chatId, ack);
            leadData.conversationHistory.push({ role: 'user', content: '[O cliente enviou um documento]' });
            leadData.conversationHistory.push({ role: 'assistant', content: ack });
            return;
        }

        // Vídeo → transcreve o áudio do vídeo (Whisper aceita mp4) p/ entender o que é falado.
        if (tipo === 'video') {
            let videoBuffer = null;
            try {
                if (mediaBase64) videoBuffer = Buffer.from(mediaBase64, 'base64');
                else if (mediaUrl) {
                    const resp = await axios.get(mediaUrl, { responseType: 'arraybuffer', timeout: 60000 });
                    videoBuffer = Buffer.from(resp.data);
                }
            } catch (e) { console.error('❌ Erro ao baixar vídeo:', e.message); }

            let fala = '';
            if (videoBuffer) {
                try {
                    const formData = new FormData();
                    formData.append('file', videoBuffer, { filename: 'video.mp4', contentType: mediaMimetype || 'video/mp4' });
                    formData.append('model', 'whisper-1');
                    const tr = await axios.post('https://api.openai.com/v1/audio/transcriptions', formData, {
                        headers: { ...formData.getHeaders(), Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }
                    });
                    fala = (tr.data.text || '').trim();
                } catch (e) { console.error('❌ Erro ao transcrever vídeo:', e.message); }
            }
            if (fala) {
                console.log(`🎬 Vídeo transcrito: "${fala}"`);
                leadData.conversationHistory.push({ role: 'user', content: `[O cliente enviou um vídeo] Fala no vídeo: ${fala}` });
                texto = fala;
            } else {
                leadData.conversationHistory.push({ role: 'user', content: '[O cliente enviou um vídeo]' });
                texto = 'Enviei um vídeo.';
            }
            usuarioNoHistorico = true;
        }

        // Áudio → transcrição (Whisper). Se falhar, pede texto.
        if (tipo === 'audio' || tipo === 'ptt') {
            let audioBuffer = null;
            try {
                if (mediaBase64) {
                    audioBuffer = Buffer.from(mediaBase64, 'base64');
                } else if (mediaUrl) {
                    const resp = await axios.get(mediaUrl, { responseType: 'arraybuffer', timeout: 30000 });
                    audioBuffer = Buffer.from(resp.data);
                }
            } catch (e) { console.error('❌ Erro ao baixar áudio:', e.message); }

            if (audioBuffer) {
                try {
                    const formData = new FormData();
                    formData.append('file', audioBuffer, { filename: 'audio.ogg', contentType: mediaMimetype || 'audio/ogg' });
                    formData.append('model', 'whisper-1');
                    const transcription = await axios.post('https://api.openai.com/v1/audio/transcriptions', formData, {
                        headers: { ...formData.getHeaders(), Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }
                    });
                    texto = transcription.data.text;
                    console.log(`📝 Transcrição: "${texto}"`);
                } catch (e) {
                    console.error('❌ Erro ao transcrever áudio:', e.message);
                    await enviarMensagem(chatId, 'Recebi seu áudio! Por aqui prefiro que a gente converse por texto pra eu anotar tudo certinho. Pode me escrever?');
                    return;
                }
            } else {
                await enviarMensagem(chatId, 'Recebi seu áudio, mas não consegui abrir por aqui. Pode me escrever, por favor?');
                return;
            }
        }

        if (quotedText) {
            texto = `[RESPOSTA À MENSAGEM: "${quotedText}"]\n${texto}`;
        }

        // Expediente do time: define modo normal (transfere ao vivo) x plantão (agenda retorno)
        const exp = expedientePara(chatId);

        // --- Extração ---
        const proximoCampoAntes = determinarProximoCampo(leadData);
        const historicoRecente = leadData.conversationHistory.slice(-6).map(h => ({
            role: h.role === 'user' ? 'user' : 'assistant', content: h.content
        }));
        const extraido = await extrairInformacoesComIA(texto, proximoCampoAntes?.campo, historicoRecente.slice(-4));

        // Regras de parada (spec 0003): despedida, sem interesse, fora do perfil
        // e robo do outro lado. Vem antes de tudo: nada disso recebe reuniao.
        leadData.perguntarMotivoAgora = null;
        const parada = decidirParada(leadData, sinaisDeParada(extraido, instantanea, false));
        if (await aplicarParada(chatId, leadData, texto, parada, usuarioNoHistorico)) return;

        // Sinais transitórios (valem só para esta resposta)
        leadData.objecaoAtiva = null;
        leadData.perguntouAgora = null;
        leadData.naoEntendeuAgora = null;
        leadData.duvidaParaEspecialistaAgora = null;

        if (extraido) {
            aplicarCampos(leadData, extraido);
            if (extraido.nome) leadData.nomeDito = true;
            leadData.duvidaParaEspecialistaAgora = pedeEspecialista(extraido) || null;
            if (extraido.demonstrouInteresse) leadData.demonstrouInteresse = true;
            if (extraido.objecao) leadData.objecaoAtiva = extraido.objecao;
            if (extraido.perguntou) leadData.perguntouAgora = true;
            // Ruido na comunicacao: o cliente disse que nao entendeu, que foi mal
            // interpretado ou que a pergunta ja tinha sido feita. Um sinal manda
            // reformular; dois seguidos significam que a IA nao vai desatar o no
            // sozinha, e insistir so queima o lead.
            if (extraido.naoEntendeu) {
                leadData.naoEntendeuAgora = true;
                leadData.naoEntendeuSeguidos = (leadData.naoEntendeuSeguidos || 0) + 1;
            } else {
                leadData.naoEntendeuSeguidos = 0;
            }
            if (extraido.horarioPreferido && !leadData.horarioPreferido) leadData.horarioPreferido = extraido.horarioPreferido;
            if (extraido.tipoContato) leadData.tipoContato = extraido.tipoContato;

            // Se o cliente corrigiu o segmento, re-detecta o gancho de case.
            if (Array.isArray(extraido.correcao) && extraido.correcao.includes('segmento')) {
                leadData.segmentoKey = null;
            }

            // Detecta o segmento (para o gancho de case) a partir do que foi dito
            if (!leadData.segmentoKey) {
                leadData.segmentoKey = detectarSegmento((extraido.segmento || '') + ' ' + texto);
            }

            // Cliente ATUAL pedindo suporte → encaminha para Suporte/CS (não é lead novo)
            if (extraido.tipoContato === 'cliente' && !leadData.finalizado) {
                if (!usuarioNoHistorico) leadData.conversationHistory.push({ role: 'user', content: texto });
                await enviarMensagem(chatId, mensagemEncaminhamentoSuporte(exp));
                await notificarEquipe(leadData, chatId, { departamento: DEPARTAMENTOS.suporte, tagExtra: 'CLIENTE ATUAL' });
                leadData.finalizado = true;
                return;
            }

            // Dois sinais seguidos de incompreensão → passa para uma pessoa.
            if (leadData.naoEntendeuSeguidos >= 2 && !leadData.finalizado) {
                console.warn(`🤝 ${chatId} sinalizou incompreensão 2x seguidas — transferindo para humano.`);
                const histRuido = leadData.conversationHistory.slice(-8).map(h => ({ role: h.role === 'user' ? 'user' : 'assistant', content: h.content }));
                if (!usuarioNoHistorico) leadData.conversationHistory.push({ role: 'user', content: texto });
                await encaminhar(chatId, leadData, DEPARTAMENTOS.comercial, texto, histRuido, exp);
                return;
            }

            // Pediu explicitamente falar com humano → encaminha ao Comercial.
            // "Quero marcar uma reunião com um especialista" também chega aqui (a
            // extração marca humano E agendar). Com intenção de reunião, oferece a
            // agenda; só encaminha direto se a agenda não estiver disponível.
            if (extraido.querFalarComHumano && !leadData.finalizado) {
                if (pediuReuniaoAgora(extraido) && await tratarAgendamento(chatId, leadData, texto, extraido, exp)) return;
                const hist = leadData.conversationHistory.slice(-8).map(h => ({ role: h.role === 'user' ? 'user' : 'assistant', content: h.content }));
                if (!usuarioNoHistorico) leadData.conversationHistory.push({ role: 'user', content: texto });
                await encaminhar(chatId, leadData, DEPARTAMENTOS.comercial, texto, hist, exp);
                return;
            }
        }

        // --- Próximo passo + resposta ---
        const proximoCampoDepois = determinarProximoCampo(leadData);

        // Sub-fluxo de agendamento (Google Calendar). Inerte se não configurado;
        // se tratou o turno (ofereceu horários ou agendou), encerra aqui.
        // Lead que acabou de dizer "nao": primeiro entender o motivo, sem reuniao.
        if (!leadData.perguntarMotivoAgora && await tratarAgendamento(chatId, leadData, texto, extraido, exp)) return;

        const respHist = leadData.conversationHistory.slice(-10).map(h => ({
            role: h.role === 'user' ? 'user' : 'assistant', content: h.content
        }));
        // Duvida ou atalho com pergunta junto: a resposta tira a dúvida sem puxar
        // outra pergunta, e a agenda vai logo depois, no mesmo turno.
        const ofertaDepois = cal.configurado() && !leadData.perguntarMotivoAgora && ofertaDepoisDaResposta(leadData, extraido);
        leadData.ofertaDeReuniaoEmSeguida = ofertaDepois;
        // "Vou pensar": uma tentativa so (playbook secao 04). A segunda vez nao insiste.
        leadData.pensarDeNovo = extraido?.objecao === 'preciso_pensar' && Boolean(leadData.pensarTentado);
        if (extraido?.objecao === 'preciso_pensar') leadData.pensarTentado = true;
        // Conta a pergunta do funil UMA vez por turno, e so quando a resposta vai
        // de fato perguntar: nao conta com a oferta de horarios aberta ou vindo em
        // seguida, nem quando a vez e de entender o "nao". Depois de
        // MAX_TENTATIVAS o campo e dado por recusado; depois de MAX_PERGUNTAS no
        // total, o convite (spec 0005).
        if (!ofertaDepois && !leadData.aguardandoEscolhaSlot && !leadData.perguntarMotivoAgora && !leadData.pensarDeNovo) {
            registrarTentativa(leadData, proximoCampoDepois && proximoCampoDepois.campo);
        }
        let resposta;
        try {
            resposta = await gerarRespostaIA(leadData, texto, proximoCampoDepois, respHist, exp);
        } catch (e) {
            // Instabilidade na OpenAI: NÃO deixar o cliente sem resposta. Manda um
            // fallback caloroso e encerra o turno (o que já foi extraído fica salvo;
            // a próxima mensagem retoma a qualificação de onde parou).
            console.error(`❌ Erro ao gerar resposta IA para ${chatId}:`, e.message);
            await enviarMensagem(chatId, 'Opa, tive uma instabilidade rapidinha por aqui. Pode me mandar de novo o que você disse?');
            if (!usuarioNoHistorico) leadData.conversationHistory.push({ role: 'user', content: texto });
            leadData.ofertaDeReuniaoEmSeguida = null;
            leadData.perguntarMotivoAgora = null;
            leadData.duvidaParaEspecialistaAgora = null;
            return;
        }

        leadData.objecaoAtiva = null;    // consumidos
        leadData.perguntouAgora = null;
        leadData.naoEntendeuAgora = null;
        leadData.analiseImagem = null;
        leadData.ofertaDeReuniaoEmSeguida = null;
        leadData.perguntarMotivoAgora = null;
        leadData.duvidaParaEspecialistaAgora = null;
        leadData.pensarDeNovo = null;

        await enviarMensagensQuebradas(chatId, resposta);
        if (!usuarioNoHistorico) leadData.conversationHistory.push({ role: 'user', content: texto });
        leadData.conversationHistory.push({ role: 'assistant', content: resposta });
        if (ofertaDepois) await oferecerHorarios(chatId, leadData, exp, null);
        if (leadData.conversationHistory.length > 100) {
            leadData.conversationHistory = leadData.conversationHistory.slice(-100);
        }

        // Qualificação completa → notifica a equipe e encerra (triagem). NÃO
        // finaliza enquanto o cliente ainda está escolhendo um horário de reunião
        // (aguardandoEscolhaSlot) — nesse caso a IA segue conversando/tirando
        // dúvidas até ele escolher, recusar, ou o agendamento concluir.
        if (leadData.qualificacaoCompleta && !leadData.finalizado && !leadData.aguardandoEscolhaSlot) {
            await notificarEquipe(leadData, chatId, {
                departamento: DEPARTAMENTOS.comercial,
                tagExtra: exp.aberto ? undefined : 'FORA DE EXPEDIENTE — AGENDAR RETORNO',
                proximoExpediente: exp.aberto ? null : exp.proximoExpediente
            });
            leadData.finalizado = true;
        } else if (!leadData.finalizado) {
            agendarFollowUpReativacao(leadData);
        }

    } catch (e) {
        console.error(`❌ Erro ao processar mensagem de ${chatId}:`, e);
    } finally {
        clearTimeout(timeoutId);
        processandoMensagem.delete(chave);
        if (leadData) {
            // Quando a IA respondeu: base do sinal de resposta instantanea (robo).
            const cap = capturaCtx.getStore();
            if (cap && (cap.mensagens.length || cap.enviadasPorPush)) leadData.ultimaRespostaEm = Date.now();
            if (usarPlantao) agendarLembreteDaJanela(leadData, chatId);
            try { await store.saveLead(chave, leadData); }
            catch (e) { console.error('❌ Erro ao salvar estado da conversa:', e.message); }
        }
        await store.releaseLock(chave);
    }
}

// =============================================================
//  AGRUPAMENTO DE MENSAGENS PICOTADAS + SERIALIZAÇÃO POR CLIENTE
//  No WhatsApp o cliente manda várias mensagens seguidas ("oi", "tudo bem?",
//  "queria saber do preço"). Como cada uma vira uma requisição do fluxo, elas
//  chegam aqui separadas. Em vez de responder três vezes, seguramos a rajada
//  por AGRUPAR_MS: as requisições anteriores respondem status "agrupado" com
//  respostas vazias (o fluxo não envia nada) e a ÚLTIMA da sequência recebe a
//  resposta do turno inteiro, com todos os textos já concatenados.
//
//  Turnos do mesmo cliente também rodam em série: se a IA ainda está pensando
//  numa mensagem, a próxima espera a vez em vez de esbarrar no lock e voltar vazia.
// =============================================================
const buffersSync   = new Map(); // chatId -> rajada em montagem
const cadeiaPorChat = new Map(); // chatId -> promessa do último turno (serialização)

// Encadeia fn depois do turno anterior do mesmo chatId (tendo ele falhado ou não).
function emSerie(chatId, fn) {
    const anterior = cadeiaPorChat.get(chatId) || Promise.resolve();
    const atual = anterior.then(fn, fn);
    const marcado = atual.then(() => {}, () => {});
    cadeiaPorChat.set(chatId, marcado);
    marcado.then(() => { if (cadeiaPorChat.get(chatId) === marcado) cadeiaPorChat.delete(chatId); });
    return atual;
}

// Junta a rajada acumulada num único turno para o processarMensagem.
function montarUnidade(chatId, b) {
    return {
        chatId,
        destino:       b.destino,
        contactId:     b.contactId,
        msgId:         b.ids.join(',') || null,
        texto:         b.partes.join('\n'),
        tipo:          b.midia ? b.midia.tipo : (b.botao ? 'button' : 'text'),
        mediaBase64:   b.midia ? b.midia.mediaBase64   : null,
        mediaUrl:      b.midia ? b.midia.mediaUrl      : null,
        mediaMimetype: b.midia ? b.midia.mediaMimetype : null,
        quotedText:    b.quoted,
        anuncio:       b.anuncio,
        nomeContato:   b.nome,
        recebidaEm:    b.chegouEm,
        ticketUserId:  b.ticketUserId || null,
    };
}

// Roda um turno com a captura ativa e devolve o corpo da resposta HTTP.
async function executarTurno(unidade) {
    const captura = { destino: unidade.destino, chatId: unidade.chatId, mensagens: [], expirado: false, enviadasPorPush: 0 };
    let estourou = false;
    let timer = null;
    const guarda = new Promise(resolve => {
        timer = setTimeout(() => { estourou = true; captura.expirado = true; resolve(); }, SYNC_TIMEOUT_MS);
    });
    await capturaCtx.run(captura, () => Promise.race([
        emSerie(chaveConversa(unidade), () => processarMensagem(unidade)),
        guarda,
    ]));
    clearTimeout(timer);

    if (estourou) {
        console.warn('⏱️ Turno de ' + unidade.chatId + ' passou de ' + SYNC_TIMEOUT_MS + 'ms — respondendo com o que já há.');
    }
    if (!captura.mensagens.length && captura.enviadasPorPush) {
        console.log('✅ Turno de ' + unidade.chatId + ' respondeu ' + captura.enviadasPorPush +
                    ' mensagem(ns) pela Push API ou pelo ChatClean V2.');
    } else if (!captura.mensagens.length) {
        console.log('ℹ️ Turno de ' + unidade.chatId + ' não gerou resposta ao lead (encaminhamento, loop detectado ou turno silencioso).');
    } else {
        // Turno bem-sucedido nao logava NADA, entao "a IA nao responde" era
        // indistinguivel de "a resposta nao chegou ao lead". Conta e tamanho
        // bastam para separar os dois casos; o texto fica fora do log.
        const chars = captura.mensagens.join('').length;
        console.log('✅ Turno de ' + unidade.chatId + ' respondeu ' + captura.mensagens.length +
                    ' mensagem(ns), ' + chars + ' chars.');
    }
    return {
        status: 'ok',
        chatId: unidade.chatId,
        timeout: estourou,
        respostas: captura.mensagens,
        resposta: captura.mensagens.join('\n'),
    };
}

// Acumula a mensagem na rajada do cliente e devolve a promessa da resposta HTTP.
function agruparEProcessar(parsed) {
    return new Promise(resolve => {
        const { chatId } = parsed;
        const chave = chaveConversa(parsed);
        let b = buffersSync.get(chave);
        if (!b) {
            b = { partes: [], ids: [], nome: '', quoted: null, contactId: null, anuncio: null, midia: null, ticketUserId: null, timer: null, responder: null, chegouEm: Date.now() };
            b.destino = parsed.destino;
            buffersSync.set(chave, b);
        }

        // Chegou mensagem nova antes de a rajada fechar: a requisição que estava
        // esperando responde vazia agora (o fluxo não envia nada) e quem responde
        // pelo turno passa a ser esta.
        if (b.responder) {
            b.responder({ status: 'agrupado', motivo: 'mensagem agrupada — a resposta sai na última requisição da sequência', chatId, respostas: [], resposta: '' });
            b.responder = null;
        }
        if (b.timer) { clearTimeout(b.timer); b.timer = null; }

        if (parsed.texto)                     b.partes.push(parsed.texto);
        if (parsed.msgId)                     b.ids.push(parsed.msgId);
        if (!b.nome && parsed.nomeContato)    b.nome = parsed.nomeContato;
        if (!b.quoted && parsed.quotedText)   b.quoted = parsed.quotedText;
        if (!b.anuncio && parsed.anuncio)     b.anuncio = parsed.anuncio;
        if (!b.contactId && parsed.contactId) b.contactId = parsed.contactId;
        b.ticketUserId = parsed.ticketUserId || null; // vale o dono da mensagem mais recente
        if (parsed.tipo === 'button') b.botao = true; // clique em botao: texto, mas o turno precisa saber
        if (parsed.tipo !== 'text' && parsed.tipo !== 'button') {
            if (b.midia) console.warn('⚠️ Duas mídias na mesma rajada de ' + chatId + ' — processando só a última.');
            b.midia = parsed;
        }
        b.responder = resolve;

        // Mídia não espera agrupamento (não dá pra concatenar imagem com imagem).
        const espera = b.midia ? 0 : AGRUPAR_MS;
        b.timer = setTimeout(() => {
            buffersSync.delete(chave);
            const responder = b.responder;
            b.responder = null;
            if (b.partes.length > 1) console.log('🧩 ' + b.partes.length + ' mensagens de ' + chatId + ' agrupadas num turno só.');
            executarTurno(montarUnidade(chatId, b)).then(responder, e => {
                console.error('❌ Erro no turno de ' + chatId + ':', e);
                responder({ status: 'erro', motivo: e.message, chatId, respostas: [], resposta: '' });
            });
        }, espera);
    });
}

// =============================================================
//  WEBHOOK — PARSE DO PAYLOAD (delegado ao ACL)
//
//  O reconhecimento de formato saiu daqui: vive em
//  src/infrastructure/chatclean/acl/tradutor.js, coberto por
//  test/caracterizacao/tradutor-payload.test.js (28 casos).
//
//  O que sobra neste arquivo e o efeito colateral que nao pertence a camada
//  pura: transformar o motivo do descarte em log. O tradutor devolve POR QUE
//  descartou, entao o log agora diz o motivo em vez de um "nao reconhecido"
//  generico para qualquer causa.
// =============================================================
const acl = require('./src/infrastructure/chatclean/acl/tradutor');
const guarda = require('./src/domain/qualidade/guarda');
const { extrairPergunta, naoPrometeAtendenteForaDoExpediente } = require('./src/domain/qualidade/analisadores');
const { MOTIVOS } = require('./src/domain/mensageria/MotivoDeDescarte');
const { resumoSeguro } = require('./src/shared/resumoDePayload');
const { criarRegistroDeTurnos } = require('./src/shared/registroDeTurnos');
const { removerEmojis } = require('./src/shared/semEmoji');

const normalizarCorpo = acl.normalizarCorpo;

function parsePayload(body) {
    try {
        // Spec 0008: fora do horario do Comercial o ticket com dono passa, com o
        // dono junto; quem decide e o atendimento, que sabe se o lead veio da LP.
        // Numero de teste (spec 0010): passa a qualquer hora; os outros voltam a
        // ser descartados aqui no horario do Comercial, como antes.
        const foraDoHorario = !relogioDoPlantao.comercialAtende(Date.now());
        const manterComDono = PLANTAO_LP && (foraDoHorario || PLANTAO_TESTE_CONTATOS.length > 0);
        const r = acl.traduzir(body, { ignorarGrupos: IGNORAR_GRUPOS, soPendentes: IA_SO_PENDENTES, manterComDono });
        if (r.aceita && r.ticketUserId && !foraDoHorario && !ehContatoDeTeste(r.chatId)) {
            console.log(`Descartado [${MOTIVOS.TICKET_ASSUMIDO}]: ticket com atendente no horario do Comercial`);
            return null;
        }
        if (r.aceita) {
            const { aceita: _aceita, ...mensagem } = r;
            return mensagem;
        }
        if (r.motivo === MOTIVOS.FORMATO_DESCONHECIDO) {
            console.log('⚠️ Payload não reconhecido:', JSON.stringify(acl.normalizarCorpo(body), null, 2).slice(0, 800));
        } else {
            console.log(`⏭️ Descartado [${r.motivo}]: ${r.descricao}${r.detalhe ? ' — ' + r.detalhe : ''}`);
        }
        return null;
    } catch (e) {
        console.error('❌ Erro ao fazer parse do payload:', e.message);
        return null;
    }
}

const registroDeTurnos = criarRegistroDeTurnos(); // reenvio devolve a MESMA resposta
const AVISO_MIDIA = 'Pode me mandar por texto o que você precisa? Assim consigo te ajudar melhor.';
const TIPOS_SUPORTADOS = ['text', 'button', 'image', 'document', 'audio', 'ptt', 'video'];

// Valida o token do webhook contra WEBHOOK_SECRET. Aceita no header
// (x-webhook-token / Authorization: Bearer), na query (?token=) ou no path
// (/webhook/<token>). Se WEBHOOK_SECRET estiver vazio, o webhook fica aberto
// (compat) — CONFIGURE-O antes do go-live e aponte a URL do ChatClean para
// https://.../webhook/<secret> (ou .../webhook?token=<secret>).
function tokensRecebidos(req) {
    return {
        'header x-webhook-token': req.headers['x-webhook-token'],
        'header authorization':   req.headers['authorization'],
        'query ?token=':          req.query && req.query.token,
        'path /webhook/<token>':  req.params && req.params.token,
    };
}

function webhookAutorizado(req) {
    if (!WEBHOOK_SECRET) return true;
    // Testa TODAS as origens. O || encadeado da versão anterior fazia o header
    // Authorization do provedor mascarar o token que vinha no path/query.
    return Object.values(tokensRecebidos(req)).some(raw => {
        const token = String(raw || '').replace(/^Bearer\s+/i, '').trim();
        if (!token || token.length !== WEBHOOK_SECRET.length) return false;
        const a = Buffer.from(token.padEnd(128).slice(0, 128));
        const b = Buffer.from(WEBHOOK_SECRET.padEnd(128).slice(0, 128));
        return crypto.timingSafeEqual(a, b);
    });
}

// Diagnóstico: mostra ONDE o token chegou e com que tamanho, sem vazar o valor.
// É isso que diz se o provedor manda token e em qual campo.
function logTokenInvalido(req) {
    const vistos = Object.entries(tokensRecebidos(req))
        .map(([onde, v]) => {
            const t = String(v || '').replace(/^Bearer\s+/i, '').trim();
            return t ? onde + '=' + t.length + 'ch' : null;
        })
        .filter(Boolean);
    console.warn(
        '⚠️ Token inválido ou ausente — requisição ignorada. Esperado: ' +
        WEBHOOK_SECRET.length + 'ch. Recebido: ' +
        (vistos.length ? vistos.join(' | ') : 'NENHUM token em nenhum campo') + '.'
    );
}

// Rate-limit por número (janela deslizante em memória, por instância).
const rateHits = new Map(); // chatId -> [timestamps]
function dentroDoLimite(chatId) {
    if (!RATE_LIMIT_MSGS) return true; // desativado
    const agora = Date.now();
    const hits = (rateHits.get(chatId) || []).filter(t => agora - t < RATE_LIMIT_JANELA);
    hits.push(agora);
    rateHits.set(chatId, hits);
    if (rateHits.size > 5000) { // poda defensiva
        for (const [k, v] of rateHits) {
            if (!v.length || agora - v[v.length - 1] > RATE_LIMIT_JANELA) rateHits.delete(k);
        }
    }
    return hits.length <= RATE_LIMIT_MSGS;
}

// =============================================================
//  ENDPOINT DA BETA — POST /api/mensagem  (alias: POST /webhook)
//  Modelo request/response: o fluxo manda a mensagem do cliente e recebe a
//  resposta da IA no corpo da PRÓPRIA requisição. Não há push de volta.
//
//  Corpo da resposta:
//    { status, chatId, timeout, respostas: [...], resposta: "..." }
//
//  Como o fluxo deve reagir a cada status:
//    "ok"       → envie o conteúdo de respostas (uma mensagem por item).
//    "agrupado" → NÃO envie nada. Esta mensagem entrou numa rajada e a resposta
//                 do turno inteiro sai na última requisição da sequência.
//    "ignorado" → NÃO envie nada (payload não reconhecido, contato fora da
//                 allow-list, mensagem duplicada ou rate-limit). Veja "motivo".
//    "erro"     → falha do servidor; o motivo vem em "motivo".
//
//  O que NÃO é resposta ao lead não aparece aqui e não é responsabilidade do
//  fluxo: nota interna no ticket, resumo do lead qualificado para a equipe e
//  follow-up de reativação continuam saindo pela Push API (CC_PUSH_URL).
// =============================================================
const SYNC_TIMEOUT_MS = parseInt(process.env.SYNC_TIMEOUT_MS || '90000', 10);

function respIgnorado(res, motivo, chatId) {
    return res.status(200).json({
        status: 'ignorado', motivo, chatId: chatId || null,
        timeout: false, respostas: [], resposta: '',
    });
}

async function handleApiMensagem(req, res) {
    if (!webhookAutorizado(req)) {
        logTokenInvalido(req);
        return res.status(401).json({
            status: 'erro', motivo: 'token inválido ou ausente',
            timeout: false, respostas: [], resposta: '',
        });
    }
    try {
        const corpo = normalizarCorpo(req.body);
        if (LOG_PAYLOAD_RAW) {
            console.warn('🔍 PAYLOAD RAW (LOG_PAYLOAD_RAW=true — contém PII, desligue em produção):',
                        JSON.stringify(req.body, null, 2).slice(0, 4000));
        } else {
            console.log('🔍 PAYLOAD:', JSON.stringify(resumoSeguro(req.body, req.headers['content-type'])));
        }

        const parsed = parsePayload(corpo);
        if (!parsed || parsed.destino) return respIgnorado(res, 'payload não reconhecido ou mensagem descartada');

        console.log(`📩 ${parsed.chatId} [${parsed.tipo}]: "${parsed.texto || '[mídia]'}"`);
        if (parsed.anuncio) {
            console.log(`📣 ${parsed.chatId} veio de anúncio (${parsed.anuncio.link || 'sem link'}) — recorte: ${parsed.anuncio.metodo}.`);
        }

        if (!contatoPermitido(parsed.chatId)) {
            console.log(`🚫 Contato ${parsed.chatId} fora da lista de teste — ignorado`);
            return respIgnorado(res, 'contato fora da allow-list', parsed.chatId);
        }

        // Rate-limit por número (anti-spam / loop / proteção de custo OpenAI).
        if (!dentroDoLimite(parsed.chatId)) {
            console.warn(`🚦 Rate-limit: ${parsed.chatId} passou de ${RATE_LIMIT_MSGS}/${RATE_LIMIT_JANELA / 1000}s — ignorando.`);
            return respIgnorado(res, 'rate-limit', parsed.chatId);
        }

        // Mídia não suportada (sticker, localização...) → fallback humanizado
        if (!TIPOS_SUPORTADOS.includes(parsed.tipo)) {
            if (parsed.ticketUserId) return respIgnorado(res, 'mídia não suportada em ticket com dono', parsed.chatId);
            const aviso = AVISO_MIDIA;
            return res.status(200).json({
                status: 'ok', chatId: parsed.chatId, timeout: false,
                respostas: [aviso], resposta: aviso,
            });
        }

        // Agrupa a rajada e espera o turno; a resposta sai na última requisição.
        // Reenvio do MESMO msgId (o chamador desistiu por timeout) nao entra na
        // rajada de novo: espera o turno original e recebe a mesma resposta.
        const { promessa, reenvio } = registroDeTurnos.obterOuCriar(
            parsed.msgId,
            () => agruparEProcessar(parsed)
        );
        if (reenvio) {
            console.log(`↩️ Reenvio de ${parsed.msgId} — aguardando a resposta do turno original.`);
        }
        return res.status(200).json(await promessa);
    } catch (e) {
        console.error('❌ Erro no handler:', e);
        return res.status(500).json({
            status: 'erro', motivo: e.message,
            timeout: false, respostas: [], resposta: '',
        });
    }
}

// O V2 assina os bytes originais. Validar antes dos parsers da beta.
if (canalV2) {
    app.post('/v2/webhook', express.raw({ type: 'application/json', limit: '10mb' }), criarWebhookV2(canalV2, {
        dentroDoLimite,
        processar: mensagem => TIPOS_SUPORTADOS.includes(mensagem.tipo)
            ? agruparEProcessar(mensagem)
            : enviarPeloV2(mensagem.destino, { body: AVISO_MIDIA })
    }));
}

app.use(express.json({ limit: '10mb' }));
// Painéis low-code nem sempre deixam escolher o Content-Type: aceitar formulário
// evita que o corpo chegue vazio e a mensagem seja descartada em silêncio.
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// O mesmo handler atende /api/mensagem e /webhook — este último mantido para
// não quebrar URLs já configuradas. O token vai no path (/api/mensagem/<segredo>),
// em ?token=<segredo>, no header x-webhook-token ou em Authorization: Bearer.
app.post('/api/mensagem', express.json({ limit: '10mb' }), handleApiMensagem);
app.post('/api/mensagem/:token', express.json({ limit: '10mb' }), handleApiMensagem);
app.post('/webhook', express.json({ limit: '10mb' }), handleApiMensagem);
app.post('/webhook/:token', express.json({ limit: '10mb' }), handleApiMensagem);

app.get('/health', (req, res) => {
    res.json({ status: 'ok', uptime: process.uptime(), timestamp: new Date().toISOString() });
});
// GET de validação do webhook (alguns painéis testam a URL com GET antes de
// disparar). Responde 200 tanto em /webhook quanto em /webhook/<token>, senão
// a URL com o token no caminho daria 404 e o provedor não dispararia.
const webhookPing = (req, res) => res.status(200).json({ status: 'ok' });
app.get('/webhook', webhookPing);
app.get('/webhook/:token', webhookPing);
app.get('/api/mensagem', webhookPing);
app.get('/api/mensagem/:token', webhookPing);

// Guard dos endpoints administrativos. Aceita a chave em ?key=, no header
// x-admin-key ou Authorization: Bearer. Sem ADMIN_KEY configurada, BLOQUEIA
// (nunca deixa /leads e /diag abertos ao público por omissão).
function checarAdmin(req, res) {
    if (!ADMIN_KEY) {
        res.status(503).json({ erro: 'ADMIN_KEY não configurada no servidor' });
        return false;
    }
    const raw = req.query.key || req.headers['x-admin-key'] || req.headers['authorization'] || '';
    const key = String(raw).replace(/^Bearer\s+/i, '');
    if (key !== ADMIN_KEY) {
        res.status(401).json({ erro: 'não autorizado' });
        return false;
    }
    return true;
}

// Diagnóstico de produção: confere expediente, Redis e a config do Google Calendar
// (presença das variáveis + teste real de auth/freebusy). Não expõe segredos.
app.get('/diag', async (req, res) => {
    if (!checarAdmin(req, res)) return;
    const cfg = cal.diag();
    let calendarLive = null;
    if (cfg.configurado) {
        try {
            const s = await cal.horariosLivres({ dias: 5, max: 1 });
            calendarLive = { ok: true, slotsEncontrados: s.length, exemplo: s[0]?.label || null };
        } catch (e) {
            calendarLive = { ok: false, erro: e.message };
        }
    }
    res.json({
        ok: true,
        expediente: estaEmExpediente(),
        resetInatividadeHoras: RESET_INATIVIDADE / 3600000,
        redis: store.isRedis(),
        pushConfigurado: !!CC_PUSH_URL,
        equipeNumero: !!EQUIPE_NUMERO,
        calendar: cfg,
        calendarLive,
        pipeline: pipeline.diag(),
        distribuicao: await diagDistribuicao(req.query.usuarios === '1'),
        plantaoLP: diagPlantao()
    });
});

// Spec 0008: horario do Comercial e limites do plantao da LP agora.
function diagPlantao() {
    const agora = Date.now();
    const hhmm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
    return {
        ativo: PLANTAO_LP,
        comercial: hhmm(relogioDoPlantao.ABRE) + '-' + hhmm(relogioDoPlantao.FECHA),
        comercialAtendeAgora: relogioDoPlantao.comercialAtende(agora),
        inicioDoPlantao: new Date(relogioDoPlantao.inicioDoPlantao(agora)).toISOString(),
        proximaAbertura: new Date(relogioDoPlantao.proximaAbertura(agora)).toISOString(),
        contatosDeTeste: PLANTAO_TESTE_CONTATOS.length
    };
}

// Spec 0006: confere os IDs do rodizio na rota de usuarios da ChatClean. Com
// ?usuarios=1 lista os usuarios (id e nome) para achar o ID de alguem.
async function diagDistribuicao(listarTodos) {
    const usuarios = listaDeUsuarios.configurado() ? await listaDeUsuarios.listar() : null;
    const porId = new Map((usuarios || []).map(u => [Number(u.id), u]));
    return {
        ativo: distribuidor.ativo(),
        rotaDeUsuarios: usuarios ? 'ok' : 'indisponivel',
        vendedores: VENDEDORES_DO_RODIZIO.map(v => {
            const u = porId.get(v.id);
            return { id: v.id, rotulo: v.nome, nomeNaChatClean: u ? u.name : null, ativo: u ? (u.isActive !== false && !u.deletedAt) : null };
        }),
        usuarios: listarTodos && usuarios ? usuarios.map(u => ({ id: u.id, nome: u.name, ativo: u.isActive !== false && !u.deletedAt })) : undefined
    };
}

// Histórico de leads qualificados (útil pra conferência rápida)
app.get('/leads', async (req, res) => {
    if (!checarAdmin(req, res)) return;
    try {
        const ids = [...await store.scanLeadIds(), ...await store.scanLeadIds({ v2: true })];
        const ativos = [];
        for (const id of ids) {
            try { const l = await store.getLead(id); if (l) ativos.push({ chatId: l.canalV2?.chatId || id, nome: l.nome, empresa: l.empresa, finalizado: !!l.finalizado }); } catch (_) {}
        }
        res.json({ total: ativos.length, ativos });
    } catch (e) {
        res.status(500).json({ erro: e.message });
    }
});

// =============================================================
//  INICIALIZAÇÃO
// =============================================================
app.listen(PORT, () => {
    console.log('');
    console.log('🚀 ================================');
    console.log(`🤖 SDR Virtual ${EMPRESA_INFO.nome} — CHATCLEAN MODE`);
    console.log(`📡 Servidor rodando na porta ${PORT}`);
    console.log(`🔗 API:     POST https://SEU_DOMINIO/api/mensagem/<WEBHOOK_SECRET>`);
    console.log(`❤️  Health:  https://SEU_DOMINIO/health`);
    console.log('🚀 ================================');
    console.log('');
    console.log(canalV2 ? 'Canal V2 ativo em /v2/webhook' : 'Canal V2 desativado');
    if (canalV2) {
        console.log('👥 V2: rodízio entre ' + VENDEDORES_V2.map(v => `${v.nome} (id ${v.id})`).join(' -> '));
        if (!canalV2.tokenUsuario) console.warn('⚠️  CC_V2_USER_TOKEN vazio: dono da conversa, histórico e oportunidade dependem do que o token do robô alcança.');
    }
    // A resposta ao lead sai no corpo da requisição. O CC_PUSH_URL segue
    // necessário para nota interna no ticket, resumo para a equipe e follow-up.
    if (!CC_PUSH_URL) console.warn('⚠️  CC_PUSH_URL não configurado — nota interna no ticket, resumo para a equipe e follow-up de reativação NÃO serão entregues (a resposta ao lead não depende dele).');
    if (!EQUIPE_NUMERO) console.warn('ℹ️  EQUIPE_NUMERO não configurado — resumo de lead só irá como nota interna.');
    if (!ADMIN_KEY)     console.warn('🔒 ADMIN_KEY não configurada — /leads e /diag ficarão BLOQUEADOS (503). Defina para liberar o acesso administrativo.');
    if (!WEBHOOK_SECRET) console.warn('🔓 WEBHOOK_SECRET vazio — a API está ABERTA. Antes do go-live, defina-o e aponte a URL do fluxo para /api/mensagem/<secret>.');
    if (!process.env.OPENAI_API_KEY) { console.error('❌ OPENAI_API_KEY não configurada no .env!'); process.exit(1); }
    console.log(store.isRedis()
        ? '🗄️  Estado das conversas: Redis (persistente)'
        : '🗄️  Estado das conversas: memória (defina REDIS_URL para persistir entre restarts)');
    console.log(distribuidor.ativo()
        ? '👥 Distribuição do Comercial: ' + VENDEDORES_DO_RODIZIO.map(v => `${v.nome || 'usuário'} (id ${v.id})`).join(' -> ')
        : '👥 Distribuição do Comercial desligada (DISTRIBUICAO_VENDEDORES vazio): repasse cai na fila sem dono.');
});

async function shutdown(signal) {
    console.log(`\n⚠️  Recebido sinal ${signal}. Encerrando servidor...`);
    process.exit(0);
}
process.on('SIGINT',  () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGUSR2', () => shutdown('SIGUSR2'));
