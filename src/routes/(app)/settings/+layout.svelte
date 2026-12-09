<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import {
		Archive,
		ArrowLeft,
		BarChart3,
		BookOpen,
		Blocks,
		Filter,
		KeyRound,
		Keyboard,
		Puzzle,
		Server,
		Share2,
		SlidersHorizontal,
		User,
		Users
	} from '@lucide/svelte';
	import { getMessages } from '#lib/i18n';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const t = $derived(getMessages(data.locale));

	interface NavItem {
		href: string;
		label: string;
		icon: typeof SlidersHorizontal;
		matchPrefix?: boolean;
	}

	interface NavGroup {
		title: string;
		items: NavItem[];
	}

	const groups = $derived.by<NavGroup[]>(() => {
		const list: NavGroup[] = [
			{
				title: t.settings.groupPreferences,
				items: [
					{ href: '/settings/general', label: t.settings.general, icon: SlidersHorizontal },
					{ href: '/settings/reading', label: t.settings.reading, icon: BookOpen },
					{ href: '/settings/archiving', label: t.settings.archiving, icon: Archive }
				]
			},
			{
				title: t.settings.groupAutomation,
				items: [
					{ href: '/settings/plugins', label: t.settings.plugins, icon: Puzzle, matchPrefix: true },
					{ href: '/settings/rules', label: t.settings.rules, icon: Filter },
					{ href: '/settings/shares', label: t.settings.shares, icon: Share2 }
				]
			},
			{
				title: t.settings.groupAccount,
				items: [
					{ href: '/settings/account', label: t.settings.profile, icon: User },
					{ href: '/settings/api', label: t.settings.apiSection, icon: KeyRound },
					{ href: '/settings/shortcuts', label: t.settings.shortcuts, icon: Keyboard },
					{ href: '/settings/stats', label: t.stats.title, icon: BarChart3 }
				]
			}
		];

		if (data.user?.isAdmin) {
			list.push({
				title: t.settings.groupAdmin,
				items: [
					{ href: '/settings/admin/system', label: t.admin.systemTitle, icon: Server },
					{
						href: '/settings/admin/plugins',
						label: t.settings.systemPlugins,
						icon: Blocks,
						matchPrefix: true
					},
					{ href: '/settings/admin/users', label: t.admin.usersTitle, icon: Users }
				]
			});
		}

		return list;
	});

	function isActive(item: NavItem): boolean {
		const pathname = page.url.pathname;
		if (item.matchPrefix) {
			return pathname === item.href || pathname.startsWith(`${item.href}/`);
		}
		return pathname === item.href;
	}

	function handleKeydown(ev: KeyboardEvent) {
		if (ev.key !== 'Escape' || ev.defaultPrevented) return;
		const target = ev.target as HTMLElement | null;
		if (
			target &&
			(target.tagName === 'INPUT' ||
				target.tagName === 'TEXTAREA' ||
				target.tagName === 'SELECT' ||
				target.isContentEditable)
		) {
			return;
		}
		if (document.querySelector('[role="dialog"]')) return;
		void goto('/');
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="flex min-h-screen flex-col bg-background text-foreground md:h-screen md:flex-row md:overflow-hidden">
	<!-- Mobile top header & horizontal nav -->
	<header class="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur-xs md:hidden">
		<div class="flex h-12 items-center gap-2 px-3">
			<a
				href="/"
				class="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
			>
				<ArrowLeft class="size-4" />
				<span>{t.common.backToReader}</span>
			</a>
		</div>
		<nav aria-label={t.common.settings} class="flex gap-1 overflow-x-auto px-3 pb-2">
			{#each groups as group (group.title)}
				{#each group.items as item (item.href)}
					{@const active = isActive(item)}
					<a
						href={item.href}
						aria-current={active ? 'page' : undefined}
						class="shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors {active
							? 'bg-secondary text-foreground'
							: 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'}"
					>
						{item.label}
					</a>
				{/each}
			{/each}
		</nav>
	</header>

	<!-- Desktop left navigation sidebar -->
	<aside class="hidden w-56 shrink-0 flex-col border-r border-border bg-sidebar md:flex">
		<div class="flex h-12 items-center border-b border-sidebar-border px-3">
			<a
				href="/"
				class="inline-flex items-center gap-2 rounded-md px-2 py-1 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
			>
				<ArrowLeft class="size-4" />
				<span>{t.common.backToReader}</span>
			</a>
		</div>

		<nav aria-label={t.common.settings} class="flex-1 space-y-5 overflow-y-auto px-3 py-4">
			{#each groups as group (group.title)}
				<div class="space-y-0.5">
					<div class="px-2 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
						{group.title}
					</div>
					{#each group.items as item (item.href)}
						{@const active = isActive(item)}
						{@const Icon = item.icon}
						<a
							href={item.href}
							aria-current={active ? 'page' : undefined}
							class="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] transition-colors {active
								? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
								: 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground'}"
						>
							<Icon class="size-4 shrink-0" />
							<span class="truncate">{item.label}</span>
						</a>
					{/each}
				</div>
			{/each}
		</nav>
	</aside>

	<!-- Focused content area -->
	<main class="flex-1 overflow-y-auto">
		<div class="mx-auto max-w-2xl px-4 py-6 md:px-8 md:py-8">
			{@render children()}
		</div>
	</main>
</div>
