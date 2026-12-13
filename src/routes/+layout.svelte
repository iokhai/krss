<script lang="ts">
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	$effect(() => {
		const theme = data.user?.preferences.theme ?? 'system';
		const root = document.documentElement;
		const media = window.matchMedia('(prefers-color-scheme: dark)');

		const apply = () => {
			const dark = theme === 'dark' || (theme === 'system' && media.matches);
			root.classList.toggle('dark', dark);
			root.style.colorScheme = theme === 'system' ? 'light dark' : theme;
		};

		apply();
		media.addEventListener('change', apply);
		return () => media.removeEventListener('change', apply);
	});
</script>

<svelte:head>
	<title>{data.instanceTitle}</title>
	<link rel="icon" type="image/svg+xml" href={favicon} />
	<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
</svelte:head>

{@render children()}
