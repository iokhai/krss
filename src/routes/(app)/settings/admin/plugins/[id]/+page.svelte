<script lang="ts">
	import PluginDetail from '#lib/components/settings/PluginDetail.svelte';
	import { getMessages } from '#lib/i18n';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = $derived(getMessages(data.locale));
</script>

<svelte:head>
	<title>{data.plugin.name} | {t.settings.systemPlugins} | {data.instanceTitle}</title>
</svelte:head>

<PluginDetail
	scope="system"
	backHref="/settings/admin/plugins"
	backLabel={t.settings.systemPlugins}
	plugin={data.plugin}
	locale={data.locale}
/>
