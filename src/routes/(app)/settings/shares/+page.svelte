<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { Trash2 } from '@lucide/svelte';
	import SettingSection from '#lib/components/settings/SettingSection.svelte';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { getMessages } from '#lib/i18n';
	import { SHARE_PRESETS } from '#lib/shared/shares';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = $derived(getMessages(data.locale));

	let shareType = $state('bluesky');
	let shareName = $state('Bluesky');
	let shareCustomUrl = $state('');

	const selectedPreset = $derived(SHARE_PRESETS.find((p) => p.type === shareType));

	async function addShare(e: SubmitEvent) {
		e.preventDefault();
		const res = await fetch('/api/v1/shares', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				type: shareType,
				name: shareName.trim() || selectedPreset?.label || shareType,
				customUrl: shareCustomUrl.trim() || undefined
			})
		});
		if (res.ok) {
			shareCustomUrl = '';
			await invalidateAll();
		}
	}

	async function deleteShare(id: number) {
		await fetch(`/api/v1/shares?id=${id}`, { method: 'DELETE' });
		await invalidateAll();
	}
</script>

<svelte:head>
	<title>{t.settings.shares} | {data.instanceTitle}</title>
</svelte:head>

<div class="space-y-6">
	<h1 class="text-lg font-semibold tracking-tight">{t.settings.shares}</h1>

	<SettingSection title={t.settings.addShare}>
		<form onsubmit={addShare} class="grid gap-2 p-4 sm:grid-cols-3">
			<select
				bind:value={shareType}
				onchange={() => {
					const p = SHARE_PRESETS.find((x) => x.type === shareType);
					if (p) shareName = p.label;
				}}
				class="flex h-9 rounded-md border border-input bg-background px-2.5 text-sm"
			>
				{#each SHARE_PRESETS as p (p.type)}
					<option value={p.type}>{p.label}</option>
				{/each}
			</select>
			<Input placeholder={t.settings.shareName} bind:value={shareName} />
			<div class="flex gap-2">
				{#if selectedPreset?.needsCustomUrl}
					<Input placeholder={t.settings.shareUrl} bind:value={shareCustomUrl} />
				{/if}
				<Button type="submit" size="sm" class="h-9 shrink-0">{t.common.add}</Button>
			</div>
		</form>

		{#if data.shareTargets.length === 0}
			<div class="px-4 py-6 text-center text-sm text-muted-foreground">{t.settings.noShares}</div>
		{:else}
			{#each data.shareTargets as st (st.id)}
				<div class="flex items-center justify-between gap-3 px-4 py-3 text-sm">
					<div class="min-w-0">
						<div class="font-medium">{st.name}</div>
						{#if st.customUrl}
							<div class="truncate font-mono text-xs text-muted-foreground">{st.customUrl}</div>
						{/if}
					</div>
					<Button
						variant="ghost"
						size="icon-sm"
						onclick={() => deleteShare(st.id)}
						title={t.common.delete}
					>
						<Trash2 class="size-4 text-muted-foreground" />
					</Button>
				</div>
			{/each}
		{/if}
	</SettingSection>
</div>
