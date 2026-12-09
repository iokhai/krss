<script lang="ts">
	import SettingSection from '#lib/components/settings/SettingSection.svelte';
	import { getMessages } from '#lib/i18n';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = $derived(getMessages(data.locale));

	const maxDayCount = $derived(
		Math.max(1, ...data.stats.entriesPerDay.map((d) => d.count))
	);
	const hourMap = $derived(new Map(data.stats.entriesByHour.map((h) => [h.hour, h.count])));
	const maxHourCount = $derived(
		Math.max(1, ...data.stats.entriesByHour.map((h) => h.count))
	);
</script>

<svelte:head>
	<title>{t.stats.title} | {data.instanceTitle}</title>
</svelte:head>

<div class="space-y-6">
	<h1 class="text-lg font-semibold tracking-tight">{t.stats.title}</h1>

	<div class="grid grid-cols-2 gap-3 sm:grid-cols-5">
		<div class="rounded-lg border border-border bg-card p-3.5">
			<div class="text-xs text-muted-foreground">{t.stats.feeds}</div>
			<div class="mt-1 text-xl font-semibold tabular-nums">{data.stats.totals.feeds}</div>
		</div>
		<div class="rounded-lg border border-border bg-card p-3.5">
			<div class="text-xs text-muted-foreground">{t.stats.entries}</div>
			<div class="mt-1 text-xl font-semibold tabular-nums">{data.stats.totals.entries}</div>
		</div>
		<div class="rounded-lg border border-border bg-card p-3.5">
			<div class="text-xs text-muted-foreground">{t.stats.unread}</div>
			<div class="mt-1 text-xl font-semibold tabular-nums">{data.stats.totals.unreadEntries}</div>
		</div>
		<div class="rounded-lg border border-border bg-card p-3.5">
			<div class="text-xs text-muted-foreground">{t.stats.favorites}</div>
			<div class="mt-1 text-xl font-semibold tabular-nums">
				{data.stats.totals.favoriteEntries}
			</div>
		</div>
		<div class="rounded-lg border border-border bg-card p-3.5">
			<div class="text-xs text-muted-foreground">{t.stats.errors}</div>
			<div class="mt-1 text-xl font-semibold tabular-nums">{data.stats.totals.errorFeeds}</div>
		</div>
	</div>

	<div class="grid gap-4 md:grid-cols-2">
		<SettingSection title={t.stats.last30Days}>
			<div class="flex h-36 items-end gap-1 p-4">
				{#each data.stats.entriesPerDay as item (item.day)}
					<div
						class="flex-1 rounded-t-xs bg-primary/80 transition-opacity hover:opacity-100"
						style="height: {Math.max(4, Math.round((item.count / maxDayCount) * 100))}%"
						title="{item.day}: {item.count}"
					></div>
				{/each}
			</div>
		</SettingSection>

		<SettingSection title={t.stats.byHour}>
			<div class="flex h-36 items-end gap-1 p-4">
				{#each Array.from({ length: 24 }, (_, h) => h) as hour (hour)}
					{@const count = hourMap.get(hour) ?? 0}
					<div
						class="flex-1 rounded-t-xs bg-primary/70"
						style="height: {Math.max(2, Math.round((count / maxHourCount) * 100))}%"
						title="{String(hour).padStart(2, '0')}:00 — {count}"
					></div>
				{/each}
			</div>
		</SettingSection>
	</div>

	{#if data.stats.topFeeds.length > 0}
		<SettingSection title={t.stats.topFeeds}>
			{#each data.stats.topFeeds as feed (feed.id)}
				<a
					href="/subscriptions/feeds/{feed.id}"
					class="flex items-center justify-between gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-muted/30"
				>
					<span class="truncate font-medium">{feed.name}</span>
					<span class="shrink-0 text-xs tabular-nums text-muted-foreground">
						{feed.unreadEntries} / {feed.totalEntries}
					</span>
				</a>
			{/each}
		</SettingSection>
	{/if}

	{#if data.stats.errorFeeds.length > 0}
		<SettingSection title={t.stats.errorFeeds}>
			{#each data.stats.errorFeeds as feed (feed.id)}
				<a
					href="/subscriptions/feeds/{feed.id}"
					class="block px-4 py-2.5 text-sm transition-colors hover:bg-muted/30"
				>
					<div class="font-medium">{feed.name}</div>
					<div class="truncate text-xs text-destructive">{feed.lastError}</div>
				</a>
			{/each}
		</SettingSection>
	{/if}
</div>
