<script lang="ts">
	import { patchPreferences, type PreferencesPatch } from '#lib/client/preferences';
	import SegmentedControl from '#lib/components/settings/SegmentedControl.svelte';
	import SettingRow from '#lib/components/settings/SettingRow.svelte';
	import SettingSection from '#lib/components/settings/SettingSection.svelte';
	import { Switch } from '#lib/components/ui/switch';
	import { getMessages } from '#lib/i18n';
	import type { UserPreferences } from '#lib/shared/config';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = $derived(getMessages(data.locale));

	let contentWidth = $state<UserPreferences['contentWidth']>('medium');
	let showSummary = $state(true);
	let showThumbnails = $state(true);
	let showFavicons = $state(true);
	let sort = $state<UserPreferences['sort']>('id');
	let sortOrder = $state<UserPreferences['sortOrder']>('DESC');
	let markArticle = $state(true);
	let markScroll = $state(false);
	let markSameTitle = $state(false);
	let markUpdatedUnread = $state(false);
	let savedNotice = $state(false);
	let savedTimer: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		const p = data.user.preferences;
		contentWidth = p.contentWidth;
		showSummary = p.showSummary;
		showThumbnails = p.showThumbnails;
		showFavicons = p.showFavicons;
		sort = p.sort;
		sortOrder = p.sortOrder;
		markArticle = p.markWhen.article;
		markScroll = p.markWhen.scroll;
		markSameTitle = p.markWhen.sameTitleInFeed;
		markUpdatedUnread = p.markUpdatedArticleUnread;
	});

	async function save(patch: PreferencesPatch) {
		if (await patchPreferences(patch)) {
			savedNotice = true;
			if (savedTimer) clearTimeout(savedTimer);
			savedTimer = setTimeout(() => (savedNotice = false), 1500);
		}
	}
</script>

<svelte:head>
	<title>{t.settings.reading} | {data.instanceTitle}</title>
</svelte:head>

<div class="space-y-6">
	<div class="flex items-center justify-between">
		<h1 class="text-lg font-semibold tracking-tight">{t.settings.reading}</h1>
		{#if savedNotice}
			<span class="text-xs text-muted-foreground">{t.common.saved}</span>
		{/if}
	</div>

	<SettingSection title={t.settings.displaySection}>
		<SettingRow label={t.settings.contentWidth}>
			<SegmentedControl
				value={contentWidth}
				ariaLabel={t.settings.contentWidth}
				onchange={(v) => {
					contentWidth = v;
					void save({ contentWidth: v });
				}}
				options={[
					{ value: 'thin', label: t.settings.widthThin },
					{ value: 'medium', label: t.settings.widthMedium },
					{ value: 'large', label: t.settings.widthLarge },
					{ value: 'full', label: t.settings.widthFull }
				]}
			/>
		</SettingRow>

		<SettingRow label={t.settings.showSummary} forId="pref-show-summary">
			<Switch
				id="pref-show-summary"
				checked={showSummary}
				onCheckedChange={(v) => {
					showSummary = v;
					void save({ showSummary: v });
				}}
			/>
		</SettingRow>

		<SettingRow label={t.settings.showThumbnails} forId="pref-show-thumbnails">
			<Switch
				id="pref-show-thumbnails"
				checked={showThumbnails}
				onCheckedChange={(v) => {
					showThumbnails = v;
					void save({ showThumbnails: v });
				}}
			/>
		</SettingRow>

		<SettingRow label={t.settings.showFavicons} forId="pref-show-favicons">
			<Switch
				id="pref-show-favicons"
				checked={showFavicons}
				onCheckedChange={(v) => {
					showFavicons = v;
					void save({ showFavicons: v });
				}}
			/>
		</SettingRow>

		<SettingRow label={t.settings.defaultSort} forId="pref-sort">
			<select
				id="pref-sort"
				value={sort}
				onchange={(e) => {
					const v = e.currentTarget.value as UserPreferences['sort'];
					sort = v;
					void save({ sort: v });
				}}
				class="h-8 rounded-md border border-input bg-background px-2.5 text-sm"
			>
				<option value="id">{t.reader.sortNewest}</option>
				<option value="date">{t.reader.sortDate}</option>
				<option value="title">{t.reader.sortTitle}</option>
				<option value="feed">{t.reader.sortFeed}</option>
				<option value="category">{t.reader.sortCategory}</option>
				<option value="length">{t.reader.sortLength}</option>
				<option value="rand">{t.reader.sortRandom}</option>
			</select>
		</SettingRow>

		<SettingRow label={t.settings.sortDirection}>
			<SegmentedControl
				value={sortOrder}
				ariaLabel={t.settings.sortDirection}
				onchange={(v) => {
					sortOrder = v;
					void save({ sortOrder: v });
				}}
				options={[
					{ value: 'DESC', label: t.reader.sortNewest },
					{ value: 'ASC', label: t.reader.sortOldest }
				]}
			/>
		</SettingRow>
	</SettingSection>

	<SettingSection title={t.settings.readingBehavior}>
		<SettingRow label={t.settings.markOnOpen} forId="pref-mark-open">
			<Switch
				id="pref-mark-open"
				checked={markArticle}
				onCheckedChange={(v) => {
					markArticle = v;
					void save({ markWhen: { article: v } });
				}}
			/>
		</SettingRow>

		<SettingRow label={t.settings.markOnScroll} forId="pref-mark-scroll">
			<Switch
				id="pref-mark-scroll"
				checked={markScroll}
				onCheckedChange={(v) => {
					markScroll = v;
					void save({ markWhen: { scroll: v } });
				}}
			/>
		</SettingRow>

		<SettingRow label={t.settings.markSameTitle} forId="pref-mark-same-title">
			<Switch
				id="pref-mark-same-title"
				checked={markSameTitle}
				onCheckedChange={(v) => {
					markSameTitle = v;
					void save({ markWhen: { sameTitleInFeed: v } });
				}}
			/>
		</SettingRow>

		<SettingRow label={t.settings.markUpdatedUnread} forId="pref-mark-updated">
			<Switch
				id="pref-mark-updated"
				checked={markUpdatedUnread}
				onCheckedChange={(v) => {
					markUpdatedUnread = v;
					void save({ markUpdatedArticleUnread: v });
				}}
			/>
		</SettingRow>
	</SettingSection>
</div>
