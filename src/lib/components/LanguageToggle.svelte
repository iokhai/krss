<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { Button } from '#lib/components/ui/button';
	import type { Locale } from '#lib/shared/config';

	interface Props {
		locale: Locale;
	}

	let { locale }: Props = $props();

	async function switchLocale(next: Locale) {
		if (next === locale) return;
		await fetch('/locale', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ locale: next })
		});
		await invalidateAll();
	}
</script>

<div class="inline-flex items-center gap-1">
	<Button
		variant={locale === 'en' ? 'secondary' : 'ghost'}
		size="sm"
		type="button"
		onclick={() => switchLocale('en')}
	>
		EN
	</Button>
	<Button
		variant={locale === 'zh-CN' ? 'secondary' : 'ghost'}
		size="sm"
		type="button"
		onclick={() => switchLocale('zh-CN')}
	>
		中文
	</Button>
</div>
