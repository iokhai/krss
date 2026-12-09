<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { GripVertical, Pencil, Plus, RefreshCw, Trash2 } from '@lucide/svelte';
	import SettingSection from '#lib/components/settings/SettingSection.svelte';
	import { formatCategoryName } from '#lib/components/subscriptions/labels';
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import {
		Dialog,
		DialogContent,
		DialogFooter,
		DialogHeader,
		DialogTitle
	} from '#lib/components/ui/dialog';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { getMessages } from '#lib/i18n';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = $derived(getMessages(data.locale));

	let orderedCategories = $state<typeof data.categories>([]);
	let draggedCatId = $state<number | null>(null);
	let dropTargetCat = $state<{ id: number; placement: 'before' | 'after' } | null>(null);

	let createDialogOpen = $state(false);
	let newName = $state('');
	let newOpmlUrl = $state('');
	let createError = $state('');

	let editingCat = $state<{ id: number; name: string; opmlUrl: string } | null>(null);
	let editError = $state('');

	let deletingCat = $state<{ id: number; name: string } | null>(null);
	let syncingId = $state<number | null>(null);

	$effect(() => {
		orderedCategories = data.categories;
	});

	const feedCountByCategory = $derived.by(() => {
		const map = new Map<number, number>();
		for (const f of data.feeds) {
			if (f.categoryId) {
				map.set(f.categoryId, (map.get(f.categoryId) ?? 0) + 1);
			}
		}
		return map;
	});

	function handleDragStart(ev: DragEvent, catId: number) {
		draggedCatId = catId;
		if (ev.dataTransfer) {
			ev.dataTransfer.effectAllowed = 'move';
			ev.dataTransfer.setData('text/plain', String(catId));
		}
	}

	function handleDragOver(ev: DragEvent, targetCatId: number) {
		if (draggedCatId === null || draggedCatId === targetCatId) return;
		ev.preventDefault();
		if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
		const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect();
		const placement = ev.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
		if (dropTargetCat?.id !== targetCatId || dropTargetCat.placement !== placement) {
			dropTargetCat = { id: targetCatId, placement };
		}
	}

	function handleDragEnd() {
		draggedCatId = null;
		dropTargetCat = null;
	}

	async function handleDrop(ev: DragEvent, targetCatId: number) {
		ev.preventDefault();
		const sourceId = draggedCatId;
		const placement = dropTargetCat?.id === targetCatId ? dropTargetCat.placement : 'after';
		draggedCatId = null;
		dropTargetCat = null;

		if (sourceId === null || sourceId === targetCatId) return;

		const draggedItem = orderedCategories.find((c) => c.id === sourceId);
		if (!draggedItem) return;

		const remaining = orderedCategories.filter((c) => c.id !== sourceId);
		const targetIdx = remaining.findIndex((c) => c.id === targetCatId);
		if (targetIdx === -1) return;

		const insertAt = placement === 'before' ? targetIdx : targetIdx + 1;
		const reordered = [
			...remaining.slice(0, insertAt),
			draggedItem,
			...remaining.slice(insertAt)
		].map((c, idx) => ({ ...c, position: idx + 1 }));

		orderedCategories = reordered;

		await fetch('/api/v1/categories', {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ order: reordered.map((c) => c.id) })
		});
		await invalidateAll();
	}

	async function createCategory(e: SubmitEvent) {
		e.preventDefault();
		createError = '';
		const res = await fetch('/api/v1/categories', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				name: newName.trim(),
				kind: newOpmlUrl.trim() ? 'dynamic_opml' : 'normal',
				opmlUrl: newOpmlUrl.trim() || undefined
			})
		});
		if (!res.ok) {
			const b = await res.json().catch(() => ({}));
			createError = b.error ?? 'Error';
			return;
		}
		newName = '';
		newOpmlUrl = '';
		createDialogOpen = false;
		await invalidateAll();
	}

	async function saveEditCategory(e: SubmitEvent) {
		e.preventDefault();
		if (!editingCat) return;
		editError = '';
		const res = await fetch(`/api/v1/categories/${editingCat.id}`, {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				name: editingCat.name.trim(),
				kind: editingCat.opmlUrl.trim() ? 'dynamic_opml' : 'normal',
				opmlUrl: editingCat.opmlUrl.trim() || null
			})
		});
		if (!res.ok) {
			const b = await res.json().catch(() => ({}));
			editError = b.error ?? 'Error';
			return;
		}
		editingCat = null;
		await invalidateAll();
	}

	async function syncCategory(id: number) {
		syncingId = id;
		try {
			await fetch(`/api/v1/categories/${id}`, { method: 'POST' });
			await invalidateAll();
		} finally {
			syncingId = null;
		}
	}

	async function confirmDeleteCategory() {
		if (!deletingCat) return;
		await fetch(`/api/v1/categories/${deletingCat.id}`, { method: 'DELETE' });
		deletingCat = null;
		await invalidateAll();
	}
</script>

<svelte:head>
	<title>{t.subscriptions.categories} | {t.subscriptions.title} | {data.instanceTitle}</title>
</svelte:head>

<div class="space-y-6">
	<div class="flex items-center justify-between gap-3">
		<h1 class="text-lg font-semibold tracking-tight">{t.subscriptions.categories}</h1>
		<Button size="sm" class="h-8 gap-1.5" onclick={() => (createDialogOpen = true)}>
			<Plus class="size-3.5" />
			<span>{t.subscriptions.addCategory}</span>
		</Button>
	</div>

	<SettingSection>
		{#each orderedCategories as cat (cat.id)}
			{@const count = feedCountByCategory.get(cat.id) ?? 0}
			<div
				draggable="true"
				role="listitem"
				ondragstart={(e) => handleDragStart(e, cat.id)}
				ondragover={(e) => handleDragOver(e, cat.id)}
				ondrop={(e) => handleDrop(e, cat.id)}
				ondragend={handleDragEnd}
				class="flex cursor-grab items-center justify-between gap-3 px-4 py-3 text-sm transition-opacity active:cursor-grabbing {draggedCatId ===
				cat.id
					? 'opacity-45'
					: ''} {dropTargetCat?.id === cat.id
					? dropTargetCat.placement === 'before'
						? 'shadow-[inset_0_2px_0_0_var(--color-primary)]'
						: 'shadow-[inset_0_-2px_0_0_var(--color-primary)]'
					: ''}"
			>
				<div class="flex min-w-0 flex-1 items-center gap-2.5">
					<GripVertical class="size-4 shrink-0 text-muted-foreground/60" aria-hidden="true" />
					<div class="min-w-0 flex-1">
						<div class="flex items-center gap-2">
							<a href="/subscriptions?category={cat.id}" class="truncate font-medium hover:underline">
								{formatCategoryName(cat.name, t)}
							</a>
							<span class="text-xs tabular-nums text-muted-foreground">{count}</span>
							{#if cat.kind === 'dynamic_opml'}
								<Badge variant="outline" class="text-[10px]">OPML</Badge>
							{/if}
						</div>
						{#if cat.opmlUrl}
							<div class="truncate font-mono text-xs text-muted-foreground">{cat.opmlUrl}</div>
						{/if}
					</div>
				</div>

				<div class="flex shrink-0 items-center gap-1">
					{#if cat.kind === 'dynamic_opml'}
						<Button
							variant="ghost"
							size="icon-sm"
							disabled={syncingId === cat.id}
							onclick={() => syncCategory(cat.id)}
							title={t.common.sync}
						>
							<RefreshCw class="size-3.5 {syncingId === cat.id ? 'animate-spin' : ''}" />
						</Button>
					{/if}

					{#if cat.name !== 'Uncategorized'}
						<Button
							variant="ghost"
							size="icon-sm"
							onclick={() =>
								(editingCat = { id: cat.id, name: cat.name, opmlUrl: cat.opmlUrl ?? '' })}
							title={t.subscriptions.renameCategory}
						>
							<Pencil class="size-3.5 text-muted-foreground" />
						</Button>

						<Button
							variant="ghost"
							size="icon-sm"
							onclick={() => (deletingCat = { id: cat.id, name: cat.name })}
							title={t.common.delete}
						>
							<Trash2 class="size-3.5 text-muted-foreground" />
						</Button>
					{/if}
				</div>
			</div>
		{/each}
	</SettingSection>
</div>

<!-- Create Category Dialog -->
<Dialog bind:open={createDialogOpen}>
	<DialogContent class="sm:max-w-md">
		<DialogHeader>
			<DialogTitle>{t.subscriptions.addCategory}</DialogTitle>
		</DialogHeader>
		<form onsubmit={createCategory} class="space-y-4">
			<div class="space-y-1.5">
				<Label for="new-cat-name">{t.subscriptions.categoryName}</Label>
				<Input id="new-cat-name" required bind:value={newName} />
			</div>
			<div class="space-y-1.5">
				<Label for="new-cat-opml">{t.subscriptions.dynamicOpmlUrl}</Label>
				<Input id="new-cat-opml" type="url" placeholder="https://..." bind:value={newOpmlUrl} />
			</div>
			{#if createError}
				<p class="text-sm text-destructive">{createError}</p>
			{/if}
			<DialogFooter>
				<Button type="button" variant="outline" size="sm" onclick={() => (createDialogOpen = false)}>
					{t.common.cancel}
				</Button>
				<Button type="submit" size="sm">{t.common.create}</Button>
			</DialogFooter>
		</form>
	</DialogContent>
</Dialog>

<!-- Edit Category Dialog -->
<Dialog
	open={editingCat !== null}
	onOpenChange={(open) => {
		if (!open) editingCat = null;
	}}
>
	<DialogContent class="sm:max-w-md">
		<DialogHeader>
			<DialogTitle>{t.subscriptions.renameCategory}</DialogTitle>
		</DialogHeader>
		{#if editingCat}
			<form onsubmit={saveEditCategory} class="space-y-4">
				<div class="space-y-1.5">
					<Label for="edit-cat-name">{t.subscriptions.categoryName}</Label>
					<Input id="edit-cat-name" required bind:value={editingCat.name} />
				</div>
				<div class="space-y-1.5">
					<Label for="edit-cat-opml">{t.subscriptions.dynamicOpmlUrl}</Label>
					<Input
						id="edit-cat-opml"
						type="url"
						placeholder="https://..."
						bind:value={editingCat.opmlUrl}
					/>
				</div>
				{#if editError}
					<p class="text-sm text-destructive">{editError}</p>
				{/if}
				<DialogFooter>
					<Button type="button" variant="outline" size="sm" onclick={() => (editingCat = null)}>
						{t.common.cancel}
					</Button>
					<Button type="submit" size="sm">{t.common.save}</Button>
				</DialogFooter>
			</form>
		{/if}
	</DialogContent>
</Dialog>

<!-- Delete Category Dialog -->
<Dialog
	open={deletingCat !== null}
	onOpenChange={(open) => {
		if (!open) deletingCat = null;
	}}
>
	<DialogContent class="sm:max-w-sm">
		<DialogHeader>
			<DialogTitle>{t.common.delete}: {deletingCat?.name}</DialogTitle>
		</DialogHeader>
		<p class="text-sm text-muted-foreground">{t.subscriptions.confirmDeleteCategory}</p>
		<DialogFooter>
			<Button type="button" variant="outline" size="sm" onclick={() => (deletingCat = null)}>
				{t.common.cancel}
			</Button>
			<Button type="button" variant="destructive" size="sm" onclick={confirmDeleteCategory}>
				{t.common.delete}
			</Button>
		</DialogFooter>
	</DialogContent>
</Dialog>
