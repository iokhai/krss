<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import { KeyRound, Pencil, Plus, Trash2 } from '@lucide/svelte';
	import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser';
	import SettingRow from '#lib/components/settings/SettingRow.svelte';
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
	import { getMessages } from '#lib/i18n';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const t = $derived(getMessages(data.locale));

	let addPasskeyOpen = $state(false);
	let newPasskeyName = $state('');
	let passkeyBusy = $state(false);
	let passkeyError = $state('');
	let passkeyNotice = $state('');
	let passkeySupported = $state(true);

	let renamingPasskey = $state<{ id: string; name: string } | null>(null);
	let deletingPasskey = $state<{ id: string; name: string } | null>(null);

	function isValidBase64Url(value: string): boolean {
		return value.length > 0 && value.length % 4 !== 1 && /^[A-Za-z0-9_-]+$/.test(value);
	}

	async function syncAcceptedCredentials(
		rpId: string,
		userId: string,
		credentialIds: string[]
	): Promise<void> {
		const pkc = window.PublicKeyCredential as unknown as {
			signalAllAcceptedCredentials?: (opts: {
				rpId: string;
				userId: string;
				allAcceptedCredentialIds: string[];
			}) => Promise<void>;
		};
		if (!pkc?.signalAllAcceptedCredentials) return;
		if (!rpId || !isValidBase64Url(userId) || !credentialIds.every(isValidBase64Url)) return;
		try {
			await pkc.signalAllAcceptedCredentials({
				rpId,
				userId,
				allAcceptedCredentialIds: credentialIds
			});
		} catch (err) {
			console.warn('SignalAllAcceptedCredentials sync warning:', err);
		}
	}

	onMount(async () => {
		if (!browserSupportsWebAuthn()) {
			passkeySupported = false;
			return;
		}
		const pkc = window.PublicKeyCredential as unknown as {
			getClientCapabilities?: () => Promise<Record<string, boolean>>;
		};
		if (pkc?.getClientCapabilities) {
			try {
				const caps = await pkc.getClientCapabilities();
				passkeySupported = Boolean(
					caps.passkeyPlatformAuthenticator ?? caps.hybridTransport ?? true
				);
			} catch {
				passkeySupported = true;
			}
		}
		if (!isIpHostname(window.location.hostname)) {
			void syncAcceptedCredentials(
				data.passkeyRpId,
				data.passkeyUserId,
				data.passkeys.map((p) => p.id)
			);
		}
	});

	function isIpHostname(hostname: string): boolean {
		return /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':');
	}

	async function registerPasskey(e: SubmitEvent) {
		e.preventDefault();
		passkeyError = '';
		passkeyNotice = '';

		if (!browserSupportsWebAuthn()) {
			passkeyError = t.auth.passkeyFailed;
			return;
		}
		if (isIpHostname(window.location.hostname)) {
			passkeyError = t.auth.passkeyUseDomain;
			return;
		}

		passkeyBusy = true;
		try {
			const optRes = await fetch('/api/auth/passkey/register/options', { method: 'POST' });
			const optJson = await optRes.json().catch(() => ({}));
			if (!optRes.ok || !optJson.options) {
				passkeyError = optJson.error ?? t.auth.passkeyFailed;
				return;
			}

			const attestation = await startRegistration({ optionsJSON: optJson.options });

			const verifyRes = await fetch('/api/auth/passkey/register/verify', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					response: attestation,
					name: newPasskeyName.trim() || undefined
				})
			});
			const verifyJson = await verifyRes.json().catch(() => ({}));
			if (!verifyRes.ok) {
				passkeyError = verifyJson.error ?? t.auth.passkeyFailed;
				return;
			}

			newPasskeyName = '';
			addPasskeyOpen = false;
			passkeyNotice = t.settings.passkeyAdded;
			await invalidateAll();
		} catch (err) {
			if (err instanceof Error && err.name === 'NotAllowedError') {
				passkeyError = '';
			} else {
				passkeyError = err instanceof Error ? err.message : t.auth.passkeyFailed;
			}
		} finally {
			passkeyBusy = false;
		}
	}

	async function saveRename(e: SubmitEvent) {
		e.preventDefault();
		if (!renamingPasskey || !renamingPasskey.name.trim()) return;
		const res = await fetch('/api/v1/passkeys', {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ id: renamingPasskey.id, name: renamingPasskey.name.trim() })
		});
		if (res.ok) {
			renamingPasskey = null;
			await invalidateAll();
		}
	}

	async function confirmDeletePasskey() {
		if (!deletingPasskey) return;
		const deletedId = deletingPasskey.id;
		const res = await fetch(`/api/v1/passkeys?id=${encodeURIComponent(deletedId)}`, {
			method: 'DELETE'
		});
		if (res.ok) {
			deletingPasskey = null;
			const remainingIds = data.passkeys.filter((p) => p.id !== deletedId).map((p) => p.id);
			if (!isIpHostname(window.location.hostname)) {
				void syncAcceptedCredentials(data.passkeyRpId, data.passkeyUserId, remainingIds);
			}
			await invalidateAll();
		}
	}

	function formatDate(iso: string | null): string {
		if (!iso) return t.settings.passkeyNeverUsed;
		return new Date(iso).toLocaleDateString(data.locale);
	}
</script>

<svelte:head>
	<title>{t.settings.profile} | {data.instanceTitle}</title>
</svelte:head>

<div class="space-y-6">
	<h1 class="text-lg font-semibold tracking-tight">{t.settings.profile}</h1>

	<SettingSection title={t.settings.accountEmail}>
		<SettingRow label={t.auth.username}>
			<span class="font-mono text-sm text-muted-foreground">{data.user.username}</span>
		</SettingRow>
		<form method="POST" action="?/email" use:enhance class="flex flex-wrap items-center gap-2 px-4 py-3">
			<Label for="account-email" class="sr-only">{t.auth.email}</Label>
			<Input
				id="account-email"
				name="email"
				type="email"
				placeholder="name@example.com"
				value={data.user.email ?? ''}
				class="h-8 min-w-48 flex-1"
			/>
			<Button type="submit" size="sm" class="h-8">{t.common.save}</Button>
			{#if form?.section === 'email' && form?.saved}
				<span class="text-xs text-muted-foreground">{t.settings.emailUpdated}</span>
			{/if}
		</form>
	</SettingSection>

	<!-- Passkeys Section -->
	<SettingSection title={t.settings.passkeysSection}>
		{#snippet headerAction()}
			{#if passkeySupported}
				<Button
					variant="outline"
					size="sm"
					class="h-7 gap-1 text-xs"
					onclick={() => {
						passkeyError = '';
						passkeyNotice = '';
						addPasskeyOpen = true;
					}}
				>
					<Plus class="size-3.5" />
					<span>{t.settings.addPasskey}</span>
				</Button>
			{/if}
		{/snippet}

		{#if data.passkeys.length === 0}
			<div class="px-4 py-6 text-center text-sm text-muted-foreground">
				{t.settings.noPasskeys}
			</div>
		{:else}
			{#each data.passkeys as pk (pk.id)}
				<div class="flex items-center justify-between gap-3 px-4 py-3 text-sm">
					<div class="flex min-w-0 items-center gap-3">
						<KeyRound class="size-4 shrink-0 text-muted-foreground" />
						<div class="min-w-0">
							<div class="flex items-center gap-2">
								<span class="truncate font-medium">{pk.name}</span>
								{#if pk.backedUp}
									<Badge variant="secondary" class="text-[10px]">
										{t.settings.passkeySynced}
									</Badge>
								{/if}
							</div>
							<div class="text-xs text-muted-foreground">
								{formatDate(pk.createdAt)} · {t.settings.passkeyLastUsed}: {formatDate(pk.lastUsedAt)}
							</div>
						</div>
					</div>

					<div class="flex shrink-0 items-center gap-1">
						<Button
							variant="ghost"
							size="icon-sm"
							onclick={() => (renamingPasskey = { id: pk.id, name: pk.name })}
							title={t.settings.renamePasskey}
						>
							<Pencil class="size-3.5 text-muted-foreground" />
						</Button>
						<Button
							variant="ghost"
							size="icon-sm"
							onclick={() => (deletingPasskey = { id: pk.id, name: pk.name })}
							title={t.common.delete}
						>
							<Trash2 class="size-3.5 text-muted-foreground" />
						</Button>
					</div>
				</div>
			{/each}
		{/if}
	</SettingSection>

	{#if passkeyNotice}
		<p class="text-xs text-muted-foreground">{passkeyNotice}</p>
	{/if}

	<SettingSection title={t.settings.passwordSection}>
		<form method="POST" action="?/password" use:enhance class="space-y-4 p-4">
			<div class="space-y-1.5">
				<Label for="currentPassword">{t.settings.currentPassword}</Label>
				<Input
					id="currentPassword"
					name="currentPassword"
					type="password"
					required
					autocomplete="current-password"
				/>
			</div>

			<div class="grid gap-4 sm:grid-cols-2">
				<div class="space-y-1.5">
					<Label for="newPassword">{t.settings.newPassword}</Label>
					<Input
						id="newPassword"
						name="newPassword"
						type="password"
						required
						autocomplete="new-password"
					/>
				</div>
				<div class="space-y-1.5">
					<Label for="confirmPassword">{t.auth.confirmPassword}</Label>
					<Input
						id="confirmPassword"
						name="confirmPassword"
						type="password"
						required
						autocomplete="new-password"
					/>
				</div>
			</div>

			{#if form?.section === 'password' && form?.error}
				<p class="text-sm text-destructive">{form.error}</p>
			{/if}

			<div class="flex items-center gap-3">
				<Button type="submit" size="sm">{t.settings.updatePassword}</Button>
				{#if form?.section === 'password' && form?.saved}
					<span class="text-xs text-muted-foreground">{t.settings.passwordUpdated}</span>
				{/if}
			</div>
		</form>
	</SettingSection>
</div>

<!-- Add Passkey Dialog -->
<Dialog bind:open={addPasskeyOpen}>
	<DialogContent class="sm:max-w-sm">
		<DialogHeader>
			<DialogTitle>{t.settings.addPasskey}</DialogTitle>
		</DialogHeader>
		<form onsubmit={registerPasskey} class="space-y-4">
			<div class="space-y-1.5">
				<Label for="passkey-name">{t.settings.passkeyName}</Label>
				<Input
					id="passkey-name"
					placeholder="MacBook Pro / iCloud Keychain"
					bind:value={newPasskeyName}
				/>
			</div>
			{#if passkeyError}
				<p class="text-sm text-destructive">{passkeyError}</p>
			{/if}
			<DialogFooter>
				<Button
					type="button"
					variant="outline"
					size="sm"
					disabled={passkeyBusy}
					onclick={() => (addPasskeyOpen = false)}
				>
					{t.common.cancel}
				</Button>
				<Button type="submit" size="sm" disabled={passkeyBusy}>
					{passkeyBusy ? t.common.loading : t.common.add}
				</Button>
			</DialogFooter>
		</form>
	</DialogContent>
</Dialog>

<!-- Rename Passkey Dialog -->
<Dialog
	open={renamingPasskey !== null}
	onOpenChange={(open) => {
		if (!open) renamingPasskey = null;
	}}
>
	<DialogContent class="sm:max-w-sm">
		<DialogHeader>
			<DialogTitle>{t.settings.renamePasskey}</DialogTitle>
		</DialogHeader>
		{#if renamingPasskey}
			<form onsubmit={saveRename} class="space-y-4">
				<div class="space-y-1.5">
					<Label for="rename-passkey-input">{t.settings.passkeyName}</Label>
					<Input id="rename-passkey-input" required bind:value={renamingPasskey.name} />
				</div>
				<DialogFooter>
					<Button
						type="button"
						variant="outline"
						size="sm"
						onclick={() => (renamingPasskey = null)}
					>
						{t.common.cancel}
					</Button>
					<Button type="submit" size="sm">{t.common.save}</Button>
				</DialogFooter>
			</form>
		{/if}
	</DialogContent>
</Dialog>

<!-- Delete Passkey Dialog -->
<Dialog
	open={deletingPasskey !== null}
	onOpenChange={(open) => {
		if (!open) deletingPasskey = null;
	}}
>
	<DialogContent class="sm:max-w-sm">
		<DialogHeader>
			<DialogTitle>{t.common.delete}: {deletingPasskey?.name}</DialogTitle>
		</DialogHeader>
		<p class="text-sm text-muted-foreground">{t.settings.confirmDeletePasskey}</p>
		<DialogFooter>
			<Button
				type="button"
				variant="outline"
				size="sm"
				onclick={() => (deletingPasskey = null)}
			>
				{t.common.cancel}
			</Button>
			<Button type="button" variant="destructive" size="sm" onclick={confirmDeletePasskey}>
				{t.common.delete}
			</Button>
		</DialogFooter>
	</DialogContent>
</Dialog>
