# Running Tutory without a Supabase project

The migrations in `supabase/migrations/` are written for Supabase, but they only
depend on stock PostgreSQL plus a handful of objects the platform provides
(`auth.users`, `auth.uid()`, `storage.objects`, the realtime publication).
`00_shim.sql` supplies those, which makes it possible to apply the whole schema
to a plain PostgreSQL 16 instance and exercise it.

This is what CI and the simulation use. It is **not** applied to a real project.

## 1. A database

```bash
initdb -D /var/lib/tutorypg -A trust -U postgres
pg_ctl -D /var/lib/tutorypg -o '-p 55432 -k /tmp' start

./supabase/local/apply.sh tutory_test     # schema only
npm run db:test                           # schema + the SQL assertion suite
```

## 2. The simulation

```bash
./supabase/local/apply.sh tutory_sim
npm run sim
```

It signs users up, books lessons, teaches them, cancels some, settles the
teachers and checks the invariants — all as the `authenticated` role with
`auth.uid()` faked per statement, so every step goes through the same row level
security policies the browser hits.

## 3. Driving the real UI

To render the signed-in pages you also need something that speaks the Supabase
HTTP API. `shim.mjs` provides the auth half and proxies the rest to PostgREST.

```bash
# a. seed some data
./supabase/local/apply.sh tutory_demo
psql -h /tmp -p 55432 -U postgres -d tutory_demo -f supabase/seed.sql

# b. PostgREST (download the binary for your platform first)
cat > pgrst.conf <<'CONF'
db-uri = "postgresql://postgres@localhost:55432/tutory_demo"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "a-local-dev-secret-at-least-32-characters"
server-port = 3001
CONF
psql -h /tmp -p 55432 -U postgres -d tutory_demo -c "grant usage on schema public to anon;"
./postgrest pgrst.conf &

# c. the shim
JWT_SECRET="a-local-dev-secret-at-least-32-characters" \
SIM_DATABASE_URL="postgresql://postgres@localhost:55432/tutory_demo" \
node supabase/local/shim.mjs &

# d. point the app at it — anon/service keys are JWTs signed with the same secret
#    (see the `sign` helper in shim.mjs), then:
npm run build && npm run start
```

Sign in as `jisoo@tutory.app`, `emma@tutory.app` or `master@tutory.app` with any
password.

> The shim issues a session for any email it can find, with **no password
> check**. Never point it at anything but a local throwaway database.

## Differences from real Supabase

| | Shim | Supabase |
|---|---|---|
| Passwords | not checked | bcrypt, verified |
| Realtime | absent — subscriptions fail quietly | websocket |
| Storage | stubbed | real buckets and signed URLs |
| Email | none | confirmation and recovery |

Everything else — the schema, the policies, the functions, PostgREST's query
and embedding semantics — is identical, which is the point.
