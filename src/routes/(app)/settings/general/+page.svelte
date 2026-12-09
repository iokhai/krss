<script lang="ts">
	import { LocateFixed } from '@lucide/svelte';
	import { patchPreferences } from '#lib/client/preferences';
	import SegmentedControl from '#lib/components/settings/SegmentedControl.svelte';
	import SettingRow from '#lib/components/settings/SettingRow.svelte';
	import SettingSection from '#lib/components/settings/SettingSection.svelte';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { getMessages } from '#lib/i18n';
	import type { Locale, UserPreferences } from '#lib/shared/config';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = $derived(getMessages(data.locale));

	let theme = $state<UserPreferences['theme']>('system');
	let language = $state<Locale>('en');
	let timezone = $state('UTC');
	let savedNotice = $state(false);
	let savedTimer: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		theme = data.user.preferences.theme;
		language = data.user.language;
		timezone = data.user.timezone;
	});

	function flashSaved() {
		savedNotice = true;
		if (savedTimer) clearTimeout(savedTimer);
		savedTimer = setTimeout(() => (savedNotice = false), 1500);
	}

	async function updateTheme(next: UserPreferences['theme']) {
		theme = next;
		if (await patchPreferences({ theme: next })) flashSaved();
	}

	async function updateLanguage(next: Locale) {
		language = next;
		if (await patchPreferences({ language: next })) flashSaved();
	}

	async function commitTimezone(next?: string) {
		const trimmed = (next ?? timezone).trim();
		if (!trimmed || trimmed === data.user.timezone) return;
		timezone = trimmed;
		if (await patchPreferences({ timezone: trimmed })) flashSaved();
	}

	function detectBrowserTimezone() {
		const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
		if (detected) {
			void commitTimezone(detected);
		}
	}

	const COMMON_TIMEZONES = [
		'UTC',
		'Asia/Shanghai',
		'Asia/Tokyo',
		'Asia/Singapore',
		'Asia/Hong_Kong',
		'America/New_York',
		'America/Los_Angeles',
		'Europe/London',
		'Europe/Berlin',
		'Australia/Sydney'
	];
</script>

<svelte:head>
	<title>{t.settings.general} | {data.instanceTitle}</title>
</svelte:head>

<div class="space-y-6">
	<div class="flex items-center justify-between">
		<h1 class="text-lg font-semibold tracking-tight">{t.settings.general}</h1>
		{#if savedNotice}
			<span class="text-xs text-muted-foreground">{t.common.saved}</span>
		{/if}
	</div>

	<SettingSection title={t.settings.appearance}>
		<SettingRow label={t.settings.theme}>
			<SegmentedControl
				value={theme}
				ariaLabel={t.settings.theme}
				onchange={updateTheme}
				options={[
					{ value: 'system', label: t.settings.themeSystem },
					{ value: 'light', label: t.settings.themeLight },
					{ value: 'dark', label: t.settings.themeDark }
				]}
			/>
		</SettingRow>
	</SettingSection>

	<SettingSection title={t.settings.localeSection}>
		<SettingRow label={t.common.language}>
			<SegmentedControl
				value={language}
				ariaLabel={t.common.language}
				onchange={updateLanguage}
				options={[
					{ value: 'en', label: 'English' },
					{ value: 'zh-CN', label: '简体中文' }
				]}
			/>
		</SettingRow>

		<SettingRow label={t.settings.timezone} forId="timezone-input">
			<div class="flex items-center gap-2">
				<Input
					id="timezone-input"
					list="common-timezones"
					class="h-8 w-44 text-sm"
					bind:value={timezone}
					onblur={() => commitTimezone()}
					onkeydown={(e) => {
						if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
							e.currentTarget.blur();
						}
					}}
				/>
				<datalist id="common-timezones">
					{#each COMMON_TIMEZONES as tz (tz)}
						<option value={tz}></option>
					{/each}
				</datalist>
				<Button
					variant="outline"
					size="sm"
					class="h-8 gap-1.5 text-xs"
					onclick={detectBrowserTimezone}
				>
					<LocateFixed class="size-3.5" />
					<span>{t.settings.detectTimezone}</span>
				</Button>
			</div>
		</SettingRow>
	</SettingSection>
</div>
