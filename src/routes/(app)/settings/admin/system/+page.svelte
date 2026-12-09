<script lang="ts">
	import { enhance } from '$app/forms';
	import SettingRow from '#lib/components/settings/SettingRow.svelte';
	import SettingSection from '#lib/components/settings/SettingSection.svelte';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Switch } from '#lib/components/ui/switch';
	import { getMessages } from '#lib/i18n';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const t = $derived(getMessages(data.locale));

	let apiEnabled = $state(false);
	let verifyTls = $state(true);

	$effect(() => {
		apiEnabled = data.system.apiEnabled;
		verifyTls = data.system.httpOptions.verifyTls;
	});
</script>

<svelte:head>
	<title>{t.admin.systemTitle} | {data.instanceTitle}</title>
</svelte:head>

<form method="POST" action="?/updateSystem" use:enhance class="space-y-6">
	<div class="flex items-center justify-between">
		<h1 class="text-lg font-semibold tracking-tight">{t.admin.systemTitle}</h1>
		{#if form?.section === 'system' && form?.saved}
			<span class="text-xs text-muted-foreground">{t.common.saved}</span>
		{/if}
	</div>

	<SettingSection title={t.admin.systemTitle}>
		<SettingRow label={t.admin.instanceTitle} forId="sys-title">
			<Input id="sys-title" name="title" value={data.system.title} required class="h-8 w-56" />
		</SettingRow>

		<SettingRow label={t.admin.baseUrl} forId="sys-base-url">
			<Input
				id="sys-base-url"
				name="baseUrl"
				placeholder="https://rss.example.com"
				value={data.system.baseUrl}
				class="h-8 w-56"
			/>
		</SettingRow>

		<SettingRow label={t.admin.defaultLanguage} forId="sys-lang">
			<select
				id="sys-lang"
				name="defaultLanguage"
				value={data.system.defaultLanguage}
				class="h-8 w-40 rounded-md border border-input bg-background px-2.5 text-sm"
			>
				<option value="en">English</option>
				<option value="zh-CN">简体中文</option>
			</select>
		</SettingRow>

		<SettingRow label={t.admin.maxRegistrations} forId="sys-max-reg">
			<Input
				id="sys-max-reg"
				name="maxRegistrations"
				type="number"
				min="0"
				value={data.system.maxRegistrations}
				class="h-8 w-24"
			/>
		</SettingRow>

		<SettingRow label={t.admin.apiEnabled} forId="sys-api-enabled">
			<Switch id="sys-api-enabled" bind:checked={apiEnabled} />
			<input type="hidden" name="apiEnabled" value={apiEnabled ? 'on' : 'off'} />
		</SettingRow>
	</SettingSection>

	<SettingSection title={t.admin.networkTitle}>
		<SettingRow label={t.admin.proxyUrl} forId="sys-proxy">
			<Input
				id="sys-proxy"
				name="proxyUrl"
				placeholder="http://127.0.0.1:7890"
				value={data.system.httpOptions.proxyUrl}
				class="h-8 w-64"
			/>
		</SettingRow>

		<SettingRow label={t.admin.verifyTls} forId="sys-tls">
			<Switch id="sys-tls" bind:checked={verifyTls} />
			<input type="hidden" name="verifyTls" value={verifyTls ? 'on' : 'off'} />
		</SettingRow>

		<SettingRow label={t.admin.userAgent} forId="sys-ua">
			<Input
				id="sys-ua"
				name="userAgent"
				value={data.system.httpOptions.userAgent}
				class="h-8 w-64 font-mono text-xs"
			/>
		</SettingRow>

		<SettingRow label={t.admin.internalAllowlist} forId="sys-allowlist">
			<Input
				id="sys-allowlist"
				name="internalHostAllowlist"
				placeholder="127.0.0.1:8080, rsshub.internal"
				value={data.system.internalHostAllowlist.join(', ')}
				class="h-8 w-64 font-mono text-xs"
			/>
		</SettingRow>
	</SettingSection>

	<div>
		<Button type="submit" size="sm">{t.common.save}</Button>
	</div>
</form>
