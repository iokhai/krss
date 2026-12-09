const CHARSET_ALIASES: Record<string, string> = {
	gb2312: 'gb18030',
	'gb_2312': 'gb18030',
	'gb_2312-80': 'gb18030',
	gbk: 'gb18030',
	'x-gbk': 'gb18030',
	cp936: 'gb18030',
	ms936: 'gb18030',
	'chinese': 'gb18030',
	utf8: 'utf-8',
	'utf-8': 'utf-8',
	latin1: 'windows-1252',
	'iso-8859-1': 'windows-1252'
};

function normalizeCharset(raw: string | undefined | null): string | null {
	if (!raw) return null;
	const cleaned = raw.trim().replace(/^["']|["']$/g, '').toLowerCase();
	if (!cleaned) return null;
	return CHARSET_ALIASES[cleaned] ?? cleaned;
}

function sniffBom(body: Buffer): string | null {
	if (body.length >= 3 && body[0] === 0xef && body[1] === 0xbb && body[2] === 0xbf) {
		return 'utf-8';
	}
	if (body.length >= 2 && body[0] === 0xff && body[1] === 0xfe) {
		return 'utf-16le';
	}
	if (body.length >= 2 && body[0] === 0xfe && body[1] === 0xff) {
		return 'utf-16be';
	}
	return null;
}

function sniffHeaderCharset(contentType?: string | null): string | null {
	if (!contentType) return null;
	const match = contentType.match(/charset\s*=\s*("[^"]+"|'[^']+'|[^\s;]+)/i);
	return normalizeCharset(match?.[1]);
}

function sniffXmlOrHtmlCharset(body: Buffer): string | null {
	const head = body.subarray(0, 2048).toString('latin1');

	// XML declaration: <?xml version="1.0" encoding="GBK"?>
	const xmlMatch = head.match(/<\?xml\b[^>]*\bencoding\s*=\s*["']([^"']+)["']/i);
	if (xmlMatch?.[1]) {
		return normalizeCharset(xmlMatch[1]);
	}

	// HTML5 <meta charset="...">
	const metaCharset = head.match(/<meta\b[^>]*\bcharset\s*=\s*["']?\s*([a-zA-Z0-9._-]+)/i);
	if (metaCharset?.[1]) {
		return normalizeCharset(metaCharset[1]);
	}

	// HTML4 <meta http-equiv="Content-Type" content="text/html; charset=...">
	const metaContentType = head.match(
		/<meta\b[^>]*http-equiv\s*=\s*["']?content-type["']?[^>]*content\s*=\s*["'][^"']*charset=([a-zA-Z0-9._-]+)/i
	);
	if (metaContentType?.[1]) {
		return normalizeCharset(metaContentType[1]);
	}

	return null;
}

function tryDecode(body: Buffer, charset: string, fatal = false): string | null {
	try {
		return new TextDecoder(charset, { fatal }).decode(body);
	} catch {
		return null;
	}
}

/**
 * Decodes an HTTP response buffer using BOM, XML/HTML declaration, Content-Type
 * header, and UTF-8 validation with GB18030 fallback for legacy feeds/pages.
 */
export function decodeResponseBody(body: Buffer, contentType?: string | null): string {
	const bomCharset = sniffBom(body);
	const declaredCharset = bomCharset ?? sniffXmlOrHtmlCharset(body) ?? sniffHeaderCharset(contentType);

	if (declaredCharset) {
		const decoded = tryDecode(body, declaredCharset, false);
		if (decoded !== null) {
			return decoded.replace(/^\uFEFF/, '');
		}
	}

	// Strict UTF-8 check when no charset is declared
	const utf8Strict = tryDecode(body, 'utf-8', true);
	if (utf8Strict !== null) {
		return utf8Strict.replace(/^\uFEFF/, '');
	}

	// Fallback for undeclared legacy Chinese pages/feeds (GBK / GB2312 / GB18030)
	const gb = tryDecode(body, 'gb18030', false);
	if (gb !== null) {
		return gb.replace(/^\uFEFF/, '');
	}

	return body.toString('utf8').replace(/^\uFEFF/, '');
}
