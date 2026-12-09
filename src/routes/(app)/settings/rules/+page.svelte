<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { Check, Copy, Trash2 } from '@lucide/svelte';
	import SettingSection from '#lib/components/settings/SettingSection.svelte';
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Switch } from '#lib/components/ui/switch';
	import { getMessages } from '#lib/i18n';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = $derived(getMessages(data.locale));

	let ruleQuery = $state('');
	let ruleMarkRead = $state(true);
	let ruleMarkFavorite = $state(false);
	let ruleError = $state('');
	let copiedQueryId = $state<number | null>(null);

	async function addRule(e: SubmitEvent) {
		e.preventDefault();
		ruleError = '';
		const res = await fetch('/api/v1/rules', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				scope: 'global',
				searchQuery: ruleQuery.trim(),
				actions: {
					markRead: ruleMarkRead,
					markFavorite: ruleMarkFavorite
				}
			})
		});
		if (!res.ok) {
			const b = await res.json().catch(() => ({}));
			ruleError = b.error ?? 'Error';
			return;
		}
		ruleQuery = '';
		await invalidateAll();
	}

	async function deleteRule(id: number) {
		await fetch(`/api/v1/rules?id=${id}`, { method: 'DELETE' });
		await invalidateAll();
	}

	async function deleteQuery(id: number) {
		await fetch(`/api/v1/queries?id=${id}`, { method: 'DELETE' });
		await invalidateAll();
	}

	async function copyQueryUrl(id: number, token: string) {
		const url = `${data.origin}/api/query.php?user=${encodeURIComponent(data.user.username)}&t=${encodeURIComponent(token)}&f=rss`;
		try {
			await navigator.clipboard.writeText(url);
			copiedQueryId = id;
			setTimeout(() => {
				if (copiedQueryId === id) copiedQueryId = null;
			}, 1500);
		} catch {
			// Ignore clipboard permission errors
		}
	}
</script>

<svelte:head>
	<title>{t.settings.rules} | {data.instanceTitle}</title>
</svelte:head>

<div class="space-y-6">
	<div role="status" aria-live="polite" class="sr-only">
		{copiedQueryId !== null ? t.common.copied : ''}
	</div>
	<h1 class="text-lg font-semibold tracking-tight">{t.settings.rules}</h1>

	<SettingSection title={t.settings.addRule}>
		<form onsubmit={addRule} class="space-y-3 p-4">
			<div class="flex gap-2">
				<Input required placeholder="intitle:sponsored OR #ads" bind:value={ruleQuery} />
				<Button type="submit" size="sm" class="h-9 shrink-0">{t.common.add}</Button>
			</div>
			<div class="flex flex-wrap items-center gap-5 text-sm">
				<label class="flex cursor-pointer items-center gap-2">
					<Switch bind:checked={ruleMarkRead} />
					<span>{t.settings.ruleMarkRead}</span>
				</label>
				<label class="flex cursor-pointer items-center gap-2">
					<Switch bind:checked={ruleMarkFavorite} />
					<span>{t.settings.ruleMarkFavorite}</span>
				</label>
			</div>
			{#if ruleError}
				<p class="text-xs text-destructive">{ruleError}</p>
			{/if}
		</form>

		{#if data.rules.length === 0}
			<div class="px-4 py-6 text-center text-sm text-muted-foreground">{t.settings.noRules}</div>
		{:else}
			{#each data.rules as r (r.id)}
				<div class="flex items-center justify-between gap-3 px-4 py-3 text-sm">
					<div class="min-w-0 flex-1 space-y-1">
						<code class="block truncate font-mono text-xs">{r.searchQuery}</code>
						<div class="flex gap-1.5">
							{#if r.actions.markRead}
								<Badge variant="secondary" class="text-[11px]">{t.settings.ruleMarkRead}</Badge>
							{/if}
							{#if r.actions.markFavorite}
								<Badge variant="secondary" class="text-[11px]">{t.settings.ruleMarkFavorite}</Badge>
							{/if}
						</div>
					</div>
					<Button
						variant="ghost"
						size="icon-sm"
						onclick={() => deleteRule(r.id)}
						title={t.common.delete}
					>
						<Trash2 class="size-4 text-muted-foreground" />
					</Button>
				</div>
			{/each}
		{/if}
	</SettingSection>

	<SettingSection title={t.reader.savedQueries}>
		{#if data.savedQueries.length === 0}
			<div class="px-4 py-6 text-center text-sm text-muted-foreground">{t.settings.noQueries}</div>
		{:else}
			{#each data.savedQueries as q (q.id)}
				<div class="flex items-center justify-between gap-3 px-4 py-3 text-sm">
					<div class="min-w-0 flex-1 space-y-0.5">
						<div class="font-medium">{q.name}</div>
						{#if q.searchQuery}
							<code class="block truncate font-mono text-xs text-muted-foreground">
								{q.searchQuery}
							</code>
						{/if}
					</div>
					<div class="flex shrink-0 items-center gap-1">
						{#if q.shareToken && q.shareRss}
							<Button
								variant="ghost"
								size="icon-sm"
								onclick={() => copyQueryUrl(q.id, q.shareToken!)}
								title={t.common.copy}
							>
								{#if copiedQueryId === q.id}
									<Check class="size-4 text-foreground" />
								{:else}
									<Copy class="size-4 text-muted-foreground" />
								{/if}
							</Button>
						{/if}
						<Button
							variant="ghost"
							size="icon-sm"
							onclick={() => deleteQuery(q.id)}
							title={t.common.delete}
						>
							<Trash2 class="size-4 text-muted-foreground" />
						</Button>
					</div>
				</div>
			{/each}
		{/if}
	</SettingSection>
</div>
