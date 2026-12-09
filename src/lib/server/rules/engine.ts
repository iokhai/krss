import { and, asc, eq, or } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { filterRules, type FilterRuleRow } from '#lib/server/db/schema';
import {
	evaluateSearchAstInMemory,
	parseBooleanSearch,
	type InMemoryEntryCandidate,
	type SearchAst
} from '#lib/server/search/boolean-search';

export interface CompiledFilterRule {
	rule: FilterRuleRow;
	ast: SearchAst;
}

export async function loadRulesForFeed(
	userId: number,
	feedId: number,
	categoryId: number | null
): Promise<CompiledFilterRule[]> {
	const scopeConditions = [
		eq(filterRules.scope, 'global'),
		and(eq(filterRules.scope, 'feed'), eq(filterRules.feedId, feedId))
	];

	if (categoryId !== null) {
		scopeConditions.push(
			and(eq(filterRules.scope, 'category'), eq(filterRules.categoryId, categoryId))
		);
	}

	const rows = await db
		.select()
		.from(filterRules)
		.where(
			and(eq(filterRules.userId, userId), eq(filterRules.enabled, true), or(...scopeConditions))
		)
		.orderBy(asc(filterRules.position), asc(filterRules.id));

	const compiled: CompiledFilterRule[] = [];
	for (const rule of rows) {
		try {
			const ast = parseBooleanSearch(rule.searchQuery);
			if (ast) compiled.push({ rule, ast });
		} catch {
			// Skip malformed rule query safely
		}
	}
	return compiled;
}

export interface AppliedRuleResult {
	markRead: boolean;
	markFavorite: boolean;
	labelIds: number[];
}

export function evaluateFilterRules(
	rules: CompiledFilterRule[],
	candidate: InMemoryEntryCandidate
): AppliedRuleResult {
	let markRead = false;
	let markFavorite = false;
	const labelSet = new Set<number>();

	for (const { rule, ast } of rules) {
		if (!evaluateSearchAstInMemory(ast, candidate)) continue;
		if (rule.actions.markRead) markRead = true;
		if (rule.actions.markFavorite) markFavorite = true;
		for (const labelId of rule.actions.labelIds ?? []) {
			labelSet.add(labelId);
		}
	}

	return {
		markRead,
		markFavorite,
		labelIds: [...labelSet]
	};
}
