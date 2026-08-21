import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  EMPTY_PUBLIC_CONFIG,
  publicConfig,
  readPublicConfigFromEnv,
  serializePublicConfig,
} from "./env";

const KEYS = [
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "STUN_URLS",
  "TURN_URL",
  "TURN_USERNAME",
  "TURN_CREDENTIAL",
  "SITE_URL",
];

describe("runtime public config", () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    delete (globalThis as { window?: unknown }).window;
  });

  it("reads the runtime variables", () => {
    process.env.SUPABASE_URL = "https://prod.supabase.co";
    process.env.SUPABASE_ANON_KEY = "anon-prod";
    process.env.TURN_URL = "turn:turn.example.com:3478";

    const config = readPublicConfigFromEnv();
    expect(config.supabaseUrl).toBe("https://prod.supabase.co");
    expect(config.supabaseAnonKey).toBe("anon-prod");
    expect(config.turnUrl).toBe("turn:turn.example.com:3478");
  });

  it("trims stray whitespace from a value pasted into a shell", () => {
    process.env.SUPABASE_URL = "  https://prod.supabase.co  ";
    expect(readPublicConfigFromEnv().supabaseUrl).toBe("https://prod.supabase.co");
  });

  it("returns empty strings rather than undefined when nothing is set", () => {
    expect(readPublicConfigFromEnv().turnUrl).toBe("");
    expect(readPublicConfigFromEnv().supabaseUrl).toBe("");
  });

  it("prefers the injected payload in the browser", () => {
    process.env.SUPABASE_URL = "https://server-only.supabase.co";
    (globalThis as { window?: unknown }).window = {
      __TUTORY_ENV__: { supabaseUrl: "https://injected.supabase.co", supabaseAnonKey: "anon" },
    };
    const config = publicConfig();
    expect(config.supabaseUrl).toBe("https://injected.supabase.co");
    // Values the payload omits fall back to empty, never to undefined.
    expect(config.turnUrl).toBe("");
  });

  it("falls back to the environment when no payload was injected", () => {
    process.env.SUPABASE_URL = "https://fallback.supabase.co";
    (globalThis as { window?: unknown }).window = {};
    expect(publicConfig().supabaseUrl).toBe("https://fallback.supabase.co");
  });
});

describe("serialising the payload", () => {
  it("round-trips through JSON.parse", () => {
    const config = { ...EMPTY_PUBLIC_CONFIG, supabaseUrl: "https://x.supabase.co" };
    expect(JSON.parse(serializePublicConfig(config))).toEqual(config);
  });

  it("cannot close the script tag early", () => {
    const config = { ...EMPTY_PUBLIC_CONFIG, turnUsername: "</script><script>alert(1)</script>" };
    const serialized = serializePublicConfig(config);
    expect(serialized).not.toContain("</script>");
    expect(serialized).not.toContain("<");
    // Escaping must not corrupt the value itself.
    expect(JSON.parse(serialized).turnUsername).toBe("</script><script>alert(1)</script>");
  });

  it("escapes the separators that would break a JavaScript line", () => {
    const config = { ...EMPTY_PUBLIC_CONFIG, turnCredential: "a b c" };
    const serialized = serializePublicConfig(config);
    expect(serialized).not.toContain(" ");
    expect(serialized).not.toContain(" ");
    expect(JSON.parse(serialized).turnCredential).toBe("a b c");
  });

  it("carries only public fields — never the service role key", () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "super-secret-service-role";
    const serialized = serializePublicConfig(readPublicConfigFromEnv());
    expect(serialized).not.toContain("super-secret-service-role");
    expect(Object.keys(JSON.parse(serialized)).sort()).toEqual(
      Object.keys(EMPTY_PUBLIC_CONFIG).sort(),
    );
  });
});
