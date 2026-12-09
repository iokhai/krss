<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { AlertCircle, ArrowLeft, ExternalLink, RefreshCw, Rss, Trash2, Upload } from '@lucide/svelte';
	import SettingRow from '#lib/components/settings/SettingRow.svelte';
	import SettingSection from '#lib/components/settings/SettingSection.svelte';
	import {
		formatCategoryName,
		getFeedKindLabel,
		getFeedVisibilityLabel
	} from '#lib/components/subscriptions/labels';
	import { Badge } from '#lib/components/ui/badge';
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
	import { Switch } from '#lib/components/ui/switch';
	import { getMessages } from '#lib/i18n';
	import {
		FEED_KINDS,
		FEED_VISIBILITIES,
		type FeedKind,
		type FeedVisibility
	} from '#lib/shared/types';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = $derived(getMessages(data.locale));

	let name = $state('');
	let url = $state('');
	let categoryId = $state('');
	let visibility = $state<FeedVisibility>('main_stream');
	let kind = $state<FeedKind>('rss');
	let ttlSeconds = $state(0);
	let muted = $state(false);
	let pathEntries = $state('');
	let httpAuth = $state('');
	let proxyUrl = $state('');
	let scraperItem = $state('');
	let scraperTitle = $state('');
	let scraperContent = $state('');
	let scraperUri = $state('');
	let scraperJsonXpath = $state('');

	let saving = $state(false);
	let saved = $state(false);
	let refreshing = $state(false);
	let uploadingIcon = $state(false);
	let errorMsg = $state('');
	let deleteDialogOpen = $state(false);

	const needsScraperConfig = $derived(
		kind !== 'rss' && kind !== 'rss_forced' && kind !== 'json_feed'
	);

	$effect(() => {
		const f = data.feed;
		name = f.name;
		url = f.url;
		categoryId = f.categoryId ? String(f.categoryId) : '';
		visibility = f.visibility;
		kind = f.kind;
		ttlSeconds = f.ttlSeconds;
		muted = f.muted;
		pathEntries = f.pathEntries ?? '';
		httpAuth = '';
		proxyUrl = f.httpConfig?.proxyUrl ?? '';
		scraperItem = f.scraperConfig?.item ?? '';
		scraperTitle = f.scraperConfig?.itemTitle ?? '';
		scraperContent = f.scraperConfig?.itemContent ?? '';
		scraperUri = f.scraperConfig?.itemUri ?? '';
		scraperJsonXpath = f.scraperConfig?.jsonFromHtmlXpath ?? '';
	});

	async function toggleMuted(next: boolean) {
		muted = next;
		await fetch(`/api/v1/feeds/${data.feed.id}`, {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ muted: next })
		});
		await invalidateAll();
	}

	async function refreshNow() {
		refreshing = true;
		errorMsg = '';
		try {
			await fetch(`/api/v1/feeds/${data.feed.id}`, { method: 'POST' });
			await invalidateAll();
		} finally {
			refreshing = false;
		}
	}

	async function saveFeed(ev: SubmitEvent) {
		ev.preventDefault();
		saving = true;
		saved = false;
		errorMsg = '';
		try {
			const payload: Record<string, unknown> = {
				name: name.trim(),
				url: url.trim(),
				categoryId: categoryId ? Number(categoryId) : null,
				visibility,
				kind,
				ttlSeconds: Number(ttlSeconds) || 0,
				muted,
				pathEntries: pathEntries.trim() || null,
				httpConfig: {
					...data.feed.httpConfig,
					proxyUrl: proxyUrl.trim() || undefined
				},
				scraperConfig: needsScraperConfig
					? {
							...data.feed.scraperConfig,
							item: scraperItem.trim() || undefined,
							itemTitle: scraperTitle.trim() || undefined,
							itemContent: scraperContent.trim() || undefined,
							itemUri: scraperUri.trim() || undefined,
							jsonFromHtmlXpath: scraperJsonXpath.trim() || undefined
						}
					: {}
			};

			if (httpAuth.trim()) {
				payload.httpAuth = httpAuth.trim();
			}

			const res = await fetch(`/api/v1/feeds/${data.feed.id}`, {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(payload)
			});
			if (!res.ok) {
				const b = await res.json().catch(() => ({}));
				errorMsg = b.error ?? 'Failed';
				return;
			}
			saved = true;
			httpAuth = '';
			await invalidateAll();
		} finally {
			saving = false;
		}
	}

	async function uploadFavicon(ev: Event) {
		const input = ev.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		uploadingIcon = true;
		errorMsg = '';
		try {
			const form = new FormData();
			form.append('favicon', file);
			const res = await fetch(`/api/v1/feeds/${data.feed.id}`, { method: 'POST', body: form });
			if (!res.ok) {
				const b = await res.json().catch(() => ({}));
				errorMsg = b.error ?? 'Upload failed';
				return;
			}
			await invalidateAll();
		} finally {
			uploadingIcon = false;
			input.value = '';
		}
	}

	async function clearFavicon() {
		await fetch(`/api/v1/feeds/${data.feed.id}`, {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ clearCustomFavicon: true })
		});
		await invalidateAll();
	}

	async function confirmDelete() {
		const res = await fetch(`/api/v1/feeds/${data.feed.id}`, { method: 'DELETE' });
		if (res.ok) {
			deleteDialogOpen = false;
			await goto('/subscriptions', { invalidateAll: true });
		}
	}

	function formatDate(d: Date | string | null): string {
		if (!d) return t.subscriptions.neverFetched;
		return new Date(d).toLocaleString(data.locale);
	}
</script>

<svelte:head>
	<title>{data.feed.name} | {t.subscriptions.title} | {data.instanceTitle}</title>
</svelte:head>

<div class="space-y-6">
	<!-- Breadcrumb Header -->
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex min-w-0 items-center gap-2">
			<Button
				variant="ghost"
				size="icon-sm"
				href="/subscriptions"
				title={t.subscriptions.allFeeds}
				aria-label={t.subscriptions.allFeeds}
			>
				<ArrowLeft class="size-4" />
			</Button>
			<div class="flex min-w-0 items-center gap-2 text-sm">
				<a href="/subscriptions" class="shrink-0 text-muted-foreground hover:text-foreground">
					{t.subscriptions.allFeeds}
				</a>
				<span class="text-muted-foreground">/</span>
				<h1 class="truncate font-semibold text-foreground">{data.feed.name}</h1>
			</div>
		</div>

		<div class="flex items-center gap-3">
			<Button
				variant="outline"
				size="sm"
				class="h-8 gap-1.5 text-xs"
				disabled={refreshing}
				onclick={refreshNow}
			>
				<RefreshCw class="size-3.5 {refreshing ? 'motion-safe:animate-spin' : ''}" />
				<span>{t.common.refresh}</span>
			</Button>

			<label class="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
				<span>{t.subscriptions.muted}</span>
				<Switch checked={muted} onCheckedChange={toggleMuted} aria-label={t.subscriptions.muted} />
			</label>
		</div>
	</div>

	<!-- Error banner if feed is failing -->
	{#if data.feed.errorSince}
		<div class="flex items-start gap-2.5 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
			<AlertCircle class="mt-0.5 size-4 shrink-0" />
			<div class="min-w-0 flex-1">
				<div class="font-medium">{data.feed.lastError || t.stats.errors}</div>
			</div>
		</div>
	{/if}

	<!-- Compact status bar -->
	<div class="flex flex-wrap items-center gap-x-5 gap-y-1 px-1 text-xs text-muted-foreground">
		<span>{t.subscriptions.articlesCount}: {data.feed.entryCount}</span>
		<span>{t.subscriptions.lastFetched}: {formatDate(data.feed.lastFetchedAt)}</span>
		{#if data.feed.website}
			<a
				href={data.feed.website}
				target="_blank"
				rel="noopener noreferrer"
				class="inline-flex items-center gap-1 hover:text-foreground"
			>
				<span>{t.reader.openOriginal}</span>
				<ExternalLink class="size-3" />
			</a>
		{/if}
	</div>

	<form onsubmit={saveFeed} class="space-y-6">
		<SettingSection title={t.subscriptions.basicSection}>
			<SettingRow label={t.subscriptions.feedName} forId="feed-name">
				<Input id="feed-name" required bind:value={name} class="h-8 w-64" />
			</SettingRow>

			<SettingRow label={t.subscriptions.feedUrl} forId="feed-url">
				<Input id="feed-url" type="url" required bind:value={url} class="h-8 w-64 font-mono text-xs" />
			</SettingRow>

			<SettingRow label={t.subscriptions.category} forId="feed-cat">
				<select
					id="feed-cat"
					bind:value={categoryId}
					class="h-8 w-48 rounded-md border border-input bg-background px-2.5 text-sm"
				>
					{#each data.categories as cat (cat.id)}
						<option value={String(cat.id)}>{formatCategoryName(cat.name, t)}</option>
					{/each}
				</select>
			</SettingRow>

			<SettingRow label={t.subscriptions.visibility} forId="feed-vis">
				<select
					id="feed-vis"
					bind:value={visibility}
					class="h-8 w-48 rounded-md border border-input bg-background px-2.5 text-sm"
				>
					{#each FEED_VISIBILITIES as vis (vis)}
						<option value={vis}>{getFeedVisibilityLabel(vis, t)}</option>
					{/each}
				</select>
			</SettingRow>

			<SettingRow label={t.subscriptions.customFavicon}>
				<div class="flex items-center gap-2">
					{#if data.feed.customFaviconHash || data.feed.faviconHash}
						<img
							src="/api/favicons/{data.feed.customFaviconHash ?? data.feed.faviconHash}"
							alt=""
							class="size-5 rounded-xs border border-border object-contain p-0.5"
						/>
					{:else}
						<Rss class="size-4 text-muted-foreground" />
					{/if}
					<label
						class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-2.5 text-xs font-medium hover:bg-muted"
					>
						<Upload class="size-3.5" />
						<span>{uploadingIcon ? t.common.loading : t.subscriptions.uploadFavicon}</span>
						<input type="file" accept="image/*" class="hidden" onchange={uploadFavicon} />
					</label>
					{#if data.feed.customFaviconHash}
						<Button type="button" variant="ghost" size="sm" class="h-8 text-xs" onclick={clearFavicon}>
							{t.subscriptions.clearFavicon}
						</Button>
					{/if}
				</div>
			</SettingRow>
		</SettingSection>

		<SettingSection title={t.subscriptions.fetchSection}>
			<SettingRow label={t.subscriptions.ttl} forId="feed-ttl">
				<select
					id="feed-ttl"
					value={String(ttlSeconds)}
					onchange={(e) => (ttlSeconds = Number(e.currentTarget.value))}
					class="h-8 w-48 rounded-md border border-input bg-background px-2.5 text-sm"
				>
					<option value="0">{t.subscriptions.ttlDefault}</option>
					<option value="900">{t.settings.interval15m}</option>
					<option value="1800">{t.settings.interval30m}</option>
					<option value="3600">{t.settings.interval1h}</option>
					<option value="10800">{t.settings.interval3h}</option>
					<option value="21600">{t.settings.interval6h}</option>
					<option value="43200">{t.settings.interval12h}</option>
					<option value="86400">{t.settings.interval24h}</option>
				</select>
			</SettingRow>

			<SettingRow label={t.subscriptions.feedKind} forId="feed-kind">
				<select
					id="feed-kind"
					bind:value={kind}
					class="h-8 w-48 rounded-md border border-input bg-background px-2.5 text-sm"
				>
					{#each FEED_KINDS as k (k)}
						<option value={k}>{getFeedKindLabel(k, t)}</option>
					{/each}
				</select>
			</SettingRow>

			<SettingRow label={t.subscriptions.pathEntries} forId="feed-path">
				<Input
					id="feed-path"
					placeholder="article, //main"
					bind:value={pathEntries}
					class="h-8 w-64 font-mono text-xs"
				/>
			</SettingRow>

			{#if needsScraperConfig}
				<div class="grid gap-3 px-4 py-3 sm:grid-cols-2">
					{#if kind === 'html_xpath_json_dotnotation'}
						<div class="space-y-1 sm:col-span-2">
							<Label class="text-xs">JSON XPath</Label>
							<Input
								class="h-8 font-mono text-xs"
								placeholder='//script[@id="__NEXT_DATA__"]'
								bind:value={scraperJsonXpath}
							/>
						</div>
					{/if}
					<div class="space-y-1">
						<Label class="text-xs">Item</Label>
						<Input class="h-8 font-mono text-xs" placeholder="//article or items" bind:value={scraperItem} />
					</div>
					<div class="space-y-1">
						<Label class="text-xs">Title</Label>
						<Input class="h-8 font-mono text-xs" placeholder=".//h2 or title" bind:value={scraperTitle} />
					</div>
					<div class="space-y-1">
						<Label class="text-xs">Link</Label>
						<Input class="h-8 font-mono text-xs" placeholder=".//a/@href or url" bind:value={scraperUri} />
					</div>
					<div class="space-y-1">
						<Label class="text-xs">Content</Label>
						<Input class="h-8 font-mono text-xs" placeholder=".//p or content" bind:value={scraperContent} />
					</div>
				</div>
			{/if}
		</SettingSection>

		<SettingSection title={t.subscriptions.networkSection}>
			<SettingRow label={t.subscriptions.httpAuth} forId="feed-auth">
				<div class="flex items-center gap-2">
					{#if data.feed.hasHttpAuth}
						<Badge variant="secondary" class="text-[11px]">{t.settings.apiPasswordConfigured}</Badge>
					{/if}
					<Input
						id="feed-auth"
						type="password"
						autocomplete="off"
						placeholder={data.feed.hasHttpAuth ? t.settings.secretConfigured : 'user:pass'}
						bind:value={httpAuth}
						class="h-8 w-52"
					/>
				</div>
			</SettingRow>

			<SettingRow label={t.subscriptions.proxyUrl} forId="feed-proxy">
				<Input
					id="feed-proxy"
					placeholder="http://127.0.0.1:7890"
					bind:value={proxyUrl}
					class="h-8 w-64 font-mono text-xs"
				/>
			</SettingRow>
		</SettingSection>

		{#if errorMsg}
			<p class="text-sm text-destructive">{errorMsg}</p>
		{/if}

		<div class="flex items-center justify-between gap-3 pt-1">
			<div class="flex items-center gap-3">
				<Button type="submit" size="sm" disabled={saving}>{t.common.save}</Button>
				{#if saved}
					<span class="text-xs text-muted-foreground">{t.common.saved}</span>
				{/if}
			</div>

			<Button
				type="button"
				variant="outline"
				size="sm"
				class="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
				onclick={() => (deleteDialogOpen = true)}
			>
				<Trash2 class="size-3.5" />
				<span>{t.subscriptions.deleteFeed}</span>
			</Button>
		</div>
	</form>
</div>

<Dialog bind:open={deleteDialogOpen}>
	<DialogContent class="sm:max-w-sm">
		<DialogHeader>
			<DialogTitle>{t.subscriptions.deleteFeed}: {data.feed.name}</DialogTitle>
		</DialogHeader>
		<p class="text-sm text-muted-foreground">{t.subscriptions.confirmDeleteFeed}</p>
		<DialogFooter>
			<Button type="button" variant="outline" size="sm" onclick={() => (deleteDialogOpen = false)}>
				{t.common.cancel}
			</Button>
			<Button type="button" variant="destructive" size="sm" onclick={confirmDelete}>
				{t.common.delete}
			</Button>
		</DialogFooter>
	</DialogContent>
</Dialog>
