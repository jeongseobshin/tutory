import { readPublicConfigFromEnv, serializePublicConfig } from "@/lib/supabase/env";

/**
 * The public configuration, served as a script.
 *
 * It cannot be inlined into the page: `/login` and `/signup` are statically
 * prerendered, so an inline payload would be frozen at build time — exactly the
 * problem runtime configuration is meant to solve. Serving it from a route the
 * server always executes keeps those pages static while the config stays live.
 *
 * `no-store` matters: a cached copy would outlive a config change.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const config = readPublicConfigFromEnv();
  return new Response(`window.__TUTORY_ENV__=${serializePublicConfig(config)};`, {
    headers: {
      "content-type": "application/javascript; charset=utf-8",
      "cache-control": "no-store, max-age=0",
    },
  });
}
