import { describe, expect, it } from "vitest";
import {
  DomainError,
  EMPTY_WALLET,
  acceptBookingRequest,
  assertValidRubric,
  availableMinutes,
  billableMinutes,
  cancellationOutcome,
  canJoinRoom,
  canTransition,
  credit,
  expandWeeklyPlan,
  findConflict,
  findUnavailable,
  hold,
  isExpired,
  minutesToKrw,
  payoutKrw,
  periodOf,
  planTotalMinutes,
  quoteBooking,
  refund,
  releaseBookingRequest,
  releaseHold,
  roomState,
  rubricAverage,
  settleHold,
  settleTeachers,
  submitBookingRequest,
  summarize,
  topupMinutes,
  topupPriceKrw,
  type BookingContext,
  type SettleableLesson,
  type WeeklyPlan,
} from "./index";

function expectCode(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(DomainError);
    expect((e as DomainError).code).toBe(code);
    return;
  }
  throw new Error(`expected DomainError(${code}) but nothing was thrown`);
}

describe("pricing", () => {
  it("charges 30,000 KRW per hour", () => {
    expect(topupPriceKrw(1)).toBe(30_000);
    expect(topupPriceKrw(5)).toBe(150_000);
    expect(topupMinutes(3)).toBe(180);
  });

  it("rejects sub-hour and fractional top-ups", () => {
    expectCode(() => topupPriceKrw(0), "INVALID_TOPUP");
    expectCode(() => topupPriceKrw(0.5), "INVALID_TOPUP");
    expectCode(() => topupPriceKrw(-2), "INVALID_TOPUP");
    expectCode(() => topupPriceKrw(1.5), "INVALID_TOPUP");
    expectCode(() => topupPriceKrw(1000), "INVALID_TOPUP");
  });

  it("values partial hours proportionally", () => {
    expect(minutesToKrw(30)).toBe(15_000);
    expect(minutesToKrw(90)).toBe(45_000);
    expect(payoutKrw(90, 18_000)).toBe(27_000);
  });
});

describe("wallet", () => {
  it("tracks spendable vs held minutes", () => {
    const funded = credit(EMPTY_WALLET, 600).wallet;
    expect(availableMinutes(funded)).toBe(600);

    const held = hold(funded, 240).wallet;
    expect(held.balanceMinutes).toBe(600);
    expect(availableMinutes(held)).toBe(360);

    const spent = settleHold(held, 240).wallet;
    expect(spent.balanceMinutes).toBe(360);
    expect(spent.reservedMinutes).toBe(0);
  });

  it("refuses to hold more than is available", () => {
    const w = credit(EMPTY_WALLET, 120).wallet;
    const held = hold(w, 90).wallet;
    expectCode(() => hold(held, 60), "INSUFFICIENT_CREDIT");
  });

  it("reports the shortfall so the UI can size the top-up", () => {
    const w = credit(EMPTY_WALLET, 60).wallet;
    try {
      hold(w, 150);
      throw new Error("unreachable");
    } catch (e) {
      expect((e as DomainError).details).toMatchObject({ shortfallMinutes: 90 });
    }
  });

  it("round-trips a released hold back to full availability", () => {
    const w = credit(EMPTY_WALLET, 300).wallet;
    const held = hold(w, 120).wallet;
    const released = releaseHold(held, 120).wallet;
    expect(released).toEqual(w);
  });

  it("never lets a settle exceed the hold", () => {
    const w = hold(credit(EMPTY_WALLET, 300).wallet, 60).wallet;
    expectCode(() => settleHold(w, 120), "INSUFFICIENT_HOLD");
    expectCode(() => releaseHold(w, 120), "INSUFFICIENT_HOLD");
  });

  it("rejects non-integer and non-positive amounts", () => {
    expectCode(() => credit(EMPTY_WALLET, 0), "INSUFFICIENT_CREDIT");
    expectCode(() => credit(EMPTY_WALLET, 12.5), "INSUFFICIENT_CREDIT");
    expectCode(() => refund(EMPTY_WALLET, -30), "INSUFFICIENT_CREDIT");
  });
});

describe("weekly plan", () => {
  const base: WeeklyPlan = {
    durationMinutes: 60,
    weeks: 4,
    startDate: "2026-09-07", // a Monday
    slots: [
      { weekday: 1, startMinute: 600 }, // Mon 10:00Z
      { weekday: 3, startMinute: 600 }, // Wed 10:00Z
    ],
  };

  it("expands to sessions_per_week x weeks lessons", () => {
    const occ = expandWeeklyPlan(base);
    expect(occ).toHaveLength(8);
    expect(planTotalMinutes(base)).toBe(480);
    expect(occ[0]!.startsAt.toISOString()).toBe("2026-09-07T10:00:00.000Z");
    expect(occ[1]!.startsAt.toISOString()).toBe("2026-09-09T10:00:00.000Z");
    expect(occ[7]!.startsAt.toISOString()).toBe("2026-09-30T10:00:00.000Z");
  });

  it("returns occurrences in chronological order", () => {
    const occ = expandWeeklyPlan({ ...base, slots: [{ weekday: 5, startMinute: 60 }, { weekday: 0, startMinute: 60 }] });
    const times = occ.map((o) => o.startsAt.getTime());
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it("rolls a slot forward when its weekday precedes the start date", () => {
    // startDate is Monday; a Sunday slot lands on the following Sunday.
    const occ = expandWeeklyPlan({ ...base, weeks: 1, slots: [{ weekday: 0, startMinute: 540 }] });
    expect(occ[0]!.startsAt.toISOString()).toBe("2026-09-13T09:00:00.000Z");
  });

  it("enforces 30-minute granularity", () => {
    expectCode(() => expandWeeklyPlan({ ...base, durationMinutes: 45 }), "INVALID_DURATION");
    expectCode(() => expandWeeklyPlan({ ...base, durationMinutes: 20 }), "INVALID_DURATION");
    expectCode(() => expandWeeklyPlan({ ...base, durationMinutes: 300 }), "INVALID_DURATION");
    expect(() => expandWeeklyPlan({ ...base, durationMinutes: 30 })).not.toThrow();
    expect(() => expandWeeklyPlan({ ...base, durationMinutes: 90 })).not.toThrow();
  });

  it("rejects impossible plans", () => {
    expectCode(() => expandWeeklyPlan({ ...base, slots: [] }), "INVALID_SESSIONS_PER_WEEK");
    expectCode(() => expandWeeklyPlan({ ...base, weeks: 0 }), "INVALID_WEEKS");
    expectCode(() => expandWeeklyPlan({ ...base, weeks: 99 }), "INVALID_WEEKS");
    expectCode(
      () => expandWeeklyPlan({ ...base, slots: [{ weekday: 1, startMinute: 600 }, { weekday: 1, startMinute: 600 }] }),
      "DUPLICATE_SLOT",
    );
    expectCode(
      () => expandWeeklyPlan({ ...base, slots: [{ weekday: 1, startMinute: 600 }, { weekday: 1, startMinute: 630 }] }),
      "DUPLICATE_SLOT",
    );
    expectCode(() => expandWeeklyPlan({ ...base, slots: [{ weekday: 1, startMinute: 1410 }] }), "INVALID_SLOT");
    expectCode(() => expandWeeklyPlan({ ...base, startDate: "nope" }), "INVALID_SLOT");
  });

  it("allows back-to-back slots on the same day", () => {
    expect(() =>
      expandWeeklyPlan({
        ...base,
        durationMinutes: 30,
        slots: [
          { weekday: 2, startMinute: 600 },
          { weekday: 2, startMinute: 630 },
        ],
      }),
    ).not.toThrow();
  });
});

describe("conflicts and availability", () => {
  const occ = expandWeeklyPlan({
    durationMinutes: 60,
    weeks: 1,
    startDate: "2026-09-07",
    slots: [{ weekday: 1, startMinute: 600 }],
  });

  it("detects overlap but allows adjacency", () => {
    expect(
      findConflict(occ, [{ startsAt: new Date("2026-09-07T10:30:00Z"), durationMinutes: 60 }]),
    ).not.toBeNull();
    expect(
      findConflict(occ, [{ startsAt: new Date("2026-09-07T11:00:00Z"), durationMinutes: 60 }]),
    ).toBeNull();
    expect(
      findConflict(occ, [{ startsAt: new Date("2026-09-07T09:00:00Z"), durationMinutes: 60 }]),
    ).toBeNull();
  });

  it("requires the lesson to fit inside a declared window", () => {
    expect(findUnavailable(occ, [{ weekday: 1, startMinute: 540, endMinute: 720 }])).toHaveLength(0);
    expect(findUnavailable(occ, [{ weekday: 1, startMinute: 540, endMinute: 630 }])).toHaveLength(1);
    expect(findUnavailable(occ, [{ weekday: 2, startMinute: 0, endMinute: 1440 }])).toHaveLength(1);
    // No declared windows means the teacher has not restricted anything.
    expect(findUnavailable(occ, [])).toHaveLength(0);
  });
});

describe("booking request lifecycle", () => {
  const now = new Date("2026-09-01T00:00:00Z");
  const plan: WeeklyPlan = {
    durationMinutes: 60,
    weeks: 2,
    startDate: "2026-09-07",
    slots: [{ weekday: 1, startMinute: 600 }],
  };
  const ctx = (over: Partial<BookingContext> = {}): BookingContext => ({
    wallet: credit(EMPTY_WALLET, 600).wallet,
    studentBusy: [],
    teacherBusy: [],
    teacherAvailability: [{ weekday: 1, startMinute: 540, endMinute: 720 }],
    now,
    ...over,
  });

  it("quotes total minutes and boundary lessons", () => {
    const q = quoteBooking(plan, ctx());
    expect(q.totalMinutes).toBe(120);
    expect(q.sessionsPerWeek).toBe(1);
    expect(q.firstLessonAt.toISOString()).toBe("2026-09-07T10:00:00.000Z");
    expect(q.lastLessonAt.toISOString()).toBe("2026-09-14T10:00:00.000Z");
  });

  it("blocks a booking the wallet cannot cover", () => {
    expectCode(() => quoteBooking(plan, ctx({ wallet: credit(EMPTY_WALLET, 60).wallet })), "INSUFFICIENT_CREDIT");
  });

  it("blocks double-booking either calendar", () => {
    expectCode(
      () => quoteBooking(plan, ctx({ studentBusy: [{ startsAt: new Date("2026-09-07T10:00:00Z"), durationMinutes: 30 }] })),
      "SLOT_CONFLICT",
    );
    expectCode(
      () => quoteBooking(plan, ctx({ teacherBusy: [{ startsAt: new Date("2026-09-14T10:30:00Z"), durationMinutes: 60 }] })),
      "SLOT_CONFLICT",
    );
  });

  it("blocks slots outside the teacher's hours and in the past", () => {
    expectCode(
      () => quoteBooking(plan, ctx({ teacherAvailability: [{ weekday: 1, startMinute: 0, endMinute: 540 }] })),
      "OUTSIDE_AVAILABILITY",
    );
    expectCode(() => quoteBooking(plan, ctx({ now: new Date("2026-10-01T00:00:00Z") })), "INVALID_SLOT");
  });

  it("holds on submit and spends on accept", () => {
    const c = ctx();
    const submitted = submitBookingRequest(plan, c);
    expect(submitted.mutation.wallet.reservedMinutes).toBe(120);
    expect(availableMinutes(submitted.mutation.wallet)).toBe(480);

    const accepted = acceptBookingRequest(submitted.mutation.wallet, 120);
    expect(accepted.wallet.balanceMinutes).toBe(480);
    expect(accepted.wallet.reservedMinutes).toBe(0);
  });

  it("returns the hold on decline, withdraw and expiry", () => {
    for (const to of ["declined", "withdrawn", "expired"] as const) {
      const submitted = submitBookingRequest(plan, ctx());
      const released = releaseBookingRequest(submitted.mutation.wallet, 120, "pending", to);
      expect(released.wallet.reservedMinutes).toBe(0);
      expect(released.wallet.balanceMinutes).toBe(600);
    }
  });

  it("refuses to answer a request twice", () => {
    expectCode(() => acceptBookingRequest(credit(EMPTY_WALLET, 600).wallet, 120, "accepted"), "ILLEGAL_TRANSITION");
    expectCode(
      () => releaseBookingRequest(credit(EMPTY_WALLET, 600).wallet, 120, "declined", "withdrawn"),
      "ILLEGAL_TRANSITION",
    );
  });

  it("never lets a request outlive the lesson it books", () => {
    const soon: WeeklyPlan = { ...plan, weeks: 1, startDate: "2026-09-01" };
    const submitted = submitBookingRequest(soon, ctx());
    expect(submitted.expiresAt.getTime()).toBeLessThanOrEqual(submitted.quote.firstLessonAt.getTime());
    expect(isExpired(submitted.expiresAt, new Date("2026-09-08T00:00:00Z"))).toBe(true);
    expect(isExpired(submitted.expiresAt, now)).toBe(false);
  });

  it("two pending requests cannot promise the same minutes", () => {
    const c = ctx({ wallet: credit(EMPTY_WALLET, 120).wallet });
    const first = submitBookingRequest(plan, c);
    const second = { ...c, wallet: first.mutation.wallet };
    expectCode(
      () => submitBookingRequest({ ...plan, startDate: "2026-09-21" }, second),
      "INSUFFICIENT_CREDIT",
    );
  });
});

describe("room access", () => {
  const lesson = { startsAt: new Date("2026-09-07T10:00:00Z"), durationMinutes: 60 };

  it("opens 10 minutes early and closes 15 minutes after the end", () => {
    expect(canJoinRoom(lesson, "scheduled", new Date("2026-09-07T09:49:00Z"))).toBe(false);
    expect(canJoinRoom(lesson, "scheduled", new Date("2026-09-07T09:50:00Z"))).toBe(true);
    expect(canJoinRoom(lesson, "live", new Date("2026-09-07T11:15:00Z"))).toBe(true);
    expect(canJoinRoom(lesson, "live", new Date("2026-09-07T11:16:00Z"))).toBe(false);
  });

  it("never opens for a finished or cancelled lesson", () => {
    expect(canJoinRoom(lesson, "completed", new Date("2026-09-07T10:10:00Z"))).toBe(false);
    expect(canJoinRoom(lesson, "canceled_by_student", new Date("2026-09-07T10:10:00Z"))).toBe(false);
  });

  it("reports how long until the room opens", () => {
    const state = roomState(lesson, new Date("2026-09-07T09:20:00Z"));
    expect(state.phase).toBe("too_early");
    if (state.phase === "too_early") expect(state.msUntilOpen).toBe(30 * 60_000);
  });
});

describe("lesson state machine", () => {
  it("only allows forward transitions", () => {
    expect(canTransition("scheduled", "live")).toBe(true);
    expect(canTransition("live", "completed")).toBe(true);
    expect(canTransition("completed", "live")).toBe(false);
    expect(canTransition("scheduled", "completed")).toBe(false);
    expect(canTransition("canceled_by_student", "scheduled")).toBe(false);
  });
});

describe("cancellation policy", () => {
  const lesson = { startsAt: new Date("2026-09-07T10:00:00Z"), durationMinutes: 60 };

  it("refunds in full outside the 12-hour window", () => {
    const out = cancellationOutcome(lesson, "student", new Date("2026-09-06T20:00:00Z"));
    expect(out.refundMinutes).toBe(60);
    expect(out.lateCancel).toBe(false);
  });

  it("halves the refund inside the window", () => {
    const out = cancellationOutcome(lesson, "student", new Date("2026-09-07T08:00:00Z"));
    expect(out.refundMinutes).toBe(30);
    expect(out.forfeitedMinutes).toBe(30);
    expect(out.lateCancel).toBe(true);
  });

  it("rounds a late refund up to a whole 30-minute block", () => {
    const out = cancellationOutcome(
      { startsAt: lesson.startsAt, durationMinutes: 30 },
      "student",
      new Date("2026-09-07T08:00:00Z"),
    );
    expect(out.refundMinutes).toBe(30);
    expect(out.forfeitedMinutes).toBe(0);
  });

  it("always refunds the student when the teacher cancels", () => {
    const out = cancellationOutcome(lesson, "teacher", new Date("2026-09-07T09:59:00Z"));
    expect(out.refundMinutes).toBe(60);
    expect(out.status).toBe("canceled_by_teacher");
  });
});

describe("settlement", () => {
  const period = periodOf(2026, 9);
  const lessons: SettleableLesson[] = [
    { id: "l1", teacherId: "t1", studentId: "s1", startsAt: new Date("2026-09-03T10:00:00Z"), durationMinutes: 60, status: "completed", actualMinutes: 58 },
    { id: "l2", teacherId: "t1", studentId: "s2", startsAt: new Date("2026-09-10T10:00:00Z"), durationMinutes: 60, status: "completed", actualMinutes: 75 },
    { id: "l3", teacherId: "t1", studentId: "s1", startsAt: new Date("2026-09-17T10:00:00Z"), durationMinutes: 30, status: "no_show" },
    { id: "l4", teacherId: "t2", studentId: "s1", startsAt: new Date("2026-09-05T10:00:00Z"), durationMinutes: 90, status: "completed", actualMinutes: null },
    { id: "l5", teacherId: "t2", studentId: "s1", startsAt: new Date("2026-09-06T10:00:00Z"), durationMinutes: 60, status: "canceled_by_student" },
    { id: "l6", teacherId: "t1", studentId: "s1", startsAt: new Date("2026-10-01T10:00:00Z"), durationMinutes: 60, status: "completed" },
  ];

  it("pays for time taught, capped at the booking", () => {
    expect(billableMinutes(lessons[0]!)).toBe(58);
    expect(billableMinutes(lessons[1]!)).toBe(60);
    expect(billableMinutes(lessons[3]!)).toBe(90);
  });

  it("pays the full booking for a student no-show", () => {
    expect(billableMinutes(lessons[2]!)).toBe(30);
  });

  it("pays nothing for a cancelled lesson", () => {
    expect(billableMinutes(lessons[4]!)).toBe(0);
  });

  it("groups by teacher inside the period only", () => {
    const rows = settleTeachers(lessons, period, [{ teacherId: "t1", payoutKrwPerHour: 20_000 }]);
    expect(rows).toHaveLength(2);
    const t1 = rows.find((r) => r.teacherId === "t1")!;
    expect(t1.billableMinutes).toBe(148);
    expect(t1.lessonCount).toBe(3);
    expect(t1.studentCount).toBe(2);
    expect(t1.lessonIds).toEqual(["l1", "l2", "l3"]);
    expect(t1.payoutKrw).toBe(Math.round((148 / 60) * 20_000));

    const t2 = rows.find((r) => r.teacherId === "t2")!;
    expect(t2.payoutKrwPerHour).toBe(18_000);
    expect(t2.payoutKrw).toBe(27_000);
    expect(t2.grossRevenueKrw).toBe(45_000);
    expect(t2.platformMarginKrw).toBe(18_000);
  });

  it("summarizes revenue, payout and margin", () => {
    const rows = settleTeachers(lessons, period);
    const s = summarize(rows);
    expect(s.teacherCount).toBe(2);
    expect(s.billableMinutes).toBe(238);
    expect(s.grossRevenueKrw).toBe(s.payoutKrw + s.platformMarginKrw);
    expect(s.marginRate).toBeCloseTo(0.4, 5);
  });

  it("returns nothing when no lesson is billable", () => {
    expect(settleTeachers([lessons[4]!], period)).toEqual([]);
    expect(summarize([]).marginRate).toBe(0);
  });
});

describe("feedback rubric", () => {
  it("accepts 1-5 integers and averages the given ones", () => {
    expect(() => assertValidRubric({ fluency: 4, grammar: 5 })).not.toThrow();
    expect(rubricAverage({ fluency: 4, grammar: 5 })).toBe(4.5);
    expect(rubricAverage({})).toBeNull();
  });

  it("rejects out-of-range scores", () => {
    expectCode(() => assertValidRubric({ fluency: 0 }), "INVALID_RUBRIC");
    expectCode(() => assertValidRubric({ grammar: 6 }), "INVALID_RUBRIC");
    expectCode(() => assertValidRubric({ vocabulary: 3.5 }), "INVALID_RUBRIC");
  });
});
