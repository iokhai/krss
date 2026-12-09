<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { ChevronRight, RefreshCw, Rss, Search } from '@lucide/svelte';
	import SettingSection from '#lib/components/settings/SettingSection.svelte';
	import { formatCategoryName } from '#lib/components/subscriptions/labels';
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { getMessages } from '#lib/i18n';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = $derived(getMessages(data.locale));

	let searchQuery = $state('');
	let refreshingId = $state<number | null>(null);
	let refreshingAll = $state(false);
	let refreshProgress = $state<{ completed: number; total: number } | null>(null);

	$effect(() => {
		const es = new EventSource('/api/events');
		es.onmessage = (ev) => {
			try {
				const msg = JSON.parse(ev.data);
				if (msg.type === 'connected') {
					const status = msg.refresh;
					if (status?.running) {
						refreshingAll = true;
						refreshProgress = { completed: status.completed ?? 0, total: status.total ?? 0 };
					} else if (refreshingAll) {
						refreshingAll = false;
						refreshProgress = null;
						void invalidateAll();
					}
				} else if (msg.type === 'refresh_start') {
					refreshingAll = true;
					refreshProgress = { completed: 0, total: msg.total ?? 0 };
				} else if (msg.type === 'refresh_progress') {
					refreshingAll = true;
					if (typeof msg.total === 'number' && msg.total > 0) {
						refreshProgress = { completed: msg.completed ?? 0, total: msg.total };
					}
				} else if (msg.type === 'refresh_done') {
					refreshingAll = false;
					refreshProgress = null;
					void invalidateAll();
				}
			} catch {
				// ignore malformed event
			}
		};
		return () => es.close();
	});

	const categoryParam = $derived(page.url.searchParams.get('category'));
	const statusParam = $derived(page.url.searchParams.get('status'));

	const categoryMap = $derived(
		new Map(data.categories.map((c) => [c.id, formatCategoryName(c.name, t)]))
	);

	const activeCategoryId = $derived(
		categoryParam && /^\d+$/.test(categoryParam) ? Number(categoryParam) : null
	);

	const heading = $derived.by(() => {
		if (activeCategoryId !== null) {
			return categoryMap.get(activeCategoryId) ?? t.subscriptions.allFeeds;
		}
		if (statusParam === 'error') return t.subscriptions.errorFeeds;
		if (statusParam === 'muted') return t.subscriptions.mutedFeeds;
		return t.subscriptions.allFeeds;
	});

	const filteredFeeds = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		return data.feeds.filter((f) => {
			if (activeCategoryId !== null && f.categoryId !== activeCategoryId) return false;
			if (statusParam === 'error' && !f.errorSince) return false;
			if (statusParam === 'muted' && !f.muted) return false;
			if (q) {
				const hitName = f.name.toLowerCase().includes(q);
				const hitUrl = f.url.toLowerCase().includes(q);
				if (!hitName && !hitUrl) return false;
			}
			return true;
		});
	});

	async function refreshOne(id: number) {
		refreshingId = id;
		try {
			await fetch(`/api/v1/feeds/${id}`, { method: 'POST' });
			await invalidateAll();
		} finally {
			refreshingId = null;
		}
	}

	async function refreshAll() {
		if (refreshingAll) return;
		refreshingAll = true;
		try {
			const payload = activeCategoryId !== null ? { categoryId: activeCategoryId } : {};
			const res = await fetch('/api/v1/feeds/refresh', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(payload)
			});
			if (!res.ok) {
				refreshingAll = false;
				refreshProgress = null;
				return;
			}
			const result = await res.json().catch(() => null);
			if (!result?.running) {
				refreshingAll = false;
				refreshProgress = null;
				return;
			}
			refreshProgress = { completed: result.completed ?? 0, total: result.total ?? 0 };
		} catch {
			refreshingAll = false;
			refreshProgress = null;
		}
	}
</script>

<svelte:head>
	<title>{heading} | {t.subscriptions.title} | {data.instanceTitle}</title>
</svelte:head>

<div class="space-y-5">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex items-center gap-2">
			<h1 class="text-lg font-semibold tracking-tight">{heading}</h1>
			<span class="text-xs tabular-nums text-muted-foreground">{filteredFeeds.length}</span>
		</div>

		<div class="flex items-center gap-2">
			<div class="relative">
				<Search
					class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
				/>
				<Input
					type="search"
					placeholder={t.subscriptions.searchFeeds}
					bind:value={searchQuery}
					class="h-8 w-44 pl-8 text-xs sm:w-56"
				/>
			</div>

			<Button
				variant="outline"
				size="sm"
				class="h-8 gap-1.5 text-xs"
				disabled={refreshingAll || filteredFeeds.length === 0}
				onclick={refreshAll}
			>
				<RefreshCw class="size-3.5 {refreshingAll ? 'motion-safe:animate-spin' : ''}" />
				<span class="hidden sm:inline">
					{#if refreshingAll && refreshProgress && refreshProgress.total > 0}
						{refreshProgress.completed}/{refreshProgress.total}
					{:else}
						{t.subscriptions.refreshAll}
					{/if}
				</span>
			</Button>
		</div>
	</div>

	<SettingSection>
		{#if filteredFeeds.length === 0}
			<div class="px-4 py-10 text-center text-sm text-muted-foreground">
				{t.subscriptions.noFeeds}
			</div>
		{:else}
			{#each filteredFeeds as feed (feed.id)}
				{@const catName = feed.categoryId ? categoryMap.get(feed.categoryId) : null}
				<div
					class="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/30"
				>
					<a href="/subscriptions/feeds/{feed.id}" class="flex min-w-0 flex-1 items-center gap-3">
						{#if feed.customFaviconHash || feed.faviconHash}
							<img
								src="/api/favicons/{feed.customFaviconHash ?? feed.faviconHash}"
								alt=""
								class="size-4 shrink-0 rounded-xs object-contain"
							/>
						{:else}
							<Rss class="size-4 shrink-0 text-muted-foreground" />
						{/if}

						<div class="min-w-0 flex-1">
							<div class="flex items-center gap-2">
								<span class="truncate text-sm font-medium text-foreground {feed.muted ? 'opacity-50' : ''}">
									{feed.name}
								</span>
								{#if feed.errorSince}
									<Badge variant="destructive" class="shrink-0 text-[10px]" title={feed.lastError ?? ''}>
										{t.stats.errors}
									</Badge>
								{/if}
								{#if feed.muted}
									<Badge variant="outline" class="shrink-0 text-[10px]">
										{t.subscriptions.muted}
									</Badge>
								{/if}
							</div>
							<div class="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
								<span class="truncate">{feed.url}</span>
								{#if activeCategoryId === null && catName}
									<span class="shrink-0">· {catName}</span>
								{/if}
							</div>
						</div>
					</a>

					<div class="flex shrink-0 items-center gap-1.5">
						<span class="hidden pr-1 text-xs tabular-nums text-muted-foreground sm:inline">
							{feed.entryCount}
						</span>
						<Button
							variant="ghost"
							size="icon-sm"
							disabled={refreshingId === feed.id}
							onclick={() => refreshOne(feed.id)}
							title={t.common.refresh}
						>
							<RefreshCw class="size-3.5 {refreshingId === feed.id ? 'motion-safe:animate-spin' : ''}" />
						</Button>
						<a
							href="/subscriptions/feeds/{feed.id}"
							class="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
							aria-label={feed.name}
						>
							<ChevronRight class="size-4" />
						</a>
					</div>
				</div>
			{/each}
		{/if}
	</SettingSection>
</div>
