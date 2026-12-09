<script lang="ts">
	import SettingRow from '#lib/components/settings/SettingRow.svelte';
	import SettingSection from '#lib/components/settings/SettingSection.svelte';
	import { getMessages } from '#lib/i18n';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = $derived(getMessages(data.locale));
	const sc = $derived(data.user.preferences.shortcuts);

	function formatKey(raw: string | undefined): string {
		if (!raw) return '—';
		if (raw === 'space') return 'Space';
		if (raw === 'escape') return 'Esc';
		if (raw === 'home') return 'Home';
		if (raw === 'end') return 'End';
		return raw.toUpperCase();
	}

	const groups = $derived([
		{
			title: t.settings.shortcutNav,
			items: [
				{ label: t.settings.scNextEntry, keys: [formatKey(sc.next_entry), '↓'] },
				{ label: t.settings.scPrevEntry, keys: [formatKey(sc.prev_entry), '↑'] },
				{ label: t.settings.scNextUnread, keys: [formatKey(sc.next_unread_entry)] },
				{ label: t.settings.scFirstEntry, keys: [formatKey(sc.first_entry)] },
				{ label: t.settings.scLastEntry, keys: [formatKey(sc.last_entry)] }
			]
		},
		{
			title: t.settings.shortcutActions,
			items: [
				{ label: t.settings.scMarkRead, keys: [formatKey(sc.mark_read)] },
				{ label: t.settings.scMarkFavorite, keys: [formatKey(sc.mark_favorite)] },
				{ label: t.settings.scOpenOriginal, keys: [formatKey(sc.go_website)] }
			]
		},
		{
			title: t.settings.shortcutGlobal,
			items: [
				{ label: t.settings.scRefresh, keys: [formatKey(sc.actualize)] },
				{ label: t.settings.scFocusSearch, keys: ['⌘K', formatKey(sc.focus_search)] },
				{ label: t.settings.scToggleSidebar, keys: [formatKey(sc.toggle_aside)] },
				{ label: t.settings.scOpenSettings, keys: [','] },
				{ label: t.settings.scCloseMenus, keys: [formatKey(sc.close_menus)] }
			]
		}
	]);
</script>

<svelte:head>
	<title>{t.settings.shortcuts} | {data.instanceTitle}</title>
</svelte:head>

<div class="space-y-6">
	<h1 class="text-lg font-semibold tracking-tight">{t.settings.shortcuts}</h1>

	{#each groups as group (group.title)}
		<SettingSection title={group.title}>
			{#each group.items as item (item.label)}
				<SettingRow label={item.label}>
					<div class="flex items-center gap-1.5">
						{#each item.keys as key (key)}
							<kbd
								class="inline-flex min-w-6 items-center justify-center rounded-sm border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground"
							>
								{key}
							</kbd>
						{/each}
					</div>
				</SettingRow>
			{/each}
		</SettingSection>
	{/each}
</div>
