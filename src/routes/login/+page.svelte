<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { KeyRound } from '@lucide/svelte';
	import {
		browserSupportsWebAuthn,
		browserSupportsWebAuthnAutofill,
		startAuthentication
	} from '@simplewebauthn/browser';
	import { getMessages } from '#lib/i18n';
	import LanguageToggle from '#lib/components/LanguageToggle.svelte';
	import { Button } from '#lib/components/ui/button';
	import { Card, CardContent, CardHeader, CardTitle } from '#lib/components/ui/card';
	import { Checkbox } from '#lib/components/ui/checkbox';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const t = $derived(getMessages(data.locale));
	let username = $state('');
	let rememberMe = $state(true);
	let supportsPasskey = $state(false);
	let passkeyBusy = $state(false);
	let passkeyError = $state('');

	$effect(() => {
		if (form?.username) username = form.username;
	});

	function isIpHostname(hostname: string): boolean {
		return /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':');
	}

	async function completePasskeyAuth(useBrowserAutofill: boolean) {
		if (isIpHostname(window.location.hostname)) {
			if (!useBrowserAutofill) passkeyError = t.auth.passkeyUseDomain;
			return;
		}
		if (!useBrowserAutofill) {
			passkeyBusy = true;
			passkeyError = '';
		}
		try {
			const optRes = await fetch('/api/auth/passkey/login/options', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ username: useBrowserAutofill ? undefined : username.trim() || undefined })
			});
			const optJson = await optRes.json().catch(() => ({}));
			if (!optRes.ok || !optJson.options) {
				if (!useBrowserAutofill) passkeyError = optJson.error ?? t.auth.passkeyFailed;
				return;
			}

			const assertion = await startAuthentication({
				optionsJSON: optJson.options,
				useBrowserAutofill
			});

			const verifyRes = await fetch('/api/auth/passkey/login/verify', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ response: assertion, rememberMe })
			});
			const verifyJson = await verifyRes.json().catch(() => ({}));
			if (!verifyRes.ok) {
				if (verifyJson.unknownCredential) {
					const pkc = window.PublicKeyCredential as unknown as {
						signalUnknownCredential?: (opts: {
							rpId: string;
							credentialId: string;
						}) => Promise<void>;
					};
					if (pkc?.signalUnknownCredential) {
						void pkc.signalUnknownCredential(verifyJson.unknownCredential).catch((e) => {
							console.warn('SignalUnknownCredential warning:', e);
						});
					}
				}
				passkeyError = verifyJson.error ?? t.auth.passkeyFailed;
				return;
			}

			await goto('/', { invalidateAll: true });
		} catch (err) {
			if (useBrowserAutofill) return;
			if (err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
				return;
			}
			passkeyError = err instanceof Error ? err.message : t.auth.passkeyFailed;
		} finally {
			if (!useBrowserAutofill) passkeyBusy = false;
		}
	}

	onMount(async () => {
		supportsPasskey = browserSupportsWebAuthn();
		if (supportsPasskey && !isIpHostname(window.location.hostname)) {
			const canAutofill = await browserSupportsWebAuthnAutofill().catch(() => false);
			if (canAutofill) {
				void completePasskeyAuth(true);
			}
		}
	});
</script>

<svelte:head>
	<title>{t.auth.loginTitle} | {data.instanceTitle}</title>
</svelte:head>

<main class="flex min-h-screen items-center justify-center bg-background p-4">
	<Card class="w-full max-w-sm">
		<CardHeader class="flex flex-row items-center justify-between space-y-0">
			<CardTitle class="text-lg font-semibold">{data.instanceTitle}</CardTitle>
			<LanguageToggle locale={data.locale} />
		</CardHeader>
		<CardContent class="space-y-4">
			<form method="POST" use:enhance class="space-y-4">
				<div class="space-y-1.5">
					<Label for="username">{t.auth.username}</Label>
					<Input
						id="username"
						name="username"
						required
						autocomplete="username webauthn"
						bind:value={username}
					/>
				</div>

				<div class="space-y-1.5">
					<Label for="password">{t.auth.password}</Label>
					<Input
						id="password"
						name="password"
						type="password"
						required
						autocomplete="current-password"
					/>
				</div>

				<div class="flex items-center gap-2">
					<Checkbox id="rememberMe" bind:checked={rememberMe} />
					<input type="hidden" name="rememberMe" value={rememberMe ? 'on' : 'off'} />
					<Label for="rememberMe" class="cursor-pointer font-normal">{t.auth.rememberMe}</Label>
				</div>

				{#if form?.error}
					<p class="text-sm text-destructive">{form.error}</p>
				{/if}

				<Button type="submit" class="w-full">{t.auth.signIn}</Button>
			</form>

			{#if supportsPasskey}
				<div class="space-y-2 border-t border-border pt-4">
					<Button
						type="button"
						variant="outline"
						class="w-full gap-2"
						disabled={passkeyBusy}
						onclick={() => completePasskeyAuth(false)}
					>
						<KeyRound class="size-4" />
						<span>{passkeyBusy ? t.common.loading : t.auth.signInWithPasskey}</span>
					</Button>
					{#if passkeyError}
						<p class="text-sm text-destructive">{passkeyError}</p>
					{/if}
				</div>
			{/if}

			{#if data.canRegister}
				<div class="pt-1 text-center">
					<a href="/register" class="text-sm text-muted-foreground hover:text-foreground">
						{t.auth.noAccount}
					</a>
				</div>
			{/if}
		</CardContent>
	</Card>
</main>
