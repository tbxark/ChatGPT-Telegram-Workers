import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { bindings, defineConfig } from 'cf/config';
import { parse, type ParseError } from 'jsonc-parser';

/**
 * The root wrangler.jsonc stays the single user-facing config file: the Deploy to
 * Cloudflare button provisions resources from it, and the self-hosted server reads
 * its `vars`. `cf` ignores that file, so the fields below are derived from it here.
 *
 * Forks must be deployable without touching tracked files, so they can keep syncing with
 * upstream: per-deployment values come from DEPLOY_* variables (see `loadDeployEnv`).
 */
interface RootWranglerConfig {
    name: string;
    account_id?: string;
    compatibility_date: string;
    ai?: { binding: string };
    kv_namespaces?: { binding: string; id?: string }[];
    vars?: Record<string, any>;
}

function loadRootConfig(): RootWranglerConfig {
    const errors: ParseError[] = [];
    const source = readFileSync(new URL('../../../wrangler.jsonc', import.meta.url), 'utf-8');
    const config = parse(source, errors, { allowTrailingComma: true });
    if (errors.length > 0 || !config || typeof config !== 'object') {
        throw new Error('Failed to read wrangler.jsonc: invalid JSONC');
    }
    return config;
}

/** Workers Builds injects build variables; CLI deploys may use the gitignored root `.env`. */
function loadDeployEnv(): Record<string, string | undefined> {
    const path = new URL('../../../.env', import.meta.url);
    const fileEnv = existsSync(path) ? parseEnv(readFileSync(path, 'utf-8')) : {};
    return { ...fileEnv, ...process.env };
}

const root = loadRootConfig();
const env = loadDeployEnv();

function resolveKvNamespaceId(): string {
    const configId = root.kv_namespaces?.find(item => item.binding === 'DATABASE')?.id;
    const id = env.DEPLOY_KV_NAMESPACE_ID || configId;
    if (id && id !== 'local') {
        return id;
    }
    if (env.CI) {
        throw new Error(
            'DEPLOY_KV_NAMESPACE_ID is required. ' +
                'On Cloudflare Workers Builds, add it under Settings -> Build variables.',
        );
    }
    // `local` is the placeholder for "not configured"; local dev simulates the namespace.
    return 'local';
}

/** `deploy:builds` ignores repo vars so they never replace credentials set in the dashboard. */
function resolveVars() {
    const vars = env.DEPLOY_IGNORE_VARS ? {} : (root.vars ?? {});
    return Object.fromEntries(
        Object.entries(vars).map(([key, value]) => [
            key,
            typeof value === 'string' ? bindings.text(value) : bindings.json(value),
        ]),
    );
}

// Credentials are deliberately not declared with `bindings.secret()`: that makes them
// required, which fails the first deploy (they are added in the dashboard afterwards) and
// hides undeclared keys of .dev.vars such as ADMIN_PASSWORD. Existing secrets survive deploys.
export default defineConfig({
    accountId: env.CLOUDFLARE_ACCOUNT_ID || root.account_id,
    worker: {
        name: env.DEPLOY_WORKER_NAME || root.name,
        // nodejs_compat is enabled by default since 2026-08-04, no compatibility flags needed.
        compatibilityDate: root.compatibility_date,
        entrypoint: './src/index.ts',
        env: {
            ...resolveVars(),
            DATABASE: bindings.kv({ id: resolveKvNamespaceId() }),
            AI: root.ai && bindings.ai(),
        },
    },
});
