import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter(),
			csrf: {
				// Protocol endpoints (/api/greader.php, /api/fever.php, /api/pshb.php) receive form POSTs
				// from native RSS clients without an Origin header. CSRF is enforced in hooks.server.ts
				// for all cookie-authenticated routes.
				trustedOrigins: ['*']
			}
		})
	],
	server: {
		watch: {
			ignored: ['**/FreshRSS/**']
		}
	}
});
