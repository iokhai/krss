import sanitizeHtml from 'sanitize-html';

const ALLOWED_IFRAME_HOSTNAMES = [
	'www.youtube.com',
	'youtube.com',
	'www.youtube-nocookie.com',
	'player.vimeo.com',
	'player.bilibili.com',
	'open.spotify.com'
];

const NAMED_ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' '
};

function decodeHtmlEntities(input: string): string {
	return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
		if (entity[0] === '#') {
			const code =
				entity[1] === 'x' || entity[1] === 'X'
					? Number.parseInt(entity.slice(2), 16)
					: Number.parseInt(entity.slice(1), 10);
			if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
				try {
					return String.fromCodePoint(code);
				} catch {
					return match;
				}
			}
			return match;
		}
		return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
	});
}

function htmlToPlainText(html: string): string {
	return decodeHtmlEntities(html.replace(/<[^>]*>/g, ' '))
		.replace(/\s+/g, ' ')
		.trim();
}

function resolveUrlSafe(raw: string | undefined, baseUrl: string): string | null {
	if (!raw) return null;
	const trimmed = raw.trim();
	if (!trimmed) return null;
	if (/^(javascript|vbscript|data:text\/html)/i.test(trimmed)) return null;
	try {
		return new URL(trimmed, baseUrl).toString();
	} catch {
		return null;
	}
}

export interface SanitizedArticleContent {
	html: string;
	text: string;
	summary: string;
	firstImageUrl: string | null;
}

export function sanitizeArticleHtml(rawHtml: string, baseUrl: string): SanitizedArticleContent {
	let firstImageUrl: string | null = null;

	const cleaned = sanitizeHtml(rawHtml || '', {
		allowedTags: [
			...sanitizeHtml.defaults.allowedTags,
			'img',
			'figure',
			'figcaption',
			'picture',
			'source',
			'video',
			'audio',
			'iframe',
			'details',
			'summary',
			'mark',
			'del',
			'ins',
			'sub',
			'sup',
			'abbr',
			'time',
			'h1',
			'h2'
		],
		allowedAttributes: {
			...sanitizeHtml.defaults.allowedAttributes,
			a: ['href', 'name', 'target', 'rel', 'title'],
			img: ['src', 'srcset', 'alt', 'title', 'width', 'height', 'loading', 'referrerpolicy'],
			source: ['src', 'srcset', 'type', 'media'],
			video: ['src', 'poster', 'controls', 'width', 'height', 'preload'],
			audio: ['src', 'controls', 'preload'],
			iframe: ['src', 'width', 'height', 'allowfullscreen', 'frameborder', 'title'],
			code: ['class'],
			pre: ['class'],
			th: ['colspan', 'rowspan', 'align'],
			td: ['colspan', 'rowspan', 'align'],
			time: ['datetime'],
			abbr: ['title']
		},
		allowedSchemes: ['http', 'https', 'mailto'],
		allowedSchemesByTag: {
			img: ['http', 'https', 'data']
		},
		allowedIframeHostnames: ALLOWED_IFRAME_HOSTNAMES,
		transformTags: {
			a: (tagName, attribs) => {
				const resolved = resolveUrlSafe(attribs.href, baseUrl);
				return {
					tagName,
					attribs: {
						...attribs,
						...(resolved ? { href: resolved } : {}),
						target: '_blank',
						rel: 'noopener noreferrer'
					}
				};
			},
			img: (tagName, attribs) => {
				const resolved = resolveUrlSafe(attribs.src, baseUrl);
				if (!firstImageUrl && resolved && /^https?:\/\//i.test(resolved)) {
					const width = Number(attribs.width ?? 0);
					const height = Number(attribs.height ?? 0);
					// Skip 1x1 tracking pixels
					if (!((width > 0 && width <= 2) || (height > 0 && height <= 2))) {
						firstImageUrl = resolved;
					}
				}
				return {
					tagName,
					attribs: {
						...attribs,
						...(resolved ? { src: resolved } : {}),
						loading: 'lazy',
						referrerpolicy: 'no-referrer'
					}
				};
			},
			source: (tagName, attribs) => {
				const resolved = resolveUrlSafe(attribs.src, baseUrl);
				return {
					tagName,
					attribs: {
						...attribs,
						...(resolved ? { src: resolved } : {})
					}
				};
			}
		}
	});

	const html = cleaned.trim();
	const text = htmlToPlainText(html);
	const summary = text.length > 240 ? `${text.slice(0, 237).trimEnd()}…` : text;

	return {
		html,
		text,
		summary,
		firstImageUrl
	};
}
