<script lang="ts" generics="T extends string">
	interface Option<V extends string> {
		value: V;
		label: string;
	}

	interface Props<V extends string> {
		value: V;
		options: Option<V>[];
		onchange: (value: V) => void;
		ariaLabel?: string;
	}

	let { value, options, onchange, ariaLabel }: Props<T> = $props();
</script>

<div
	role="radiogroup"
	aria-label={ariaLabel}
	class="inline-flex items-center rounded-md border border-border bg-muted/50 p-0.5"
>
	{#each options as opt (opt.value)}
		{@const active = value === opt.value}
		<button
			type="button"
			role="radio"
			aria-checked={active}
			onclick={() => {
				if (!active) onchange(opt.value);
			}}
			class="rounded-xs px-2.5 py-1 text-xs font-medium transition-colors {active
				? 'bg-background text-foreground shadow-xs'
				: 'text-muted-foreground hover:text-foreground'}"
		>
			{opt.label}
		</button>
	{/each}
</div>
