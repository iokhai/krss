<script lang="ts">
	import { enhance } from '$app/forms';
	import { getMessages } from '#lib/i18n';
	import LanguageToggle from '#lib/components/LanguageToggle.svelte';
	import { Button } from '#lib/components/ui/button';
	import { Card, CardContent, CardHeader, CardTitle } from '#lib/components/ui/card';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const t = $derived(getMessages(data.locale));
</script>

<main class="flex min-h-screen items-center justify-center bg-background p-4">
	<Card class="w-full max-w-sm">
		<CardHeader class="flex flex-row items-center justify-between space-y-0">
			<CardTitle class="text-lg font-semibold">{t.auth.registerTitle}</CardTitle>
			<LanguageToggle locale={data.locale} />
		</CardHeader>
		<CardContent>
			<form method="POST" use:enhance class="space-y-4">
				<div class="space-y-1.5">
					<Label for="username">{t.auth.username}</Label>
					<Input
						id="username"
						name="username"
						required
						autocomplete="username"
						value={form?.username ?? ''}
					/>
				</div>

				<div class="space-y-1.5">
					<Label for="email">{t.auth.email}</Label>
					<Input
						id="email"
						name="email"
						type="email"
						autocomplete="email"
						value={form?.email ?? ''}
					/>
				</div>

				<div class="space-y-1.5">
					<Label for="password">{t.auth.password}</Label>
					<Input
						id="password"
						name="password"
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

				{#if form?.error}
					<p class="text-sm text-destructive">{form.error}</p>
				{/if}

				<Button type="submit" class="w-full">{t.auth.register}</Button>

				<div class="pt-1 text-center">
					<a href="/login" class="text-sm text-muted-foreground hover:text-foreground">
						{t.auth.haveAccount}
					</a>
				</div>
			</form>
		</CardContent>
	</Card>
</main>
