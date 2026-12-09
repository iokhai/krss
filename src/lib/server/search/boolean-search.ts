import { and, eq, gte, inArray, lte, not, or, sql, type SQL } from 'drizzle-orm';
import { entries, entryLabels, labels } from '#lib/server/db/schema';

export type SearchField =
	| 'all'
	| 'entry_id'
	| 'feed_id'
	| 'category_id'
	| 'label'
	| 'intitle'
	| 'intext'
	| 'inurl'
	| 'author'
	| 'tag'
	| 'date'
	| 'pubdate'
	| 'userdate'
	| 'modified';

export interface TermNode {
	type: 'term';
	field: SearchField;
	value: string;
	isRegex: boolean;
	regexFlags: string;
	negated: boolean;
}

export interface AndNode {
	type: 'and';
	children: SearchAst[];
}

export interface OrNode {
	type: 'or';
	children: SearchAst[];
}

export interface NotNode {
	type: 'not';
	child: SearchAst;
}

export type SearchAst = TermNode | AndNode | OrNode | NotNode;

interface Token {
	type: 'LPAREN' | 'RPAREN' | 'AND' | 'OR' | 'NOT' | 'TERM';
	value: string;
}

export interface ParseSearchOptions {
	maxLength?: number;
	maxParenthesesDepth?: number;
}

function tokenize(input: string): Token[] {
	const tokens: Token[] = [];
	let i = 0;
	const len = input.length;

	while (i < len) {
		while (i < len && /\s/.test(input[i])) i++;
		if (i >= len) break;

		const ch = input[i];
		if (ch === '(') {
			tokens.push({ type: 'LPAREN', value: '(' });
			i++;
			continue;
		}
		if (ch === ')') {
			tokens.push({ type: 'RPAREN', value: ')' });
			i++;
			continue;
		}

		// Read a single term, preserving quoted segments and /regex/flags segments
		let raw = '';
		while (i < len && !/\s/.test(input[i]) && input[i] !== '(' && input[i] !== ')') {
			if (input[i] === '"' || input[i] === "'") {
				const quote = input[i];
				raw += quote;
				i++;
				while (i < len && input[i] !== quote) {
					if (input[i] === '\\' && i + 1 < len) {
						raw += input[i] + input[i + 1];
						i += 2;
					} else {
						raw += input[i];
						i++;
					}
				}
				if (i < len) {
					raw += input[i];
					i++;
				}
			} else if (
				input[i] === '/' &&
				(raw === '' || raw === '-' || raw === '!' || raw.endsWith(':'))
			) {
				raw += '/';
				i++;
				while (i < len && input[i] !== '/') {
					if (input[i] === '\\' && i + 1 < len) {
						raw += input[i] + input[i + 1];
						i += 2;
					} else {
						raw += input[i];
						i++;
					}
				}
				if (i < len && input[i] === '/') {
					raw += '/';
					i++;
					while (i < len && /[imsux]/i.test(input[i])) {
						raw += input[i];
						i++;
					}
				}
			} else {
				raw += input[i];
				i++;
			}
		}

		if (!raw) continue;
		if (raw === 'AND') {
			tokens.push({ type: 'AND', value: raw });
		} else if (raw === 'OR') {
			tokens.push({ type: 'OR', value: raw });
		} else if (raw === 'NOT') {
			tokens.push({ type: 'NOT', value: raw });
		} else {
			tokens.push({ type: 'TERM', value: raw });
		}
	}

	return tokens;
}

const PREFIX_MAP: Record<string, SearchField> = {
	e: 'entry_id',
	f: 'feed_id',
	c: 'category_id',
	L: 'label',
	l: 'label',
	intitle: 'intitle',
	intext: 'intext',
	inurl: 'inurl',
	author: 'author',
	date: 'date',
	pubdate: 'pubdate',
	userdate: 'userdate',
	modified: 'modified'
};

function stripQuotes(s: string): string {
	if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
		return s.slice(1, -1).replace(/\\(["'\\])/g, '$1');
	}
	return s;
}

function parseRegexLiteral(s: string): { pattern: string; flags: string } | null {
	const match = s.match(/^\/(.+)\/([imsux]*)$/i);
	if (!match) return null;
	return { pattern: match[1], flags: match[2] };
}

function parseTerm(raw: string): TermNode {
	let work = raw;
	let negated = false;
	if ((work.startsWith('-') || work.startsWith('!')) && work.length > 1) {
		negated = true;
		work = work.slice(1);
	}

	if (work.startsWith('#') && work.length > 1) {
		const tagBody = work.slice(1);
		const rx = parseRegexLiteral(tagBody);
		if (rx) {
			return { type: 'term', field: 'tag', value: rx.pattern, isRegex: true, regexFlags: rx.flags, negated };
		}
		return { type: 'term', field: 'tag', value: stripQuotes(tagBody), isRegex: false, regexFlags: '', negated };
	}

	const colonIdx = work.indexOf(':');
	if (colonIdx > 0) {
		const prefix = work.slice(0, colonIdx);
		const field = PREFIX_MAP[prefix];
		if (field) {
			const rest = work.slice(colonIdx + 1);
			const rx = parseRegexLiteral(rest);
			if (rx) {
				return { type: 'term', field, value: rx.pattern, isRegex: true, regexFlags: rx.flags, negated };
			}
			return { type: 'term', field, value: stripQuotes(rest), isRegex: false, regexFlags: '', negated };
		}
	}

	const rx = parseRegexLiteral(work);
	if (rx) {
		return { type: 'term', field: 'all', value: rx.pattern, isRegex: true, regexFlags: rx.flags, negated };
	}

	return {
		type: 'term',
		field: 'all',
		value: stripQuotes(work),
		isRegex: false,
		regexFlags: '',
		negated
	};
}

export function parseBooleanSearch(
	rawInput: string,
	options: ParseSearchOptions = {}
): SearchAst | null {
	const trimmed = rawInput.trim();
	if (!trimmed) return null;

	const maxLength = options.maxLength ?? 16_384;
	const maxDepth = options.maxParenthesesDepth ?? 32;
	if (trimmed.length > maxLength) {
		throw new Error(`Search query exceeds max length of ${maxLength}`);
	}

	const tokens = tokenize(trimmed);
	if (tokens.length === 0) return null;

	let pos = 0;
	let depth = 0;

	function peek(): Token | undefined {
		return tokens[pos];
	}

	function parseOr(): SearchAst | null {
		const left = parseAnd();
		if (!left) return null;
		const items: SearchAst[] = [left];
		while (peek()?.type === 'OR') {
			pos++;
			const right = parseAnd();
			if (right) items.push(right);
		}
		return items.length === 1 ? items[0] : { type: 'or', children: items };
	}

	function parseAnd(): SearchAst | null {
		const left = parseUnary();
		if (!left) return null;
		const items: SearchAst[] = [left];
		while (peek() && peek()!.type !== 'OR' && peek()!.type !== 'RPAREN') {
			if (peek()!.type === 'AND') pos++;
			const right = parseUnary();
			if (!right) break;
			items.push(right);
		}
		return items.length === 1 ? items[0] : { type: 'and', children: items };
	}

	function parseUnary(): SearchAst | null {
		const tok = peek();
		if (!tok) return null;
		if (tok.type === 'NOT') {
			pos++;
			const child = parseUnary();
			return child ? { type: 'not', child } : null;
		}
		if (tok.type === 'LPAREN') {
			depth++;
			if (depth > maxDepth) {
				throw new Error(`Search parentheses nesting exceeds ${maxDepth}`);
			}
			pos++;
			const inner = parseOr();
			if (peek()?.type === 'RPAREN') pos++;
			depth--;
			return inner;
		}
		if (tok.type === 'TERM') {
			pos++;
			return parseTerm(tok.value);
		}
		pos++;
		return null;
	}

	return parseOr();
}

// --- ISO-8601 duration / date range parser (FreshRSS `date:` syntax) ---

export function parseIsoDurationMs(iso: string): number | null {
	const match = iso.trim().match(/^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
	if (!match) return null;
	const years = Number(match[1] ?? 0);
	const months = Number(match[2] ?? 0);
	const weeks = Number(match[3] ?? 0);
	const days = Number(match[4] ?? 0);
	const hours = Number(match[5] ?? 0);
	const minutes = Number(match[6] ?? 0);
	const seconds = Number(match[7] ?? 0);
	const totalDays = years * 365 + months * 30 + weeks * 7 + days;
	const totalMs = ((totalDays * 24 + hours) * 3600 + minutes * 60 + seconds) * 1000;
	return totalMs > 0 ? totalMs : null;
}

function parseDateBound(raw: string, isEnd: boolean): Date | null {
	const s = raw.trim();
	if (!s) return null;

	const durationMs = parseIsoDurationMs(s);
	if (durationMs !== null) {
		return new Date(Date.now() - durationMs);
	}

	if (/^\d{4}$/.test(s)) {
		return isEnd ? new Date(`${s}-12-31T23:59:59.999Z`) : new Date(`${s}-01-01T00:00:00.000Z`);
	}
	if (/^\d{4}-\d{2}$/.test(s)) {
		const [y, m] = s.split('-').map(Number);
		return isEnd ? new Date(Date.UTC(y, m, 0, 23, 59, 59, 999)) : new Date(Date.UTC(y, m - 1, 1));
	}
	if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
		return isEnd ? new Date(`${s}T23:59:59.999Z`) : new Date(`${s}T00:00:00.000Z`);
	}

	const ms = Date.parse(s);
	return Number.isNaN(ms) ? null : new Date(ms);
}

function parseDateRange(raw: string): { min: Date | null; max: Date | null } {
	if (raw.includes('/')) {
		const [left, right] = raw.split('/', 2);
		return {
			min: left ? parseDateBound(left, false) : null,
			max: right ? parseDateBound(right, true) : null
		};
	}
	// Single duration like `date:P7D` means "within the last 7 days"
	const dur = parseIsoDurationMs(raw);
	if (dur !== null) {
		return { min: new Date(Date.now() - dur), max: null };
	}
	return {
		min: parseDateBound(raw, false),
		max: parseDateBound(raw, true)
	};
}

// --- PostgreSQL SQL Compiler ---

function escapeLike(value: string): string {
	return value.replace(/[\\%_]/g, '\\$&');
}

function regexSql(column: SQL, pattern: string, flags: string): SQL {
	const op = flags.includes('i') || !flags ? '~*' : '~';
	return sql.raw(`(`).append(column).append(sql.raw(` ${op} `)).append(sql`${pattern}`).append(sql.raw(`)`));
}

export interface CompileSqlContext {
	userId: number;
	feedIdsByCategory?: Map<number, number[]>;
}

function compileTermToSql(term: TermNode, ctx: CompileSqlContext): SQL {
	const wrap = (cond: SQL): SQL => (term.negated ? not(cond) : cond);
	const val = term.value;

	switch (term.field) {
		case 'entry_id': {
			const ids = val
				.split(',')
				.map((s) => s.trim())
				.filter((s) => /^\d+$/.test(s))
				.map((s) => BigInt(s));
			if (ids.length === 0) return wrap(sql`false`);
			return wrap(inArray(entries.id, ids));
		}

		case 'feed_id': {
			const ids = val
				.split(',')
				.map((s) => Number(s.trim()))
				.filter((n) => Number.isInteger(n) && n > 0);
			if (ids.length === 0) return wrap(sql`false`);
			return wrap(inArray(entries.feedId, ids));
		}

		case 'category_id': {
			const catIds = val
				.split(',')
				.map((s) => Number(s.trim()))
				.filter((n) => Number.isInteger(n) && n > 0);
			if (catIds.length === 0) return wrap(sql`false`);
			if (ctx.feedIdsByCategory) {
				const feedIds: number[] = [];
				for (const cid of catIds) {
					feedIds.push(...(ctx.feedIdsByCategory.get(cid) ?? []));
				}
				if (feedIds.length === 0) return wrap(sql`false`);
				return wrap(inArray(entries.feedId, feedIds));
			}
			return wrap(
				sql`${entries.feedId} IN (SELECT id FROM feeds WHERE user_id = ${ctx.userId} AND category_id IN (${sql.join(catIds.map((c) => sql`${c}`), sql`, `)}))`
			);
		}

		case 'label': {
			if (val === '*') {
				return wrap(
					sql`EXISTS (SELECT 1 FROM ${entryLabels} WHERE ${entryLabels.entryId} = ${entries.id})`
				);
			}
			const parts = val
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean);
			const numericIds = parts.filter((p) => /^\d+$/.test(p)).map(Number);
			if (numericIds.length === parts.length && numericIds.length > 0) {
				return wrap(
					sql`EXISTS (SELECT 1 FROM ${entryLabels} WHERE ${entryLabels.entryId} = ${entries.id} AND ${inArray(entryLabels.labelId, numericIds)})`
				);
			}
			return wrap(
				sql`EXISTS (SELECT 1 FROM ${entryLabels} INNER JOIN ${labels} ON ${labels.id} = ${entryLabels.labelId} WHERE ${entryLabels.entryId} = ${entries.id} AND ${labels.userId} = ${ctx.userId} AND ${inArray(labels.name, parts)})`
			);
		}

		case 'intitle': {
			if (term.isRegex) {
				return wrap(regexSql(sql`${entries.title}`, val, term.regexFlags));
			}
			return wrap(sql`${entries.title} ILIKE ${`%${escapeLike(val)}%`}`);
		}

		case 'intext': {
			if (term.isRegex) {
				return wrap(regexSql(sql`${entries.contentText}`, val, term.regexFlags));
			}
			return wrap(sql`${entries.contentText} ILIKE ${`%${escapeLike(val)}%`}`);
		}

		case 'inurl': {
			if (term.isRegex) {
				return wrap(regexSql(sql`${entries.link}`, val, term.regexFlags));
			}
			return wrap(sql`${entries.link} ILIKE ${`%${escapeLike(val)}%`}`);
		}

		case 'author': {
			if (term.isRegex) {
				return wrap(regexSql(sql`array_to_string(${entries.authors}, ' ')`, val, term.regexFlags));
			}
			return wrap(sql`array_to_string(${entries.authors}, ' ') ILIKE ${`%${escapeLike(val)}%`}`);
		}

		case 'tag': {
			if (term.isRegex) {
				return wrap(
					regexSql(sql`array_to_string(${entries.articleTags}, ' ')`, val, term.regexFlags)
				);
			}
			return wrap(
				sql`EXISTS (SELECT 1 FROM unnest(${entries.articleTags}) AS t WHERE lower(t) = lower(${val}))`
			);
		}

		case 'date':
		case 'pubdate':
		case 'userdate':
		case 'modified': {
			const col =
				term.field === 'pubdate'
					? entries.publishedAt
					: term.field === 'userdate'
						? entries.userModifiedAt
						: term.field === 'modified'
							? entries.contentModifiedAt
							: entries.createdAt;
			const { min, max } = parseDateRange(val);
			const parts: SQL[] = [];
			if (min) parts.push(gte(col, min));
			if (max) parts.push(lte(col, max));
			if (parts.length === 0) return wrap(sql`true`);
			return wrap(and(...parts)!);
		}

		case 'all':
		default: {
			if (term.isRegex) {
				const rxTitle = regexSql(sql`${entries.title}`, val, term.regexFlags);
				const rxText = regexSql(sql`${entries.contentText}`, val, term.regexFlags);
				const rxAuthor = regexSql(sql`array_to_string(${entries.authors}, ' ')`, val, term.regexFlags);
				return wrap(or(rxTitle, rxText, rxAuthor)!);
			}
			const like = `%${escapeLike(val)}%`;
			// Combine PG tsvector (fast word lookup) with pg_trgm ILIKE (CJK + substring accuracy)
			return wrap(
				or(
					sql`${entries.title} ILIKE ${like}`,
					sql`${entries.contentText} ILIKE ${like}`,
					sql`array_to_string(${entries.authors}, ' ') ILIKE ${like}`
				)!
			);
		}
	}
}

export function compileSearchAstToSql(ast: SearchAst, ctx: CompileSqlContext): SQL {
	switch (ast.type) {
		case 'term':
			return compileTermToSql(ast, ctx);
		case 'not':
			return not(compileSearchAstToSql(ast.child, ctx));
		case 'and':
			return and(...ast.children.map((c) => compileSearchAstToSql(c, ctx)))!;
		case 'or':
			return or(...ast.children.map((c) => compileSearchAstToSql(c, ctx)))!;
	}
}

// --- In-memory evaluator for FilterRules on incoming entries ---

export interface InMemoryEntryCandidate {
	feedId: number;
	categoryId: number | null;
	title: string;
	contentText: string;
	link: string;
	authors: string[];
	articleTags: string[];
	publishedAt: Date;
}

function testRegexSafe(text: string, pattern: string, flags: string): boolean {
	try {
		const rx = new RegExp(pattern, flags || 'i');
		return rx.test(text);
	} catch {
		return false;
	}
}

function evalTermInMemory(term: TermNode, entry: InMemoryEntryCandidate): boolean {
	const val = term.value;
	const lowerVal = val.toLowerCase();
	let matched = false;

	switch (term.field) {
		case 'feed_id':
			matched = val
				.split(',')
				.map((s) => Number(s.trim()))
				.includes(entry.feedId);
			break;
		case 'category_id':
			matched =
				entry.categoryId !== null &&
				val
					.split(',')
					.map((s) => Number(s.trim()))
					.includes(entry.categoryId);
			break;
		case 'intitle':
			matched = term.isRegex
				? testRegexSafe(entry.title, val, term.regexFlags)
				: entry.title.toLowerCase().includes(lowerVal);
			break;
		case 'intext':
			matched = term.isRegex
				? testRegexSafe(entry.contentText, val, term.regexFlags)
				: entry.contentText.toLowerCase().includes(lowerVal);
			break;
		case 'inurl':
			matched = term.isRegex
				? testRegexSafe(entry.link, val, term.regexFlags)
				: entry.link.toLowerCase().includes(lowerVal);
			break;
		case 'author': {
			const joined = entry.authors.join(' ');
			matched = term.isRegex
				? testRegexSafe(joined, val, term.regexFlags)
				: joined.toLowerCase().includes(lowerVal);
			break;
		}
		case 'tag':
			matched = term.isRegex
				? entry.articleTags.some((t) => testRegexSafe(t, val, term.regexFlags))
				: entry.articleTags.some((t) => t.toLowerCase() === lowerVal);
			break;
		case 'pubdate':
		case 'date': {
			const { min, max } = parseDateRange(val);
			const ts = entry.publishedAt.getTime();
			matched = (!min || ts >= min.getTime()) && (!max || ts <= max.getTime());
			break;
		}
		case 'all':
		default: {
			const haystack = `${entry.title}\n${entry.contentText}\n${entry.authors.join(' ')}`;
			matched = term.isRegex
				? testRegexSafe(haystack, val, term.regexFlags)
				: haystack.toLowerCase().includes(lowerVal);
			break;
		}
	}

	return term.negated ? !matched : matched;
}

export function evaluateSearchAstInMemory(ast: SearchAst, entry: InMemoryEntryCandidate): boolean {
	switch (ast.type) {
		case 'term':
			return evalTermInMemory(ast, entry);
		case 'not':
			return !evaluateSearchAstInMemory(ast.child, entry);
		case 'and':
			return ast.children.every((c) => evaluateSearchAstInMemory(c, entry));
		case 'or':
			return ast.children.some((c) => evaluateSearchAstInMemory(c, entry));
	}
}
