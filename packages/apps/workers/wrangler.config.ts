import { defineWranglerConfig } from 'wrangler/experimental-config';

export default defineWranglerConfig({
    build: {
        command: 'pnpm -w run build:workers',
    },
});
