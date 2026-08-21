import Script from "next/script";

/**
 * Loads the public configuration this server is running with.
 *
 * A <script src> rather than an inline payload: `/login` and `/signup` are
 * statically prerendered, so an inline copy would be frozen at build time —
 * exactly what runtime configuration is meant to avoid. The route behind this
 * is executed on every request, so the values are always the server's own.
 *
 * `beforeInteractive` is what guarantees `window.__TUTORY_ENV__` exists before
 * any bundle runs; the Supabase browser client is created during hydration,
 * after this has executed.
 *
 * Only PublicRuntimeConfig reaches the browser. The service role key is read
 * through a different function and never appears here.
 */
export function PublicEnvScript() {
  return (
    // The rule targets the Pages Router, where beforeInteractive belongs in
    // _document. In the App Router the root layout is the documented place for
    // it, which is where this renders — verified by loading the app against a
    // build that contains no configuration of its own.
    // eslint-disable-next-line @next/next/no-before-interactive-script-outside-document
    <Script src="/tutory-env.js" strategy="beforeInteractive" />
  );
}
