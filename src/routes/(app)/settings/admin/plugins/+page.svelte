<script lang="ts">
	import PluginList from '#lib/components/settings/PluginList.svelte';
	import { getMessages } from '#lib/i18n';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = $derived(getMessages(data.locale));
</script>

<svelte:head>
	<title>{t.settings.systemPlugins} | {data.instanceTitle}</title>
</svelte:head>

<div class="space-y-6">
	<h1 class="text-lg font-semibold tracking-tight">{t.settings.systemPlugins}</h1>
	<PluginList
		scope="system"
		basePath="/settings/admin/plugins"
		plugins={data.plugins}
		locale={data.locale}
	/>
</div>
