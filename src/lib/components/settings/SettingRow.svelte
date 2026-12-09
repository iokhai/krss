<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		label: string;
		forId?: string;
		children: Snippet;
	}

	let { label, forId, children }: Props = $props();
</script>

<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
	{#if forId}
		<label for={forId} class="cursor-pointer text-sm text-foreground">{label}</label>
	{:else}
		<span class="text-sm text-foreground">{label}</span>
	{/if}
	<div class="flex items-center gap-2">
		{@render children()}
	</div>
</div>
