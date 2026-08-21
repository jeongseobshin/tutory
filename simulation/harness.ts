/**
 * Simulation harness.
 *
 * Drives the real database — the same SQL functions the app's server actions
 * call — with `auth.uid()` and the `authenticated` role faked per statement, so
 * every step passes through the same RLS policies a browser would hit. Nothing
 * here re-implements business logic; if a rule is wrong in SQL, the simulation
 * fails.
 */
import { Client } from "pg";

export interface Actor {
  id: string;
  email: string;
  name: string;
  role: "student" | "teacher" | "master";
}

export interface StepResult {
  ok: boolean;
  label: string;
  detail?: string;
}

export class Sim {
  private client: Client;
  readonly results: StepResult[] = [];
  readonly findings: string[] = [];

  constructor(connectionString: string) {
    this.client = new Client({ connectionString });
  }

  async connect() {
    await this.client.connect();
  }

  async close() {
    await this.client.end();
  }

  /** Run as the database owner: setup, time travel, and cross-user reads. */
  async admin<T = unknown>(sql: string, params: unknown[] = []): Promise<T[]> {
    await this.client.query("reset role");
    const result = await this.client.query(sql, params);
    return result.rows as T[];
  }

  /** Run exactly as a signed-in browser client would. */
  async as<T = unknown>(actor: Actor, sql: string, params: unknown[] = []): Promise<T[]> {
    await this.client.query("reset role");
    await this.client.query("select set_config('request.jwt.claim.sub', $1, false)", [actor.id]);
    await this.client.query("set role authenticated");
    try {
      const result = await this.client.query(sql, params);
      return result.rows as T[];
    } finally {
      await this.client.query("reset role");
    }
  }

  /** Asserts the statement fails, and that the message carries `expectedCode`. */
  async expectFailure(
    actor: Actor,
    sql: string,
    params: unknown[],
    expectedCode: string,
    label: string,
  ): Promise<void> {
    try {
      await this.as(actor, sql, params);
      this.fail(label, "요청이 거부되어야 하는데 성공했습니다");
    } catch (e) {
      const message = (e as Error).message;
      if (message.includes(expectedCode)) {
        this.pass(label, expectedCode);
      } else {
        this.fail(label, `기대한 오류 "${expectedCode}", 실제 "${message.split("\n")[0]}"`);
      }
    }
  }

  check(condition: boolean, label: string, detail?: string): boolean {
    if (condition) this.pass(label, detail);
    else this.fail(label, detail);
    return condition;
  }

  equals(actual: unknown, expected: unknown, label: string): boolean {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    return this.check(ok, label, ok ? undefined : `기대값 ${JSON.stringify(expected)}, 실제 ${JSON.stringify(actual)}`);
  }

  pass(label: string, detail?: string) {
    this.results.push({ ok: true, label, detail });
  }

  fail(label: string, detail?: string) {
    this.results.push({ ok: false, label, detail });
  }

  /** A usability or design observation that is not a hard failure. */
  finding(text: string) {
    this.findings.push(text);
  }

  // ---------------------------------------------------------------- factories
  async createUser(
    email: string,
    name: string,
    role: Actor["role"],
    timezone = "Asia/Seoul",
  ): Promise<Actor> {
    const [row] = await this.admin<{ id: string }>(
      `insert into auth.users (email, raw_user_meta_data)
       values ($1, jsonb_build_object('role', $2::text, 'full_name', $3::text, 'timezone', $4::text))
       returning id`,
      [email, role, name, timezone],
    );
    return { id: row!.id, email, name, role };
  }

  /** Moves a lesson in time so room-window behaviour can be exercised. */
  async moveLesson(lessonId: string, sql: string): Promise<void> {
    await this.admin(`update lessons set starts_at = ${sql} where id = $1`, [lessonId]);
  }

  async wallet(studentId: string): Promise<{ balance_minutes: number; reserved_minutes: number }> {
    const [row] = await this.admin<{ balance_minutes: number; reserved_minutes: number }>(
      "select balance_minutes, reserved_minutes from wallets where student_id = $1",
      [studentId],
    );
    return row ?? { balance_minutes: 0, reserved_minutes: 0 };
  }

  summary() {
    const passed = this.results.filter((r) => r.ok).length;
    const failed = this.results.filter((r) => !r.ok);
    return { total: this.results.length, passed, failed };
  }
}

/** Next occurrence of `weekday` at least `minDays` from today, as YYYY-MM-DD (UTC). */
export function nextWeekday(weekday: number, minDays = 2): string {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  for (let offset = minDays; offset < minDays + 8; offset += 1) {
    const candidate = new Date(start.getTime() + offset * 86_400_000);
    if (candidate.getUTCDay() === weekday) return candidate.toISOString().slice(0, 10);
  }
  throw new Error("unreachable");
}
