import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

// Used by `cf dev` / `cf deploy`; the Worker itself is configured in cloudflare.config.ts.
export default defineConfig({
    plugins: [cloudflare()],
});
