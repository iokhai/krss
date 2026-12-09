import { createHmac } from 'node:crypto';

/**
 * @param {string} rawHeaders
 * @returns {Record<string, string>}
 */
function parseCustomHeaders(rawHeaders) {
	/** @type {Record<string, string>} */
	const out = {};
	for (const line of rawHeaders.split(/\r?\n/)) {
		const idx = line.indexOf(':');
		if (idx <= 0) continue;
		const key = line.slice(0, idx).trim();
		const value = line.slice(idx + 1).trim();
		if (key && value && key.toLowerCase() !== 'host') {
			out[key] = value;
		}
	}
	return out;
}

/**
 * @param {Record<string, unknown>} payload
 * @param {import('../../src/lib/server/plugins/types.ts').PluginContext} ctx
 */
async function sendWebhook(payload, ctx) {
	const url = String(ctx.config.webhookUrl ?? '').trim();
	if (!url) {
		throw new Error('Webhook URL is not configured');
	}

	const body = JSON.stringify({
		...payload,
		sentAt: new Date().toISOString()
	});

	/** @type {Record<string, string>} */
	const headers = {
		'content-type': 'application/json; charset=utf-8',
		...parseCustomHeaders(String(ctx.config.customHeaders ?? ''))
	};

	const secret = String(ctx.config.secret ?? '').trim();
	if (secret) {
		const sig = createHmac('sha256', secret).update(body).digest('hex');
		headers['x-krss-signature'] = `sha256=${sig}`;
	}

	const res = await ctx.fetch(url, {
		method: 'POST',
		headers,
		body,
		timeoutSeconds: 10
	});

	return res.status;
}

/** @type {import('../../src/lib/server/plugins/types.ts').KrssPlugin} */
const plugin = {
	id: 'webhook',
	name: 'Webhook',
	version: '1.0.0',
	description: 'Send JSON webhooks on new articles, favorites, or manually from the reader toolbar.',
	author: 'krss',
	scope: 'user',
	configFields: [
		{
			key: 'webhookUrl',
			type: 'text',
			label: { en: 'Webhook URL', 'zh-CN': 'Webhook 地址' },
			placeholder: 'https://hooks.example.com/krss',
			required: true,
			default: ''
		},
		{
			key: 'secret',
			type: 'secret',
			label: { en: 'Signing secret (HMAC-SHA256)', 'zh-CN': '签名密钥（HMAC-SHA256）' },
			placeholder: 'Optional shared secret'
		},
		{
			key: 'onNewEntry',
			type: 'boolean',
			label: { en: 'Send when new articles arrive', 'zh-CN': '新文章入库时自动推送' },
			default: false
		},
		{
			key: 'onFavorite',
			type: 'boolean',
			label: { en: 'Send when articles are favorited', 'zh-CN': '收藏文章时自动推送' },
			default: true
		},
		{
			key: 'customHeaders',
			type: 'textarea',
			label: { en: 'Custom headers (one "Key: Value" per line)', 'zh-CN': '自定义请求头（每行一条 Key: Value）' },
			placeholder: 'Authorization: Bearer ...',
			default: ''
		}
	],
	hooks: {
		async entryCreated(entry, feed, ctx) {
			if (!ctx.config.onNewEntry || !String(ctx.config.webhookUrl ?? '').trim()) return;
			await sendWebhook(
				{
					event: 'entry.created',
					feed: { id: feed.id, name: feed.name, url: feed.url },
					entry: {
						id: entry.id,
						title: entry.title,
						link: entry.link,
						authors: entry.authors,
						summary: entry.summary,
						publishedAt: entry.publishedAt,
						tags: entry.articleTags
					}
				},
				ctx
			);
		},

		async entriesFavoriteChanged(entryIds, isFavorite, ctx) {
			if (!isFavorite || !ctx.config.onFavorite || !String(ctx.config.webhookUrl ?? '').trim()) {
				return;
			}
			await sendWebhook(
				{
					event: 'entry.favorited',
					entryIds
				},
				ctx
			);
		}
	},
	entryActions: [
		{
			id: 'send',
			label: { en: 'Send Webhook', 'zh-CN': '发送 Webhook' },
			icon: 'send',
			async run(entry, ctx) {
				const status = await sendWebhook(
					{
						event: 'entry.manual',
						entry: {
							id: entry.id,
							feedId: entry.feedId,
							feedName: entry.feedName,
							title: entry.title,
							link: entry.link,
							authors: entry.authors,
							summary: entry.summary,
							publishedAt: entry.publishedAt,
							tags: entry.articleTags
						}
					},
					ctx
				);
				return {
					toast: `Webhook sent (${status})`
				};
			}
		}
	]
};

export default plugin;
