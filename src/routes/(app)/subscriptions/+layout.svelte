<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import {
		AlertCircle,
		ArrowLeft,
		ArrowUpDown,
		Folder,
		FolderCog,
		PauseCircle,
		Plus,
		Rss
	} from '@lucide/svelte';
	import AddFeedDialog from '#lib/components/subscriptions/AddFeedDialog.svelte';
	import { formatCategoryName } from '#lib/components/subscriptions/labels';
	import { Button } from '#lib/components/ui/button';
	import { getMessages } from '#lib/i18n';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const t = $derived(getMessages(data.locale));

	let addDialogOpen = $state(false);

	const errorCount = $derived(data.feeds.filter((f) => Boolean(f.errorSince)).length);
	const mutedCount = $derived(data.feeds.filter((f) => f.muted).length);

	const feedCountByCategory = $derived.by(() => {
		const map = new Map<number, number>();
		for (const f of data.feeds) {
			if (f.categoryId) {
				map.set(f.categoryId, (map.get(f.categoryId) ?? 0) + 1);
			}
		}
		return map;
	});

	const currentCategoryParam = $derived(page.url.searchParams.get('category'));
	const currentStatusParam = $derived(page.url.searchParams.get('status'));
	const isFeedsIndex = $derived(page.url.pathname === '/subscriptions');

	const defaultCategoryIdForDialog = $derived(
		currentCategoryParam && /^\d+$/.test(currentCategoryParam) ? Number(currentCategoryParam) : null
	);

	function handleKeydown(ev: KeyboardEvent) {
		if (ev.key !== 'Escape' || ev.defaultPrevented) return;
		const target = ev.target as HTMLElement | null;
		if (
			target &&
			(target.tagName === 'INPUT' ||
				target.tagName === 'TEXTAREA' ||
				target.tagName === 'SELECT' ||
				target.isContentEditable)
		) {
			return;
		}
		if (document.querySelector('[role="dialog"]')) return;
		void goto('/');
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="flex min-h-screen flex-col bg-background text-foreground md:h-screen md:flex-row md:overflow-hidden">
	<!-- Mobile Header & Nav -->
	<header class="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur-xs md:hidden">
		<div class="flex h-12 items-center justify-between gap-2 px-3">
			<a
				href="/"
				class="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
			>
				<ArrowLeft class="size-4" />
				<span>{t.common.backToReader}</span>
			</a>
			<Button size="sm" class="h-7 gap-1 text-xs" onclick={() => (addDialogOpen = true)}>
				<Plus class="size-3.5" />
				<span>{t.subscriptions.addFeed}</span>
			</Button>
		</div>
		<nav aria-label={t.subscriptions.title} class="flex gap-1 overflow-x-auto px-3 pb-2">
			<a
				href="/subscriptions"
				class="shrink-0 rounded-md px-2.5 py-1 text-xs font-medium {isFeedsIndex &&
				!currentCategoryParam &&
				!currentStatusParam
					? 'bg-secondary text-foreground'
					: 'text-muted-foreground'}"
			>
				{t.subscriptions.allFeeds} ({data.feeds.length})
			</a>
			{#if errorCount > 0}
				<a
					href="/subscriptions?status=error"
					class="shrink-0 rounded-md px-2.5 py-1 text-xs font-medium {isFeedsIndex &&
					currentStatusParam === 'error'
						? 'bg-secondary text-foreground'
						: 'text-destructive'}"
				>
					{t.subscriptions.errorFeeds} ({errorCount})
				</a>
			{/if}
			<a
				href="/subscriptions/categories"
				class="shrink-0 rounded-md px-2.5 py-1 text-xs font-medium {page.url.pathname ===
				'/subscriptions/categories'
					? 'bg-secondary text-foreground'
					: 'text-muted-foreground'}"
			>
				{t.subscriptions.categories}
			</a>
			<a
				href="/subscriptions/import-export"
				class="shrink-0 rounded-md px-2.5 py-1 text-xs font-medium {page.url.pathname ===
				'/subscriptions/import-export'
					? 'bg-secondary text-foreground'
					: 'text-muted-foreground'}"
			>
				{t.subscriptions.importExport}
			</a>
		</nav>
	</header>

	<!-- Desktop Left Navigation Sidebar -->
	<aside class="hidden w-56 shrink-0 flex-col border-r border-border bg-sidebar md:flex">
		<div class="flex h-12 items-center border-b border-sidebar-border px-3">
			<a
				href="/"
				class="inline-flex items-center gap-2 rounded-md px-2 py-1 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
			>
				<ArrowLeft class="size-4" />
				<span>{t.common.backToReader}</span>
			</a>
		</div>

		<div class="p-3 pb-1">
			<Button size="sm" class="w-full justify-center gap-1.5" onclick={() => (addDialogOpen = true)}>
				<Plus class="size-4" />
				<span>{t.subscriptions.addFeed}</span>
			</Button>
		</div>

		<nav aria-label={t.subscriptions.title} class="flex-1 space-y-5 overflow-y-auto px-3 py-3">
			<!-- Feeds filter views -->
			<div class="space-y-0.5">
				<div class="px-2 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
					{t.subscriptions.groupFeeds}
				</div>
				<a
					href="/subscriptions"
					aria-current={isFeedsIndex && !currentCategoryParam && !currentStatusParam
						? 'page'
						: undefined}
					class="flex items-center justify-between rounded-md px-2 py-1.5 text-[13px] transition-colors {isFeedsIndex &&
					!currentCategoryParam &&
					!currentStatusParam
						? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
						: 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground'}"
				>
					<span class="flex items-center gap-2.5 truncate">
						<Rss class="size-4 shrink-0" />
						<span class="truncate">{t.subscriptions.allFeeds}</span>
					</span>
					<span class="text-xs tabular-nums text-muted-foreground">{data.feeds.length}</span>
				</a>

				<a
					href="/subscriptions?status=error"
					aria-current={isFeedsIndex && currentStatusParam === 'error' ? 'page' : undefined}
					class="flex items-center justify-between rounded-md px-2 py-1.5 text-[13px] transition-colors {isFeedsIndex &&
					currentStatusParam === 'error'
						? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
						: 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground'}"
				>
					<span class="flex items-center gap-2.5 truncate">
						<AlertCircle class="size-4 shrink-0 {errorCount > 0 ? 'text-destructive' : ''}" />
						<span class="truncate">{t.subscriptions.errorFeeds}</span>
					</span>
					{#if errorCount > 0}
						<span class="text-xs font-medium tabular-nums text-destructive">{errorCount}</span>
					{/if}
				</a>

				<a
					href="/subscriptions?status=muted"
					aria-current={isFeedsIndex && currentStatusParam === 'muted' ? 'page' : undefined}
					class="flex items-center justify-between rounded-md px-2 py-1.5 text-[13px] transition-colors {isFeedsIndex &&
					currentStatusParam === 'muted'
						? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
						: 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground'}"
				>
					<span class="flex items-center gap-2.5 truncate">
						<PauseCircle class="size-4 shrink-0" />
						<span class="truncate">{t.subscriptions.mutedFeeds}</span>
					</span>
					{#if mutedCount > 0}
						<span class="text-xs tabular-nums text-muted-foreground">{mutedCount}</span>
					{/if}
				</a>
			</div>

			<!-- Categories -->
			<div class="space-y-0.5">
				<div class="px-2 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
					{t.subscriptions.groupCategories}
				</div>
				{#each data.categories as cat (cat.id)}
					{@const active = isFeedsIndex && currentCategoryParam === String(cat.id)}
					{@const count = feedCountByCategory.get(cat.id) ?? 0}
					<a
						href="/subscriptions?category={cat.id}"
						aria-current={active ? 'page' : undefined}
						class="flex items-center justify-between rounded-md px-2 py-1.5 text-[13px] transition-colors {active
							? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
							: 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground'}"
					>
						<span class="flex items-center gap-2.5 truncate">
							<Folder class="size-4 shrink-0" />
							<span class="truncate">{formatCategoryName(cat.name, t)}</span>
						</span>
						<span class="text-xs tabular-nums text-muted-foreground">{count}</span>
					</a>
				{/each}
			</div>

			<!-- Tools -->
			<div class="space-y-0.5">
				<div class="px-2 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
					{t.subscriptions.groupTools}
				</div>
				<a
					href="/subscriptions/categories"
					aria-current={page.url.pathname === '/subscriptions/categories' ? 'page' : undefined}
					class="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] transition-colors {page
						.url.pathname === '/subscriptions/categories'
						? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
						: 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground'}"
				>
					<FolderCog class="size-4 shrink-0" />
					<span class="truncate">{t.subscriptions.categories}</span>
				</a>
				<a
					href="/subscriptions/import-export"
					aria-current={page.url.pathname === '/subscriptions/import-export' ? 'page' : undefined}
					class="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] transition-colors {page
						.url.pathname === '/subscriptions/import-export'
						? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
						: 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground'}"
				>
					<ArrowUpDown class="size-4 shrink-0" />
					<span class="truncate">{t.subscriptions.importExport}</span>
				</a>
			</div>
		</nav>
	</aside>

	<!-- Main Content Area -->
	<main class="flex-1 overflow-y-auto">
		<div class="mx-auto max-w-3xl px-4 py-6 md:px-8 md:py-8">
			{@render children()}
		</div>
	</main>
</div>

<AddFeedDialog
	bind:open={addDialogOpen}
	categories={data.categories}
	defaultCategoryId={defaultCategoryIdForDialog}
	locale={data.locale}
/>
