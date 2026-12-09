<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { ChevronRight } from '@lucide/svelte';
	import { getMessages } from '#lib/i18n';
	import { Badge } from '#lib/components/ui/badge';
	import { Switch } from '#lib/components/ui/switch';
	import type { Locale } from '#lib/shared/config';
	import type { PluginScope, PluginSummary } from '#lib/shared/plugins';
	import SettingSection from './SettingSection.svelte';

	interface Props {
		scope: PluginScope;
		basePath: string;
		plugins: PluginSummary[];
		locale: Locale;
	}

	let { scope, basePath, plugins, locale }: Props = $props();
	const t = $derived(getMessages(locale));

	let togglingId = $state<string | null>(null);

	async function toggleEnabled(plugin: PluginSummary, enabled: boolean) {
		togglingId = plugin.id;
		try {
			await fetch('/api/v1/plugins', {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ pluginId: plugin.id, scope, enabled })
			});
			await invalidateAll();
		} finally {
			togglingId = null;
		}
	}
</script>

<SettingSection>
	{#if plugins.length === 0}
		<div class="px-4 py-8 text-center text-sm text-muted-foreground">
			{t.settings.noPlugins}
		</div>
	{:else}
		{#each plugins as plugin (plugin.id)}
			<div class="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/30">
				<a href="{basePath}/{plugin.id}" class="flex min-w-0 flex-1 items-center gap-2.5">
					<span class="truncate text-sm font-medium text-foreground">{plugin.name}</span>
					<Badge variant="outline" class="shrink-0 font-mono text-[11px]">v{plugin.version}</Badge>
				</a>

				<div class="flex shrink-0 items-center gap-3">
					<Switch
						checked={plugin.enabled}
						disabled={togglingId === plugin.id}
						onCheckedChange={(checked) => toggleEnabled(plugin, checked)}
						aria-label={plugin.name}
					/>
					<a
						href="{basePath}/{plugin.id}"
						class="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
						aria-label={plugin.name}
					>
						<ChevronRight class="size-4" />
					</a>
				</div>
			</div>
		{/each}
	{/if}
</SettingSection>
