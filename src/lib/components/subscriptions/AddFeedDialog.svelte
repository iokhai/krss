<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { ChevronDown, ChevronRight } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button';
	import {
		Dialog,
		DialogContent,
		DialogFooter,
		DialogHeader,
		DialogTitle
	} from '#lib/components/ui/dialog';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { getMessages } from '#lib/i18n';
	import type { Locale } from '#lib/shared/config';
	import {
		FEED_KINDS,
		FEED_VISIBILITIES,
		type FeedKind,
		type FeedVisibility
	} from '#lib/shared/types';
	import { formatCategoryName, getFeedKindLabel, getFeedVisibilityLabel } from './labels';

	interface CategoryItem {
		id: number;
		name: string;
	}

	interface Props {
		open: boolean;
		categories: CategoryItem[];
		defaultCategoryId?: number | null;
		locale: Locale;
	}

	let { open = $bindable(false), categories, defaultCategoryId = null, locale }: Props = $props();
	const t = $derived(getMessages(locale));

	let feedUrl = $state('');
	let feedName = $state('');
	let feedCatId = $state('');
	let showAdvanced = $state(false);
	let feedKind = $state<FeedKind>('rss');
	let feedVisibility = $state<FeedVisibility>('main_stream');
	let feedPathEntries = $state('');
	let feedHttpAuth = $state('');
	let feedProxyUrl = $state('');
	let scraperItem = $state('');
	let scraperTitle = $state('');
	let scraperContent = $state('');
	let scraperUri = $state('');
	let scraperJsonXpath = $state('');
	let errorMsg = $state('');
	let submitting = $state(false);

	const needsScraperConfig = $derived(
		feedKind !== 'rss' && feedKind !== 'rss_forced' && feedKind !== 'json_feed'
	);

	$effect(() => {
		if (open) {
			if (defaultCategoryId && categories.some((c) => c.id === defaultCategoryId)) {
				feedCatId = String(defaultCategoryId);
			} else if (!feedCatId && categories[0]) {
				feedCatId = String(categories[0].id);
			}
		}
	});

	function resetForm() {
		feedUrl = '';
		feedName = '';
		showAdvanced = false;
		feedKind = 'rss';
		feedVisibility = 'main_stream';
		feedPathEntries = '';
		feedHttpAuth = '';
		feedProxyUrl = '';
		scraperItem = '';
		scraperTitle = '';
		scraperContent = '';
		scraperUri = '';
		scraperJsonXpath = '';
		errorMsg = '';
	}

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		errorMsg = '';
		submitting = true;
		try {
			const res = await fetch('/api/v1/feeds', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					url: feedUrl.trim(),
					name: feedName.trim() || undefined,
					categoryId: feedCatId ? Number(feedCatId) : undefined,
					kind: feedKind,
					visibility: feedVisibility,
					pathEntries: feedPathEntries.trim() || undefined,
					httpAuth: feedHttpAuth.trim() || undefined,
					httpConfig: feedProxyUrl.trim() ? { proxyUrl: feedProxyUrl.trim() } : {},
					scraperConfig: needsScraperConfig
						? {
								item: scraperItem.trim() || undefined,
								itemTitle: scraperTitle.trim() || undefined,
								itemContent: scraperContent.trim() || undefined,
								itemUri: scraperUri.trim() || undefined,
								jsonFromHtmlXpath: scraperJsonXpath.trim() || undefined
							}
						: {}
				})
			});
			const body = await res.json().catch(() => ({}));
			if (!res.ok) {
				errorMsg = body.error ?? 'Error';
				return;
			}
			resetForm();
			open = false;
			await invalidateAll();
		} finally {
			submitting = false;
		}
	}
</script>

<Dialog bind:open>
	<DialogContent class="max-h-[85vh] overflow-y-auto sm:max-w-lg">
		<DialogHeader>
			<DialogTitle>{t.subscriptions.addFeed}</DialogTitle>
		</DialogHeader>

		<form onsubmit={handleSubmit} class="space-y-4">
			<div class="space-y-1.5">
				<Label for="dlg-feed-url">{t.subscriptions.feedUrl}</Label>
				<Input
					id="dlg-feed-url"
					type="url"
					required
					placeholder="https://example.com/feed.xml"
					bind:value={feedUrl}
				/>
			</div>

			<div class="grid gap-3 sm:grid-cols-2">
				<div class="space-y-1.5">
					<Label for="dlg-feed-cat">{t.subscriptions.category}</Label>
					<select
						id="dlg-feed-cat"
						bind:value={feedCatId}
						class="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
					>
						{#each categories as cat (cat.id)}
							<option value={String(cat.id)}>{formatCategoryName(cat.name, t)}</option>
						{/each}
					</select>
				</div>

				<div class="space-y-1.5">
					<Label for="dlg-feed-name">{t.subscriptions.feedName}</Label>
					<Input id="dlg-feed-name" bind:value={feedName} />
				</div>
			</div>

			<button
				type="button"
				onclick={() => (showAdvanced = !showAdvanced)}
				class="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
			>
				{#if showAdvanced}
					<ChevronDown class="size-3.5" />
				{:else}
					<ChevronRight class="size-3.5" />
				{/if}
				<span>{t.subscriptions.advancedOptions}</span>
			</button>

			{#if showAdvanced}
				<div class="space-y-3 rounded-md border border-border bg-muted/20 p-3">
					<div class="grid gap-3 sm:grid-cols-2">
						<div class="space-y-1.5">
							<Label for="dlg-feed-kind">{t.subscriptions.feedKind}</Label>
							<select
								id="dlg-feed-kind"
								bind:value={feedKind}
								class="flex h-8 w-full rounded-md border border-input bg-background px-2 text-sm"
							>
								{#each FEED_KINDS as kind (kind)}
									<option value={kind}>{getFeedKindLabel(kind, t)}</option>
								{/each}
							</select>
						</div>

						<div class="space-y-1.5">
							<Label for="dlg-feed-vis">{t.subscriptions.visibility}</Label>
							<select
								id="dlg-feed-vis"
								bind:value={feedVisibility}
								class="flex h-8 w-full rounded-md border border-input bg-background px-2 text-sm"
							>
								{#each FEED_VISIBILITIES as vis (vis)}
									<option value={vis}>{getFeedVisibilityLabel(vis, t)}</option>
								{/each}
							</select>
						</div>
					</div>

					<div class="space-y-1.5">
						<Label for="dlg-path-entries">{t.subscriptions.pathEntries}</Label>
						<Input
							id="dlg-path-entries"
							class="h-8"
							placeholder="article, //main"
							bind:value={feedPathEntries}
						/>
					</div>

					<div class="grid gap-3 sm:grid-cols-2">
						<div class="space-y-1.5">
							<Label for="dlg-http-auth">{t.subscriptions.httpAuth}</Label>
							<Input
								id="dlg-http-auth"
								class="h-8"
								type="password"
								autocomplete="off"
								bind:value={feedHttpAuth}
							/>
						</div>

						<div class="space-y-1.5">
							<Label for="dlg-proxy-url">{t.subscriptions.proxyUrl}</Label>
							<Input
								id="dlg-proxy-url"
								class="h-8"
								placeholder="http://127.0.0.1:7890"
								bind:value={feedProxyUrl}
							/>
						</div>
					</div>

					{#if needsScraperConfig}
						<div class="grid gap-2.5 border-t border-border pt-3 sm:grid-cols-2">
							{#if feedKind === 'html_xpath_json_dotnotation'}
								<div class="space-y-1 sm:col-span-2">
									<Label>JSON XPath</Label>
									<Input
										class="h-8"
										placeholder='//script[@id="__NEXT_DATA__"]'
										bind:value={scraperJsonXpath}
									/>
								</div>
							{/if}
							<div class="space-y-1">
								<Label>Item</Label>
								<Input class="h-8" placeholder="//article or items" bind:value={scraperItem} />
							</div>
							<div class="space-y-1">
								<Label>Title</Label>
								<Input class="h-8" placeholder=".//h2 or title" bind:value={scraperTitle} />
							</div>
							<div class="space-y-1">
								<Label>Link</Label>
								<Input class="h-8" placeholder=".//a/@href or url" bind:value={scraperUri} />
							</div>
							<div class="space-y-1">
								<Label>Content</Label>
								<Input class="h-8" placeholder=".//p or content" bind:value={scraperContent} />
							</div>
						</div>
					{/if}
				</div>
			{/if}

			{#if errorMsg}
				<p class="text-sm text-destructive">{errorMsg}</p>
			{/if}

			<DialogFooter>
				<Button type="button" variant="outline" size="sm" onclick={() => (open = false)}>
					{t.common.cancel}
				</Button>
				<Button type="submit" size="sm" disabled={submitting}>
					{submitting ? t.common.loading : t.common.add}
				</Button>
			</DialogFooter>
		</form>
	</DialogContent>
</Dialog>
