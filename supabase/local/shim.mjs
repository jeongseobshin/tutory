/**
 * Development-only stand-in for the Supabase edge.
 *
 * Speaks enough of the GoTrue auth API to sign a seeded account in — any
 * password is accepted — and proxies everything else to a local PostgREST, so
 * the whole app can be driven against a real database without a Supabase
 * project. This is what surfaced a broken PostgREST embed that unit tests and
 * direct SQL could not: the pages simply rendered empty.
 *
 * Realtime is not implemented; subscriptions fail quietly and the pages still
 * render. Storage is stubbed.
 *
 * NEVER run this against anything but a local throwaway database: it issues a
 * valid session for any email it finds, with no password check at all.
 *
 * See supabase/local/README.md for the full setup.
 */
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { Client } from "pg";

const JWT_SECRET = process.env.JWT_SECRET;
const PGRST = "http://127.0.0.1:3001";
const DB = process.env.SIM_DATABASE_URL;

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function sign(payload) {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64(payload);
  const sig = createHmac("sha256", JWT_SECRET).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}
function decode(token) {
  try {
    return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
  } catch {
    return null;
  }
}

const db = new Client({ connectionString: DB });
await db.connect();

async function userByEmail(email) {
  const { rows } = await db.query(
    `select u.id, u.email, p.role, p.full_name
       from auth.users u join profiles p on p.id = u.id
      where u.email = $1`,
    [email],
  );
  return rows[0] ?? null;
}
async function userById(id) {
  const { rows } = await db.query(
    `select u.id, u.email, p.role, p.full_name
       from auth.users u join profiles p on p.id = u.id
      where u.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

function sessionFor(user) {
  const now = Math.floor(Date.now() / 1000);
  const access_token = sign({
    sub: user.id,
    email: user.email,
    role: "authenticated",
    aud: "authenticated",
    iat: now,
    exp: now + 3600,
    user_metadata: { full_name: user.full_name },
  });
  return {
    access_token,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: now + 3600,
    refresh_token: `refresh-${user.id}`,
    user: {
      id: user.id,
      aud: "authenticated",
      role: "authenticated",
      email: user.email,
      email_confirmed_at: new Date().toISOString(),
      app_metadata: { provider: "email" },
      user_metadata: { full_name: user.full_name },
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  };
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => resolve(data));
  });
}

createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const send = (code, body) => {
    res.writeHead(code, {
      "content-type": "application/json",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "*",
      "access-control-expose-headers": "content-range",
    });
    res.end(typeof body === "string" ? body : JSON.stringify(body));
  };

  if (req.method === "OPTIONS") return send(200, {});

  // --- auth ---------------------------------------------------------------
  if (url.pathname === "/auth/v1/token") {
    const body = JSON.parse((await readBody(req)) || "{}");
    if (url.searchParams.get("grant_type") === "refresh_token") {
      const id = String(body.refresh_token ?? "").replace("refresh-", "");
      const user = await userById(id);
      return user ? send(200, sessionFor(user)) : send(400, { error: "invalid_grant" });
    }
    const user = await userByEmail(String(body.email ?? "").toLowerCase());
    if (!user) return send(400, { error: "invalid_grant", error_description: "no such user" });
    return send(200, sessionFor(user));
  }

  if (url.pathname === "/auth/v1/user") {
    const token = (req.headers.authorization ?? "").replace("Bearer ", "");
    const claims = decode(token);
    const user = claims?.sub ? await userById(claims.sub) : null;
    if (!user) return send(401, { message: "invalid claim" });
    return send(200, sessionFor(user).user);
  }

  if (url.pathname === "/auth/v1/logout") return send(204, "");

  // --- storage (stubbed) --------------------------------------------------
  if (url.pathname.startsWith("/storage/v1/object/sign")) {
    return send(200, { signedURL: "/placeholder.png" });
  }
  if (url.pathname.startsWith("/storage/v1")) return send(200, {});

  // --- rest ---------------------------------------------------------------
  if (url.pathname.startsWith("/rest/v1")) {
    const target = PGRST + url.pathname.replace("/rest/v1", "") + url.search;
    const headers = { ...req.headers, host: "127.0.0.1:3001" };
    delete headers["content-length"];
    const claims = decode((headers.authorization ?? "").replace("Bearer ", ""));
    // A user token or the service key passes through; anything else is anon.
    if (!claims?.sub && claims?.role !== "service_role") {
      headers.authorization = `Bearer ${sign({ role: "anon" })}`;
    }
    const body = ["POST", "PATCH", "PUT", "DELETE"].includes(req.method)
      ? await readBody(req)
      : undefined;
    const upstream = await fetch(target, { method: req.method, headers, body });
    const text = await upstream.text();
    res.writeHead(upstream.status, {
      "content-type": upstream.headers.get("content-type") ?? "application/json",
      "content-range": upstream.headers.get("content-range") ?? "",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "*",
      "access-control-expose-headers": "content-range",
    });
    return res.end(text);
  }

  send(404, { message: "not found" });
}).listen(54321, () => console.log("supabase shim on 54321 ->", PGRST));
