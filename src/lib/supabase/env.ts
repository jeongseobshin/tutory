/**
 * Public configuration, resolved at runtime.
 *
 * Next.js inlines `NEXT_PUBLIC_*` into the bundle at build time, which locks a
 * compiled image to whichever project it was built against. Everything the
 * browser legitimately needs is instead read from process.env on the server —
 * under names without the `NEXT_PUBLIC_` prefix, so nothing is inlined — and
 * handed to the page by `<PublicEnvScript>`. One image can then be promoted
 * from staging to production, or given a TURN server, without a rebuild.
 *
 * The `NEXT_PUBLIC_*` names still work as a fallback, so an existing .env.local
 * keeps working and `npm run dev` needs no extra setup.
 *
 * Only values that are safe in a page source belong here. The service role key
 * is read separately and never leaves the server.
 */

export interface PublicRuntimeConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  stunUrls: string;
  turnUrl: string;
  turnUsername: string;
  turnCredential: string;
}

export const EMPTY_PUBLIC_CONFIG: PublicRuntimeConfig = {
  supabaseUrl: "",
  supabaseAnonKey: "",
  stunUrls: "",
  turnUrl: "",
  turnUsername: "",
  turnCredential: "",
};

declare global {
  interface Window {
    __TUTORY_ENV__?: Partial<PublicRuntimeConfig>;
  }
}

/**
 * Takes the runtime value when there is one, else the build-time fallback.
 *
 * Both are written as literals on purpose. Next only substitutes `NEXT_PUBLIC_*`
 * at build time, so a literal read of a name without that prefix resolves
 * against the live process when the server runs — which is the whole point. In
 * a client bundle `process.env` holds only the public names, so the first
 * argument is simply undefined there and the fallback applies.
 */
function pick(runtimeValue: string | undefined, buildTimeValue: string | undefined): string {
  return (runtimeValue ?? buildTimeValue ?? "").trim();
}

/** Server-side resolution. Called per request to build the payload. */
export function readPublicConfigFromEnv(): PublicRuntimeConfig {
  return {
    supabaseUrl: pick(process.env.SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_URL),
    supabaseAnonKey: pick(process.env.SUPABASE_ANON_KEY, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
    stunUrls: pick(process.env.STUN_URLS, process.env.NEXT_PUBLIC_STUN_URLS),
    turnUrl: pick(process.env.TURN_URL, process.env.NEXT_PUBLIC_TURN_URL),
    turnUsername: pick(process.env.TURN_USERNAME, process.env.NEXT_PUBLIC_TURN_USERNAME),
    turnCredential: pick(process.env.TURN_CREDENTIAL, process.env.NEXT_PUBLIC_TURN_CREDENTIAL),
  };
}

/**
 * The configuration for wherever this is running: the injected payload in the
 * browser, the environment on the server.
 */
export function publicConfig(): PublicRuntimeConfig {
  if (typeof window !== "undefined") {
    const injected = window.__TUTORY_ENV__;
    // A page rendered before the script exists still falls back to build-time
    // values, so a partial deploy degrades rather than breaking outright.
    if (injected) return { ...EMPTY_PUBLIC_CONFIG, ...injected };
  }
  return readPublicConfigFromEnv();
}

function required(name: string, value: string): string {
  if (!value) {
    throw new Error(
      `${name} is not set. Copy .env.example to .env.local and fill in your Supabase project keys. ` +
        "In a deployed image these are read at runtime, so they can be set without rebuilding.",
    );
  }
  return value;
}

export function supabaseUrl(): string {
  return required("SUPABASE_URL", publicConfig().supabaseUrl);
}

export function supabaseAnonKey(): string {
  return required("SUPABASE_ANON_KEY", publicConfig().supabaseAnonKey);
}

/**
 * Server-only, and never part of the injected payload. Read with a literal key
 * so it is obvious at a glance that this one is not public.
 */
export function supabaseServiceRoleKey(): string {
  return required("SUPABASE_SERVICE_ROLE_KEY", (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim());
}

export function isSupabaseConfigured(): boolean {
  const config = publicConfig();
  return Boolean(config.supabaseUrl && config.supabaseAnonKey);
}

/** Where the payment gateway should send the browser back to. Server-side. */
export function siteUrl(): string {
  return pick(process.env.SITE_URL, process.env.NEXT_PUBLIC_SITE_URL) || "http://localhost:3000";
}

/**
 * Serialises the config for an inline <script>. `<` is escaped so a value can
 * never close the script tag early, whatever ends up in the environment.
 */
export function serializePublicConfig(config: PublicRuntimeConfig): string {
  return JSON.stringify(config)
    // `<` can never close the script tag early, whatever is in the environment.
    .replace(/</g, "\\u003c")
    // These are valid in JSON but terminate a line in JavaScript source.
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
