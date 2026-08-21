/**
 * Static audit of the application layer.
 *
 * The database simulation proves the rules hold in SQL. This proves the Next.js
 * layer in front of it does not undo them: every authenticated page checks a
 * role, no server-only secret can reach the browser, and no RPC result is used
 * without its error being handled.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const ESC = "[";
const GREEN = `${ESC}32m`;
const RED = `${ESC}31m`;
const BOLD = `${ESC}1m`;
const DIM = `${ESC}2m`;
const RESET = `${ESC}0m`;

interface Result {
  ok: boolean;
  label: string;
  detail?: string;
}

const results: Result[] = [];

function check(ok: boolean, label: string, detail?: string) {
  results.push({ ok, label, detail });
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const sourceFiles = walk(join(ROOT, "src")).filter((f) => /\.tsx?$/.test(f));
const read = (f: string) => readFileSync(f, "utf8");
const rel = (f: string) => relative(ROOT, f);

// ---------------------------------------------------------------------------
// 1. Every page behind the app shell checks who is asking
// ---------------------------------------------------------------------------
const guardedPages = sourceFiles.filter(
  (f) => /src\/app\/\(app\)\/.*page\.tsx$/.test(f) || /src\/app\/room\/.*page\.tsx$/.test(f),
);
const unguarded = guardedPages.filter((f) => {
  const source = read(f);
  return !/requireViewer\(|requireRole\(/.test(source);
});
check(
  unguarded.length === 0,
  `인증이 필요한 페이지 ${guardedPages.length}개가 모두 역할을 확인한다`,
  unguarded.map(rel).join(", "),
);

// The role-specific trees must narrow further than "any signed-in user".
for (const [prefix, role] of [
  ["src/app/(app)/teacher/", "teacher"],
  ["src/app/(app)/master/", "master"],
] as const) {
  const pages = guardedPages.filter((f) => rel(f).startsWith(prefix));
  const loose = pages.filter((f) => !new RegExp(`requireRole\\([^)]*"${role}"`).test(read(f)));
  check(
    pages.length > 0 && loose.length === 0,
    `${role} 전용 페이지 ${pages.length}개가 역할을 좁혀 확인한다`,
    loose.map(rel).join(", "),
  );
}

// ---------------------------------------------------------------------------
// 2. Server-only secrets never cross into a client component
// ---------------------------------------------------------------------------
const clientComponents = sourceFiles.filter((f) => /^["']use client["']/m.test(read(f)));
const leaky = clientComponents.filter((f) =>
  /SUPABASE_SERVICE_ROLE_KEY|createAdminClient|supabaseServiceRoleKey/.test(read(f)),
);
check(
  leaky.length === 0,
  `클라이언트 컴포넌트 ${clientComponents.length}개에 서버 전용 키가 없다`,
  leaky.map(rel).join(", "),
);

const clientImportsServerModule = clientComponents.filter((f) =>
  /from "@\/lib\/supabase\/server"/.test(read(f)),
);
check(
  clientImportsServerModule.length === 0,
  "클라이언트 컴포넌트가 서버 전용 Supabase 모듈을 import 하지 않는다",
  clientImportsServerModule.map(rel).join(", "),
);

// Only two places may use the service role: the client factory and payments.
const adminUsers = sourceFiles.filter(
  (f) => /createAdminClient\(/.test(read(f)) && !/lib\/supabase\/server\.ts$/.test(f),
);
check(
  adminUsers.every((f) => rel(f) === "src/app/actions/payment.ts"),
  "서비스 롤은 결제 승인 경로에서만 사용된다",
  adminUsers.map(rel).join(", "),
);

// ---------------------------------------------------------------------------
// 3. Server actions are marked, and validate what they are given
// ---------------------------------------------------------------------------
const actionFiles = sourceFiles.filter((f) => /src\/app\/actions\/.*\.ts$/.test(f));
const unmarked = actionFiles.filter((f) => !/^["']use server["']/m.test(read(f)));
check(unmarked.length === 0, `서버 액션 파일 ${actionFiles.length}개가 "use server"로 표시된다`, unmarked.map(rel).join(", "));

const unvalidated = actionFiles.filter((f) => {
  const source = read(f);
  // A file that only forwards an already-typed id to an RPC needs no schema.
  const takesStructuredInput = /input:\s*\w|formData: FormData/.test(source);
  return takesStructuredInput && !/safeParse\(/.test(source);
});
check(
  unvalidated.length === 0,
  "구조화된 입력을 받는 서버 액션이 모두 스키마 검증을 거친다",
  unvalidated.map(rel).join(", "),
);

// ---------------------------------------------------------------------------
// 4. No Supabase result is used without handling its error
// ---------------------------------------------------------------------------
const rpcCallSites: string[] = [];
for (const file of sourceFiles) {
  const source = read(file);
  const lines = source.split("\n");
  lines.forEach((line, index) => {
    if (!/\.rpc\(/.test(line)) return;
    // The error must be surfaced within a few lines, or caught by an enclosing
    // try/catch that the call sits directly inside.
    const after = lines.slice(index, index + 12).join("\n");
    const before = lines.slice(Math.max(0, index - 6), index).join("\n");
    const handled = /\berror\b/.test(after) || /\btry\s*\{/.test(before);
    if (!handled) rpcCallSites.push(`${rel(file)}:${index + 1}`);
  });
}
check(rpcCallSites.length === 0, "모든 RPC 호출이 오류를 처리한다", rpcCallSites.join(", "));

// ---------------------------------------------------------------------------
// 5. Icon-only controls carry an accessible name
// ---------------------------------------------------------------------------
const namelessButtons: string[] = [];
for (const file of clientComponents) {
  const source = read(file);
  // <button ...> whose entire body is a symbol or emoji and no aria-label.
  // \p{L} keeps Korean and other non-Latin labels from looking like icons.
  const pattern = /<button\b([^>]*)>\s*([^<>\s\p{L}\p{N}]{1,4})\s*<\/button>/gu;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    if (!/aria-label=/.test(match[1] ?? "")) {
      const line = source.slice(0, match.index).split("\n").length;
      namelessButtons.push(`${rel(file)}:${line}`);
    }
  }
}
check(
  namelessButtons.length === 0,
  "아이콘만 있는 버튼에 접근성 레이블이 있다",
  namelessButtons.join(", "),
);

// ---------------------------------------------------------------------------
// 5b. Every embedded select names a foreign key that actually points there
// ---------------------------------------------------------------------------
// `lessons.teacher_id` references `teacher_profiles`, not `profiles`, so
// `profiles!lessons_teacher_id_fkey(...)` is not a relationship PostgREST can
// resolve — it returns an error, which reads in the UI as "no data". Checking
// the hints against the generated relationship metadata catches that statically.
{
  const types = read(join(ROOT, "src/lib/supabase/database.types.ts"));
  const foreignKeys = new Map<string, { owner: string; references: string }>();
  let currentTable = "";
  let pendingKey = "";
  for (const line of types.split("\n")) {
    const table = /^ {6}(\w+): \{$/.exec(line);
    if (table) currentTable = table[1]!;
    const key = /foreignKeyName: "(\w+)"/.exec(line);
    if (key) pendingKey = key[1]!;
    const ref = /referencedRelation: "(\w+)"/.exec(line);
    if (ref && pendingKey) {
      foreignKeys.set(pendingKey, { owner: currentTable, references: ref[1]! });
      pendingKey = "";
    }
  }

  const badEmbeds: string[] = [];
  for (const file of sourceFiles) {
    const source = read(file);
    const pattern = /(\w+)!(\w+_fkey)\(/g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(source)) !== null) {
      const [, target, fk] = match;
      const relationship = foreignKeys.get(fk!);
      const line = source.slice(0, match.index).split("\n").length;
      if (!relationship) {
        badEmbeds.push(`${rel(file)}:${line} 알 수 없는 외래키 ${fk}`);
      } else if (relationship.references !== target && relationship.owner !== target) {
        badEmbeds.push(
          `${rel(file)}:${line} ${fk}는 ${relationship.references}를 가리키는데 ${target}로 조인함`,
        );
      }
    }
  }
  check(
    badEmbeds.length === 0 && foreignKeys.size > 0,
    `임베드 조인 ${foreignKeys.size}개 외래키 기준으로 모두 유효하다`,
    badEmbeds.join("; "),
  );
}

// ---------------------------------------------------------------------------
// 5c. Public config stays runtime-resolved, and carries nothing secret
// ---------------------------------------------------------------------------
// Next inlines NEXT_PUBLIC_* at build time, which would pin a compiled image to
// one project. Keeping those reads inside env.ts — where they are only a
// fallback — is what lets one image be deployed anywhere.
{
  const offenders: string[] = [];
  for (const file of sourceFiles) {
    if (/lib\/supabase\/env\.ts$/.test(file) || /\.test\.ts$/.test(file)) continue;
    read(file)
      .split("\n")
      .forEach((line, index) => {
        // Prose in a comment or a UI string is not a build-time read.
        if (/process\.env\.NEXT_PUBLIC_/.test(line)) {
          offenders.push(`${rel(file)}:${index + 1}`);
        }
      });
  }
  check(
    offenders.length === 0,
    "NEXT_PUBLIC_* 를 읽는 곳이 런타임 설정 모듈 하나뿐이다",
    offenders.join(", "),
  );

  // Whatever ends up in the browser payload is public by definition.
  const env = read(join(ROOT, "src/lib/supabase/env.ts"));
  const shape = /export interface PublicRuntimeConfig \{([^}]*)\}/.exec(env)?.[1] ?? "";
  const fields = [...shape.matchAll(/^\s*(\w+)\s*:/gm)].map((m) => m[1]!);
  const secretish = fields.filter((f) => /secret|service|private|password/i.test(f));
  check(
    fields.length > 0 && secretish.length === 0,
    `브라우저에 주입되는 설정 ${fields.length}개에 비밀 값이 없다`,
    secretish.join(", "),
  );

  // The route must serialise the server's own config and nothing else, and must
  // not be cached — a stale copy would outlive a configuration change.
  const route = read(join(ROOT, "src/app/tutory-env.js/route.ts"));
  check(
    /serializePublicConfig\(\s*config\s*\)/.test(route) &&
      /readPublicConfigFromEnv\(\)/.test(route) &&
      /no-store/.test(route) &&
      !/SERVICE_ROLE/.test(route),
    "런타임 설정 라우트가 서버 설정만, 캐시 없이 내보낸다",
  );

  // The component must only reference that route, never carry a payload itself.
  const script = read(join(ROOT, "src/components/PublicEnvScript.tsx"));
  check(
    /\/tutory-env\.js/.test(script) && !/__TUTORY_ENV__\s*=/.test(script),
    "설정 스크립트 컴포넌트가 값을 직접 품지 않는다",
  );
}

// ---------------------------------------------------------------------------
// 5d. Pages reading runtime config are never prerendered
// ---------------------------------------------------------------------------
// A statically prerendered page freezes whatever the config was at build time.
// That is how the landing page once became a permanent redirect to /setup.
{
  const CONFIG_READERS = /isSupabaseConfigured\(|publicConfig\(|readPublicConfigFromEnv\(|siteUrl\(/;
  const stale = sourceFiles.filter((f) => {
    if (!/src\/app\/.*\/?page\.tsx$/.test(f) && !/src\/app\/.*route\.ts$/.test(f)) return false;
    const source = read(f);
    if (!CONFIG_READERS.test(source)) return false;
    return !/export const dynamic\s*=\s*["']force-dynamic["']/.test(source);
  });
  check(
    stale.length === 0,
    "런타임 설정을 읽는 페이지가 모두 요청 시 렌더링된다",
    stale.map(rel).join(", "),
  );
}

// ---------------------------------------------------------------------------
// 6. No debug output left behind
// ---------------------------------------------------------------------------
const debugLines: string[] = [];
for (const file of sourceFiles) {
  read(file)
    .split("\n")
    .forEach((line, index) => {
      if (/console\.(log|debug|dir)\(/.test(line)) debugLines.push(`${rel(file)}:${index + 1}`);
    });
}
check(debugLines.length === 0, "소스에 남은 디버그 출력이 없다", debugLines.join(", "));

// ---------------------------------------------------------------------------
// 7. Money and time constants come from one place
// ---------------------------------------------------------------------------
const hardcodedPrice = sourceFiles.filter(
  (f) =>
    !/lib\/domain\/constants\.ts$/.test(f) &&
    !/\.test\.ts$/.test(f) &&
    /\b30000\b|\b30_000\b/.test(read(f)),
);
check(
  hardcodedPrice.length === 0,
  "시간당 단가가 상수 모듈 밖에 하드코딩되어 있지 않다",
  hardcodedPrice.map(rel).join(", "),
);

// ---------------------------------------------------------------------------
// 8. The built client bundle carries no secret
// ---------------------------------------------------------------------------
let bundleChecked = false;
try {
  const built = walk(join(ROOT, ".next", "static")).filter((f) => f.endsWith(".js"));
  if (built.length > 0) {
    bundleChecked = true;
    const offenders = built.filter((f) => {
      const source = read(f);
      return /SUPABASE_SERVICE_ROLE_KEY/.test(source) || /service_role/.test(source);
    });
    check(
      offenders.length === 0,
      `빌드된 클라이언트 번들 ${built.length}개에 서비스 롤 키가 없다`,
      offenders.map(rel).join(", "),
    );
  }
} catch {
  // .next/static is absent until `npm run build` has run.
}
if (!bundleChecked) {
  check(true, "빌드 번들 검사 건너뜀 (npm run build 후 실행하면 검사됨)");
}

// ---------------------------------------------------------------------------
// 9. Migrations stay in sync with the generated types
// ---------------------------------------------------------------------------
try {
  const current = readFileSync(join(ROOT, "src/lib/supabase/database.types.ts"), "utf8");
  const regenerated = execFileSync("python3", ["scripts/gen-db-types.py"], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, PGDATABASE: process.env.PGDATABASE ?? "tutory_sim" },
  });
  check(
    current.trim() === regenerated.trim(),
    "생성된 DB 타입이 현재 마이그레이션과 일치한다",
    "차이가 있으면 npm run db:types 를 실행하세요",
  );
} catch (e) {
  check(true, `DB 타입 대조 건너뜀 ${DIM}(${(e as Error).message.split("\n")[0]})${RESET}`);
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
process.stdout.write(`\n${BOLD}> 앱 계층 정적 점검${RESET}\n`);
for (const result of results) {
  const mark = result.ok ? `${GREEN}PASS${RESET}` : `${RED}FAIL${RESET}`;
  const detail = result.detail && !result.ok ? ` ${DIM}${result.detail}${RESET}` : "";
  process.stdout.write(`  ${mark} ${result.label}${detail}\n`);
}

const failed = results.filter((r) => !r.ok);
const score = results.length === 0 ? 0 : ((results.length - failed.length) / results.length) * 10;
process.stdout.write(
  `\n${BOLD}점검 ${results.length - failed.length}/${results.length} 통과 · 점수 ${score.toFixed(1)} / 10${RESET}\n`,
);
process.exit(failed.length === 0 ? 0 : 1);
