/**
 * Plays a full platform lifecycle against a real database and reports a score.
 *
 * Usage:
 *   ./supabase/local/apply.sh tutory_sim
 *   npm run sim
 */
import { Sim } from "./harness";
import {
  actCancellations,
  actExpiry,
  actInvariants,
  actLesson,
  actMasterOnboarding,
  actSettlement,
  actStudentBooking,
  actTeacherResponds,
  actTeacherSetup,
} from "./scenarios";
import {
  actAccountDeletion,
  actChatRules,
  actCounterOffers,
  actCreditAdjustment,
  actMasterOversight,
  actMultipleTeachers,
  actNotifications,
  actRaces,
  actRoomWindows,
  actSettlementBoundaries,
  actTimezones,
} from "./scenarios-advanced";

const CONNECTION =
  process.env.SIM_DATABASE_URL ?? "postgresql://postgres@localhost:55432/tutory_sim";

const ESC = "[";
const GREEN = `${ESC}32m`;
const RED = `${ESC}31m`;
const DIM = `${ESC}2m`;
const BOLD = `${ESC}1m`;
const RESET = `${ESC}0m`;

async function main() {
  const sim = new Sim(CONNECTION);
  await sim.connect();

  // Start from a clean slate so the run is repeatable.
  await sim.admin(`
    truncate auth.users cascade;
    truncate payouts, payout_lessons, credit_ledger, payment_orders,
             webrtc_signals, notifications restart identity cascade;
  `);

  const acts: [string, () => Promise<unknown>][] = [];
  let cast!: Awaited<ReturnType<typeof actMasterOnboarding>>;
  let requests!: Awaited<ReturnType<typeof actStudentBooking>>;

  acts.push(["관리자: 플랫폼 개설", async () => (cast = await actMasterOnboarding(sim))]);
  acts.push(["선생님: 프로필·시간표 등록", () => actTeacherSetup(sim, cast)]);
  acts.push(["학생: 충전과 수업 신청", async () => (requests = await actStudentBooking(sim, cast))]);
  acts.push(["선생님: 신청 수락·거절", () => actTeacherResponds(sim, cast, requests)]);
  acts.push(["수업: 화상 수업 진행", () => actLesson(sim, cast)]);
  acts.push(["학생·선생님: 취소와 노쇼", () => actCancellations(sim, cast)]);
  acts.push(["관리자: 정산", () => actSettlement(sim, cast)]);
  acts.push(["시스템: 신청 만료 스윕", () => actExpiry(sim, cast)]);
  acts.push(["경합: 같은 시간대 동시 신청", () => actRaces(sim, cast)]);
  acts.push(["시간대: UTC 변환과 주간 반복", () => actTimezones(sim, cast)]);
  acts.push(["입장 창: 경계 시각", () => actRoomWindows(sim, cast)]);
  acts.push(["채팅·첨부: 접근 규칙", () => actChatRules(sim, cast)]);
  acts.push(["알림: 전달 대상", () => actNotifications(sim, cast)]);
  acts.push(["학생: 여러 선생님 동시 수강", () => actMultipleTeachers(sim, cast)]);
  acts.push(["선생님: 대안 시간 제안", () => actCounterOffers(sim, cast)]);
  acts.push(["관리자: 수업시간 조정", () => actCreditAdjustment(sim, cast)]);
  acts.push(["정산: 기간 경계", () => actSettlementBoundaries(sim, cast)]);
  acts.push(["관리자: 전체 조회 권한", () => actMasterOversight(sim, cast)]);
  acts.push(["계정 삭제: 잔여 데이터", () => actAccountDeletion(sim)]);
  acts.push(["검증: 데이터 불변식", () => actInvariants(sim)]);

  for (const [name, run] of acts) {
    const before = sim.results.length;
    process.stdout.write(`\n${BOLD}> ${name}${RESET}\n`);
    try {
      await run();
    } catch (e) {
      sim.fail(`${name} 실행 중 예외`, (e as Error).message.split("\n")[0]);
    }
    for (const result of sim.results.slice(before)) {
      const mark = result.ok ? `${GREEN}PASS${RESET}` : `${RED}FAIL${RESET}`;
      const detail = result.detail ? ` ${DIM}${result.detail}${RESET}` : "";
      process.stdout.write(`  ${mark} ${result.label}${detail}\n`);
    }
  }

  const { total, passed, failed } = sim.summary();
  const score = total === 0 ? 0 : (passed / total) * 10;

  process.stdout.write(`\n${BOLD}${"-".repeat(64)}${RESET}\n`);
  if (failed.length > 0) {
    process.stdout.write(`${RED}${BOLD}실패한 검증 ${failed.length}건${RESET}\n`);
    for (const f of failed) {
      process.stdout.write(`  ${RED}FAIL${RESET} ${f.label}${f.detail ? ` - ${f.detail}` : ""}\n`);
    }
    process.stdout.write("\n");
  }
  if (sim.findings.length > 0) {
    process.stdout.write(`${BOLD}개선 메모${RESET}\n`);
    for (const note of sim.findings) process.stdout.write(`  - ${note}\n`);
    process.stdout.write("\n");
  }

  process.stdout.write(
    `${BOLD}검증 ${passed}/${total} 통과 · 점수 ${score.toFixed(1)} / 10${RESET}\n`,
  );

  await sim.close();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => {
  process.stderr.write(`시뮬레이션 실행 실패: ${(e as Error).stack}\n`);
  process.exit(1);
});
