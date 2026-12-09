<script lang="ts">
	import { enhance } from '$app/forms';
	import { Check, Copy } from '@lucide/svelte';
	import SettingRow from '#lib/components/settings/SettingRow.svelte';
	import SettingSection from '#lib/components/settings/SettingSection.svelte';
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { getMessages } from '#lib/i18n';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const t = $derived(getMessages(data.locale));

	let copiedKey = $state<string | null>(null);

	async function copyText(key: string, value: string) {
		try {
			await navigator.clipboard.writeText(value);
			copiedKey = key;
			setTimeout(() => {
				if (copiedKey === key) copiedKey = null;
			}, 1500);
		} catch {
			// Ignore clipboard permission errors
		}
	}
</script>

<svelte:head>
	<title>{t.settings.apiSection} | {data.instanceTitle}</title>
</svelte:head>

<div class="space-y-6">
	<div role="status" aria-live="polite" class="sr-only">
		{copiedKey ? t.common.copied : ''}
	</div>
	<div class="flex items-center justify-between gap-2">
		<h1 class="text-lg font-semibold tracking-tight">{t.settings.apiSection}</h1>
		<Badge variant={data.user.hasApiPassword ? 'secondary' : 'outline'}>
			{data.user.hasApiPassword ? t.settings.apiPasswordConfigured : t.settings.apiPasswordNotSet}
		</Badge>
	</div>

	<SettingSection title={t.settings.apiCredentials}>
		<SettingRow label={t.auth.username}>
			<code class="font-mono text-xs text-muted-foreground">{data.user.username}</code>
			<Button
				variant="ghost"
				size="icon-sm"
				onclick={() => copyText('user', data.user.username)}
				title={t.common.copy}
			>
				{#if copiedKey === 'user'}
					<Check class="size-3.5" />
				{:else}
					<Copy class="size-3.5 text-muted-foreground" />
				{/if}
			</Button>
		</SettingRow>

		<SettingRow label={t.settings.greaderEndpoint}>
			<code class="max-w-72 truncate font-mono text-xs text-muted-foreground sm:max-w-96">
				{data.greaderUrl}
			</code>
			<Button
				variant="ghost"
				size="icon-sm"
				onclick={() => copyText('greader', data.greaderUrl)}
				title={t.common.copy}
			>
				{#if copiedKey === 'greader'}
					<Check class="size-3.5" />
				{:else}
					<Copy class="size-3.5 text-muted-foreground" />
				{/if}
			</Button>
		</SettingRow>

		<SettingRow label={t.settings.feverEndpoint}>
			<code class="max-w-72 truncate font-mono text-xs text-muted-foreground sm:max-w-96">
				{data.feverUrl}
			</code>
			<Button
				variant="ghost"
				size="icon-sm"
				onclick={() => copyText('fever', data.feverUrl)}
				title={t.common.copy}
			>
				{#if copiedKey === 'fever'}
					<Check class="size-3.5" />
				{:else}
					<Copy class="size-3.5 text-muted-foreground" />
				{/if}
			</Button>
		</SettingRow>
	</SettingSection>

	<SettingSection title={t.settings.apiPassword}>
		<form method="POST" action="?/setApiPassword" use:enhance class="space-y-4 p-4">
			<div class="space-y-1.5">
				<Label for="apiPassword">{t.settings.apiPassword}</Label>
				<Input
					id="apiPassword"
					name="apiPassword"
					type="password"
					required
					autocomplete="new-password"
				/>
			</div>

			{#if form?.section === 'api' && form?.error}
				<p class="text-sm text-destructive">{form.error}</p>
			{/if}

			<div class="flex flex-wrap items-center gap-2">
				<Button type="submit" size="sm">{t.settings.setApiPassword}</Button>
				{#if data.user.hasApiPassword}
					<Button
						type="submit"
						size="sm"
						formaction="?/clearApiPassword"
						formnovalidate
						variant="outline"
					>
						{t.settings.clearApiPassword}
					</Button>
				{/if}
				{#if form?.section === 'api' && form?.saved}
					<span class="text-xs text-muted-foreground">{t.settings.apiPasswordUpdated}</span>
				{:else if form?.section === 'api' && form?.cleared}
					<span class="text-xs text-muted-foreground">{t.settings.apiPasswordCleared}</span>
				{/if}
			</div>
		</form>
	</SettingSection>
</div>
