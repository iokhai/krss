<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { Download, Upload } from '@lucide/svelte';
	import SettingRow from '#lib/components/settings/SettingRow.svelte';
	import SettingSection from '#lib/components/settings/SettingSection.svelte';
	import { Button } from '#lib/components/ui/button';
	import { getMessages } from '#lib/i18n';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = $derived(getMessages(data.locale));

	let importing = $state(false);
	let importResult = $state('');
	let importError = $state('');

	async function handleImport(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		importing = true;
		importResult = '';
		importError = '';
		try {
			const form = new FormData();
			form.append('file', file);
			const res = await fetch('/api/v1/import', { method: 'POST', body: form });
			const body = await res.json().catch(() => ({}));
			if (!res.ok) {
				importError = body.error ?? 'Import failed';
				return;
			}
			importResult = `${body.format?.toUpperCase()}: +${body.importedFeeds ?? 0} feeds${body.importedEntries ? `, +${body.importedEntries} entries` : ''}`;
			await invalidateAll();
		} finally {
			importing = false;
			input.value = '';
		}
	}
</script>

<svelte:head>
	<title>{t.subscriptions.importExport} | {t.subscriptions.title} | {data.instanceTitle}</title>
</svelte:head>

<div class="space-y-6">
	<h1 class="text-lg font-semibold tracking-tight">{t.subscriptions.importExport}</h1>

	<SettingSection title={t.subscriptions.importSection}>
		<div class="space-y-3 p-4">
			<label
				class="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-border p-8 text-sm text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
			>
				<Upload class="size-4" />
				<span>{importing ? t.common.loading : t.subscriptions.importFile}</span>
				<input
					type="file"
					accept=".opml,.xml,.json,application/xml,text/xml,application/json"
					class="hidden"
					onchange={handleImport}
				/>
			</label>
			{#if importResult}
				<p class="text-xs text-muted-foreground">{importResult}</p>
			{/if}
			{#if importError}
				<p class="text-xs text-destructive">{importError}</p>
			{/if}
		</div>
	</SettingSection>

	<SettingSection title={t.subscriptions.exportSection}>
		<SettingRow label="OPML (.opml)">
			<Button variant="outline" size="sm" class="h-8 gap-1.5 text-xs" href="/api/v1/export?format=opml">
				<Download class="size-3.5" />
				<span>{t.subscriptions.exportOpml}</span>
			</Button>
		</SettingRow>

		<SettingRow label="JSON (.json)">
			<Button variant="outline" size="sm" class="h-8 gap-1.5 text-xs" href="/api/v1/export?format=json">
				<Download class="size-3.5" />
				<span>{t.subscriptions.exportJson}</span>
			</Button>
		</SettingRow>
	</SettingSection>
</div>
