const { createHmac, timingSafeEqual } = require('node:crypto');
const { z } = require('zod');
const { criarRegistroDeTurnos } = require('../../../shared/registroDeTurnos');
const { contatoPermitido } = require('../../../shared/telefone');
const { traduzirV2 } = require('./tradutorV2');

const id = z.number().int().positive().safe();
const idNoAmbiente = z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(id);
const ambiente = z.object({
    CC_V2_URL: z
        .string()
        .trim()
        .url()
        .refine(
            (url) => URL.canParse(url) && new URL(url).origin === url.replace(/\/$/, '') && url.startsWith('https://')
        ),
    CC_V2_ACCOUNT_ID: idNoAmbiente,
    CC_V2_INBOX_ID: idNoAmbiente,
    CC_V2_BOT_TOKEN: z.string().trim().min(1),
    CC_V2_WEBHOOK_SECRET: z.string().trim().min(1),
    CC_V2_USER_TOKEN: z.string().trim().default(''),
    CC_V2_ALLOWED_CONTACTS: z.string().default('')
});

function configurarV2(env) {
    if (env.CC_V2_ENABLED !== 'true') return null;
    const resultado = ambiente.safeParse(env);
    // Uma configuração inválida do V2 nunca deve impedir a inicialização da beta.
    if (
        !resultado.success ||
        resultado.data.CC_V2_WEBHOOK_SECRET === env.WEBHOOK_SECRET?.trim() ||
        resultado.data.CC_V2_WEBHOOK_SECRET === resultado.data.CC_V2_BOT_TOKEN
    ) {
        console.error('Canal V2 desativado. Confira CC_V2_* e use um segredo exclusivo para o webhook.');
        return null;
    }
    const config = resultado.data;
    return {
        baseUrl: config.CC_V2_URL,
        accountId: config.CC_V2_ACCOUNT_ID,
        inboxId: config.CC_V2_INBOX_ID,
        token: config.CC_V2_BOT_TOKEN,
        tokenUsuario: config.CC_V2_USER_TOKEN,
        secret: config.CC_V2_WEBHOOK_SECRET,
        contatos: config.CC_V2_ALLOWED_CONTACTS.split(',')
            .map((numero) => numero.trim())
            .filter(Boolean)
    };
}

const entrada = z.object({
    account: z.object({ id }),
    inbox: z.object({ id }),
    id,
    event: z.string(),
    message_type: z.string(),
    private: z.boolean(),
    content: z.string().nullable(),
    sender: z.object({ id, phone_number: z.string(), name: z.string().nullish(), is_group: z.boolean().optional() }),
    conversation: z
        .object({
            id,
            inbox_id: id,
            status: z.string(),
            meta: z.object({ assignee: z.object({}).nullable(), assignee_type: z.string().nullish() })
        })
        .passthrough(),
    attachments: z.array(z.object({ file_type: z.string(), data_url: z.string().nullable().optional() })).optional()
});

const TOLERANCIA_SEGUNDOS = 5 * 60;

// Mesmo contrato de Webhooks::Trigger no V2. Não serializar novamente o JSON.
function assinaturaValida(req, segredo) {
    const instante = req.headers['x-chatwoot-timestamp'];
    const assinatura = req.headers['x-chatwoot-signature'];
    if (!Buffer.isBuffer(req.body) || !/^\d{10}$/.test(instante) || !/^sha256=[0-9a-f]{64}$/.test(assinatura))
        return false;
    if (Math.abs(Math.floor(Date.now() / 1000) - Number(instante)) > TOLERANCIA_SEGUNDOS) return false;
    const mac = createHmac('sha256', segredo)
        .update(instante + '.')
        .update(req.body)
        .digest();
    return timingSafeEqual(mac, Buffer.from(assinatura.slice('sha256='.length), 'hex'));
}

function criarWebhookV2(config, { dentroDoLimite, processar }) {
    const turnos = criarRegistroDeTurnos();

    return (req, res) => {
        if (!assinaturaValida(req, config.secret)) {
            return res.status(401).json({ status: 'erro' });
        }
        let corpo;
        try {
            corpo = JSON.parse(req.body.toString('utf8'));
        } catch {
            return res.status(400).json({ status: 'erro' });
        }
        const evento = entrada.safeParse(corpo);
        if (
            !evento.success ||
            evento.data.account.id !== config.accountId ||
            evento.data.inbox.id !== config.inboxId ||
            evento.data.conversation.inbox_id !== config.inboxId
        ) {
            return res.status(200).json({ status: 'ignorado' });
        }
        const mensagem = traduzirV2(evento.data);
        if (
            !mensagem.aceita ||
            !contatoPermitido(mensagem.chatId, config.contatos) ||
            !dentroDoLimite('v2:' + mensagem.chatId)
        ) {
            return res.status(200).json({ status: 'ignorado' });
        }

        // A API do Agent Bot recebe apenas a confirmação. O turno responde pela API de conversas.
        const { promessa } = turnos.obterOuCriar(mensagem.msgId, () => processar(mensagem));
        promessa.catch((erro) => console.error('Falha no turno do V2', erro.code));
        return res.status(200).json({ status: 'aceito' });
    };
}

module.exports = { configurarV2, criarWebhookV2 };
