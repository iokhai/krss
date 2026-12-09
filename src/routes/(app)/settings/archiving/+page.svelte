<script lang="ts">
	import { patchPreferences, type PreferencesPatch } from '#lib/client/preferences';
	import SegmentedControl from '#lib/components/settings/SegmentedControl.svelte';
	import SettingRow from '#lib/components/settings/SettingRow.svelte';
	import SettingSection from '#lib/components/settings/SettingSection.svelte';
	import { Input } from '#lib/components/ui/input';
	import { Switch } from '#lib/components/ui/switch';
	import { getMessages } from '#lib/i18n';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = $derived(getMessages(data.locale));

	const PERIOD_PRESETS = ['P1M', 'P3M', 'P6M', 'P1Y', 'false'] as const;
	type PeriodPreset = (typeof PERIOD_PRESETS)[number];

	let keepPeriod = $state<PeriodPreset>('P3M');
	let keepMax = $state(200);
	let lastPositiveKeepMax = $state(200);
	let keepMin = $state(50);
	let keepFavorites = $state(true);
	let keepLabels = $state(true);
	let keepUnreads = $state(false);
	let ttlDefault = $state(3600);
	let savedNotice = $state(false);
	let savedTimer: ReturnType<typeof setTimeout> | null = null;

	const keepMaxUnlimited = $derived(keepMax === 0);

	function normalizePeriod(raw: string): PeriodPreset {
		if ((PERIOD_PRESETS as readonly string[]).includes(raw)) {
			return raw as PeriodPreset;
		}
		return 'P3M';
	}

	$effect(() => {
		const a = data.user.preferences.archiving;
		keepPeriod = normalizePeriod(a.keepPeriod);
		keepMax = a.keepMax;
		if (a.keepMax > 0) {
			lastPositiveKeepMax = a.keepMax;
		}
		keepMin = a.keepMin;
		keepFavorites = a.keepFavorites;
		keepLabels = a.keepLabels;
		keepUnreads = a.keepUnreads;
		ttlDefault = data.user.preferences.ttlDefault;
	});

	async function save(patch: PreferencesPatch) {
		if (await patchPreferences(patch)) {
			savedNotice = true;
			if (savedTimer) clearTimeout(savedTimer);
			savedTimer = setTimeout(() => (savedNotice = false), 1500);
		}
	}

	function toggleUnlimitedMax(unlimited: boolean) {
		const next = unlimited ? 0 : Math.max(1, lastPositiveKeepMax || 200);
		keepMax = next;
		void save({ archiving: { keepMax: next } });
	}

	function commitKeepMax() {
		const normalized = Math.max(0, Math.round(Number(keepMax) || 0));
		keepMax = normalized;
		if (normalized > 0) {
			lastPositiveKeepMax = normalized;
		}
		void save({ archiving: { keepMax: normalized } });
	}
</script>

<svelte:head>
	<title>{t.settings.archiving} | {data.instanceTitle}</title>
</svelte:head>

<div class="space-y-6">
	<div class="flex items-center justify-between">
		<h1 class="text-lg font-semibold tracking-tight">{t.settings.archiving}</h1>
		{#if savedNotice}
			<span class="text-xs text-muted-foreground">{t.common.saved}</span>
		{/if}
	</div>

	<SettingSection title={t.settings.retentionSection}>
		<SettingRow label={t.settings.keepPeriod}>
			<SegmentedControl
				value={keepPeriod}
				ariaLabel={t.settings.keepPeriod}
				onchange={(v) => {
					keepPeriod = v;
					void save({ archiving: { keepPeriod: v } });
				}}
				options={[
					{ value: 'P1M', label: t.settings.period1m },
					{ value: 'P3M', label: t.settings.period3m },
					{ value: 'P6M', label: t.settings.period6m },
					{ value: 'P1Y', label: t.settings.period1y },
					{ value: 'false', label: t.settings.periodForever }
				]}
			/>
		</SettingRow>

		<SettingRow label={t.settings.keepMax} forId={keepMaxUnlimited ? 'pref-keep-max-unlimited' : 'pref-keep-max'}>
			{#if !keepMaxUnlimited}
				<Input
					id="pref-keep-max"
					type="number"
					min="0"
					class="h-8 w-24 text-sm"
					bind:value={keepMax}
					onblur={commitKeepMax}
					onkeydown={(e) => {
						if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) e.currentTarget.blur();
					}}
				/>
			{/if}
			<label class="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
				<span>{t.settings.keepMaxUnlimited}</span>
				<Switch
					id="pref-keep-max-unlimited"
					checked={keepMaxUnlimited}
					onCheckedChange={toggleUnlimitedMax}
				/>
			</label>
		</SettingRow>

		<SettingRow label={t.settings.keepMin} forId="pref-keep-min">
			<Input
				id="pref-keep-min"
				type="number"
				min="0"
				class="h-8 w-24 text-sm"
				bind:value={keepMin}
				onblur={() => save({ archiving: { keepMin: Math.max(0, Math.round(Number(keepMin) || 0)) } })}
				onkeydown={(e) => {
					if (e.key === 'Enter') e.currentTarget.blur();
				}}
			/>
		</SettingRow>
	</SettingSection>

	<SettingSection title={t.settings.protectionSection}>
		<SettingRow label={t.settings.keepFavorites} forId="pref-keep-fav">
			<Switch
				id="pref-keep-fav"
				checked={keepFavorites}
				onCheckedChange={(v) => {
					keepFavorites = v;
					void save({ archiving: { keepFavorites: v } });
				}}
			/>
		</SettingRow>

		<SettingRow label={t.settings.keepLabels} forId="pref-keep-labels">
			<Switch
				id="pref-keep-labels"
				checked={keepLabels}
				onCheckedChange={(v) => {
					keepLabels = v;
					void save({ archiving: { keepLabels: v } });
				}}
			/>
		</SettingRow>

		<SettingRow label={t.settings.keepUnreads} forId="pref-keep-unreads">
			<Switch
				id="pref-keep-unreads"
				checked={keepUnreads}
				onCheckedChange={(v) => {
					keepUnreads = v;
					void save({ archiving: { keepUnreads: v } });
				}}
			/>
		</SettingRow>
	</SettingSection>

	<SettingSection title={t.settings.fetchSection}>
		<SettingRow label={t.settings.defaultRefreshInterval} forId="pref-ttl">
			<select
				id="pref-ttl"
				value={String(ttlDefault)}
				onchange={(e) => {
					const v = Number(e.currentTarget.value);
					ttlDefault = v;
					void save({ ttlDefault: v });
				}}
				class="h-8 rounded-md border border-input bg-background px-2.5 text-sm"
			>
				<option value="900">{t.settings.interval15m}</option>
				<option value="1800">{t.settings.interval30m}</option>
				<option value="3600">{t.settings.interval1h}</option>
				<option value="10800">{t.settings.interval3h}</option>
				<option value="21600">{t.settings.interval6h}</option>
				<option value="43200">{t.settings.interval12h}</option>
				<option value="86400">{t.settings.interval24h}</option>
			</select>
		</SettingRow>
	</SettingSection>
</div>
