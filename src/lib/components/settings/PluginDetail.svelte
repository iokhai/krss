<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { ArrowLeft } from '@lucide/svelte';
	import { getMessages } from '#lib/i18n';
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Switch } from '#lib/components/ui/switch';
	import { Textarea } from '#lib/components/ui/textarea';
	import type { Locale } from '#lib/shared/config';
	import { pickLocalized, type PluginScope, type PluginSummary } from '#lib/shared/plugins';
	import SettingSection from './SettingSection.svelte';

	interface Props {
		scope: PluginScope;
		backHref: string;
		backLabel: string;
		plugin: PluginSummary;
		locale: Locale;
	}

	let { scope, backHref, backLabel, plugin, locale }: Props = $props();
	const t = $derived(getMessages(locale));

	let draft = $state<Record<string, string | number | boolean>>({});
	let saving = $state(false);
	let saved = $state(false);
	let errorMsg = $state('');

	$effect(() => {
		const values: Record<string, string | number | boolean> = { ...plugin.config };
		for (const field of plugin.configFields) {
			if (field.type === 'secret') {
				values[field.key] = '';
			} else if (values[field.key] === undefined) {
				values[field.key] = field.default ?? (field.type === 'boolean' ? false : '');
			}
		}
		draft = values;
	});

	async function toggleEnabled(enabled: boolean) {
		saving = true;
		errorMsg = '';
		try {
			const res = await fetch('/api/v1/plugins', {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ pluginId: plugin.id, scope, enabled })
			});
			if (!res.ok) {
				const b = await res.json().catch(() => ({}));
				errorMsg = b.error ?? 'Failed';
				return;
			}
			await invalidateAll();
		} finally {
			saving = false;
		}
	}

	async function saveConfig(ev: SubmitEvent) {
		ev.preventDefault();
		saving = true;
		saved = false;
		errorMsg = '';
		try {
			const res = await fetch('/api/v1/plugins', {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					pluginId: plugin.id,
					scope,
					enabled: plugin.enabled,
					config: draft
				})
			});
			if (!res.ok) {
				const b = await res.json().catch(() => ({}));
				errorMsg = b.error ?? 'Failed';
				return;
			}
			saved = true;
			await invalidateAll();
		} finally {
			saving = false;
		}
	}
</script>

<div class="space-y-6">
	<div class="flex items-center justify-between gap-3">
		<div class="flex min-w-0 items-center gap-2">
			<Button variant="ghost" size="icon-sm" href={backHref} title={backLabel} aria-label={backLabel}>
				<ArrowLeft class="size-4" />
			</Button>
			<div class="flex min-w-0 items-center gap-2 text-sm">
				<a href={backHref} class="text-muted-foreground hover:text-foreground">{backLabel}</a>
				<span class="text-muted-foreground">/</span>
				<h1 class="truncate font-semibold text-foreground">{plugin.name}</h1>
				<Badge variant="outline" class="font-mono text-[11px]">v{plugin.version}</Badge>
			</div>
		</div>

		<Switch
			checked={plugin.enabled}
			disabled={saving}
			onCheckedChange={toggleEnabled}
			aria-label={plugin.name}
		/>
	</div>

	{#if plugin.configFields.length === 0}
		<SettingSection>
			<div class="px-4 py-6 text-sm text-muted-foreground">{t.settings.noConfigNeeded}</div>
		</SettingSection>
	{:else}
		<form onsubmit={saveConfig} class="space-y-4">
			<SettingSection>
				{#each plugin.configFields as field (field.key)}
					{@const inputId = `plugin-${plugin.id}-${field.key}`}
					{#if field.type === 'boolean'}
						<div class="flex items-center justify-between gap-4 px-4 py-3">
							<Label for={inputId} class="cursor-pointer font-normal">
								{pickLocalized(field.label, locale)}
							</Label>
							<Switch
								id={inputId}
								checked={Boolean(draft[field.key])}
								onCheckedChange={(checked) => (draft[field.key] = checked)}
							/>
						</div>
					{:else if field.type === 'textarea'}
						<div class="space-y-2 px-4 py-3">
							<Label for={inputId} class="font-normal">{pickLocalized(field.label, locale)}</Label>
							<Textarea
								id={inputId}
								rows={3}
								placeholder={field.placeholder ?? ''}
								value={String(draft[field.key] ?? '')}
								oninput={(e) => (draft[field.key] = e.currentTarget.value)}
							/>
						</div>
					{:else if field.type === 'select'}
						<div class="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
							<Label for={inputId} class="font-normal">{pickLocalized(field.label, locale)}</Label>
							<select
								id={inputId}
								value={String(draft[field.key] ?? '')}
								onchange={(e) => (draft[field.key] = e.currentTarget.value)}
								class="flex h-8 w-48 rounded-md border border-input bg-background px-2.5 text-sm"
							>
								{#each field.options ?? [] as opt (opt.value)}
									<option value={opt.value}>{pickLocalized(opt.label, locale)}</option>
								{/each}
							</select>
						</div>
					{:else if field.type === 'number'}
						<div class="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
							<Label for={inputId} class="font-normal">{pickLocalized(field.label, locale)}</Label>
							<Input
								id={inputId}
								type="number"
								class="h-8 w-32"
								min={field.min}
								max={field.max}
								value={String(draft[field.key] ?? '')}
								oninput={(e) => (draft[field.key] = Number(e.currentTarget.value))}
							/>
						</div>
					{:else if field.type === 'secret'}
						<div class="space-y-2 px-4 py-3">
							<div class="flex items-center justify-between gap-2">
								<Label for={inputId} class="font-normal">{pickLocalized(field.label, locale)}</Label>
								{#if plugin.configuredSecrets.includes(field.key)}
									<Badge variant="secondary" class="text-[11px]">
										{t.settings.apiPasswordConfigured}
									</Badge>
								{/if}
							</div>
							<Input
								id={inputId}
								type="password"
								autocomplete="off"
								placeholder={plugin.configuredSecrets.includes(field.key)
									? t.settings.secretConfigured
									: (field.placeholder ?? '')}
								value={String(draft[field.key] ?? '')}
								oninput={(e) => (draft[field.key] = e.currentTarget.value)}
							/>
						</div>
					{:else}
						<div class="space-y-2 px-4 py-3">
							<Label for={inputId} class="font-normal">{pickLocalized(field.label, locale)}</Label>
							<Input
								id={inputId}
								type="text"
								placeholder={field.placeholder ?? ''}
								value={String(draft[field.key] ?? '')}
								oninput={(e) => (draft[field.key] = e.currentTarget.value)}
							/>
						</div>
					{/if}
				{/each}
			</SettingSection>

			{#if errorMsg}
				<p class="text-sm text-destructive">{errorMsg}</p>
			{/if}

			<div class="flex items-center gap-3">
				<Button type="submit" size="sm" disabled={saving}>{t.common.save}</Button>
				{#if saved}
					<span class="text-xs text-muted-foreground">{t.common.saved}</span>
				{/if}
			</div>
		</form>
	{/if}
</div>
