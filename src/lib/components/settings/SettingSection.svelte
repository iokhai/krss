<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title?: string;
		headerAction?: Snippet;
		children: Snippet;
	}

	let { title, headerAction, children }: Props = $props();
</script>

<section class="space-y-2">
	{#if title || headerAction}
		<div class="flex items-center justify-between px-1">
			{#if title}
				<h2 class="text-xs font-medium text-muted-foreground">{title}</h2>
			{:else}
				<span></span>
			{/if}
			{#if headerAction}
				{@render headerAction()}
			{/if}
		</div>
	{/if}
	<div class="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
		{@render children()}
	</div>
</section>
