<script lang="ts">
	import { enhance } from '$app/forms';
	import { Plus, Trash2 } from '@lucide/svelte';
	import SettingSection from '#lib/components/settings/SettingSection.svelte';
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
	import { Switch } from '#lib/components/ui/switch';
	import { getMessages } from '#lib/i18n';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const t = $derived(getMessages(data.locale));

	let addDialogOpen = $state(false);
	let newUserIsAdmin = $state(false);
	let pendingDeleteUser = $state<{ id: number; username: string } | null>(null);

	$effect(() => {
		if (form?.section === 'createUser' && form?.created) {
			addDialogOpen = false;
			newUserIsAdmin = false;
		}
		if (form?.section === 'users' && form?.deleted) {
			pendingDeleteUser = null;
		}
	});
</script>

<svelte:head>
	<title>{t.admin.usersTitle} | {data.instanceTitle}</title>
</svelte:head>

<div class="space-y-6">
	<div class="flex items-center justify-between gap-3">
		<h1 class="text-lg font-semibold tracking-tight">{t.admin.usersTitle}</h1>
		<Button size="sm" class="h-8 gap-1.5" onclick={() => (addDialogOpen = true)}>
			<Plus class="size-3.5" />
			<span>{t.admin.addUser}</span>
		</Button>
	</div>

	{#if form?.section === 'users' && form?.error}
		<p class="text-sm text-destructive">{form.error}</p>
	{/if}

	<SettingSection>
		{#each data.users as u (u.id)}
			<div class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
				<div class="flex min-w-0 items-center gap-2">
					<span class="font-medium">{u.username}</span>
					{#if u.email}
						<span class="truncate text-xs text-muted-foreground">{u.email}</span>
					{/if}
					{#if u.isAdmin}
						<Badge variant="secondary" class="text-[11px]">{t.common.admin}</Badge>
					{/if}
					{#if !u.enabled}
						<Badge variant="outline" class="text-[11px]">{t.common.disabled}</Badge>
					{/if}
				</div>

				<div class="flex items-center gap-1.5">
					<form method="POST" action="?/toggleAdmin" use:enhance>
						<input type="hidden" name="userId" value={u.id} />
						<input type="hidden" name="nextValue" value={String(!u.isAdmin)} />
						<Button variant="outline" size="sm" class="h-7 text-xs" type="submit">
							{u.isAdmin ? t.common.user : t.common.admin}
						</Button>
					</form>

					<form method="POST" action="?/toggleEnabled" use:enhance>
						<input type="hidden" name="userId" value={u.id} />
						<input type="hidden" name="nextValue" value={String(!u.enabled)} />
						<Button variant="outline" size="sm" class="h-7 text-xs" type="submit">
							{u.enabled ? t.common.disabled : t.common.enabled}
						</Button>
					</form>

					<Button
						variant="ghost"
						size="icon-sm"
						onclick={() => (pendingDeleteUser = { id: u.id, username: u.username })}
						title={t.common.delete}
					>
						<Trash2 class="size-4 text-muted-foreground" />
					</Button>
				</div>
			</div>
		{/each}
	</SettingSection>
</div>

<!-- Create User Dialog -->
<Dialog bind:open={addDialogOpen}>
	<DialogContent class="sm:max-w-md">
		<DialogHeader>
			<DialogTitle>{t.admin.addUser}</DialogTitle>
		</DialogHeader>
		<form method="POST" action="?/createUser" use:enhance class="space-y-4">
			<div class="space-y-1.5">
				<Label for="newUsername">{t.auth.username}</Label>
				<Input id="newUsername" name="username" required />
			</div>
			<div class="space-y-1.5">
				<Label for="newEmail">{t.auth.email}</Label>
				<Input id="newEmail" name="email" type="email" />
			</div>
			<div class="space-y-1.5">
				<Label for="newPassword">{t.auth.password}</Label>
				<Input id="newPassword" name="password" type="password" required />
			</div>
			<div class="flex items-center justify-between">
				<Label for="newUserIsAdmin" class="cursor-pointer font-normal">{t.common.admin}</Label>
				<Switch id="newUserIsAdmin" bind:checked={newUserIsAdmin} />
				<input type="hidden" name="isAdmin" value={newUserIsAdmin ? 'on' : 'off'} />
			</div>

			{#if form?.section === 'createUser' && form?.error}
				<p class="text-sm text-destructive">{form.error}</p>
			{/if}

			<DialogFooter>
				<Button type="button" variant="outline" size="sm" onclick={() => (addDialogOpen = false)}>
					{t.common.cancel}
				</Button>
				<Button type="submit" size="sm">{t.common.create}</Button>
			</DialogFooter>
		</form>
	</DialogContent>
</Dialog>

<!-- Delete User Confirmation Dialog -->
<Dialog
	open={pendingDeleteUser !== null}
	onOpenChange={(open) => {
		if (!open) pendingDeleteUser = null;
	}}
>
	<DialogContent class="sm:max-w-sm">
		<DialogHeader>
			<DialogTitle>{t.common.delete}: {pendingDeleteUser?.username}</DialogTitle>
		</DialogHeader>
		<p class="text-sm text-muted-foreground">{t.admin.confirmDeleteUser}</p>
		<DialogFooter>
			<Button
				type="button"
				variant="outline"
				size="sm"
				onclick={() => (pendingDeleteUser = null)}
			>
				{t.common.cancel}
			</Button>
			{#if pendingDeleteUser}
				<form method="POST" action="?/deleteUser" use:enhance>
					<input type="hidden" name="userId" value={pendingDeleteUser.id} />
					<Button type="submit" variant="destructive" size="sm">{t.common.delete}</Button>
				</form>
			{/if}
		</DialogFooter>
	</DialogContent>
</Dialog>
