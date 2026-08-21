import { DomainError } from "./errors";
import type { LedgerReason, Wallet } from "./types";

export interface LedgerEntry {
  reason: LedgerReason;
  /** Signed change to `balanceMinutes`. */
  deltaMinutes: number;
  /** Signed change to `reservedMinutes`. */
  deltaReservedMinutes: number;
  balanceAfter: number;
  reservedAfter: number;
}

export interface WalletMutation {
  wallet: Wallet;
  entry: LedgerEntry;
}

export const EMPTY_WALLET: Wallet = { balanceMinutes: 0, reservedMinutes: 0 };

/**
 * Minutes the student may still commit to a new booking.
 * Held minutes belong to booking requests that are still awaiting a teacher's answer,
 * so they are unavailable even though they have not been spent yet.
 */
export function availableMinutes(wallet: Wallet): number {
  return wallet.balanceMinutes - wallet.reservedMinutes;
}

function apply(
  wallet: Wallet,
  reason: LedgerReason,
  deltaMinutes: number,
  deltaReservedMinutes: number,
): WalletMutation {
  const next: Wallet = {
    balanceMinutes: wallet.balanceMinutes + deltaMinutes,
    reservedMinutes: wallet.reservedMinutes + deltaReservedMinutes,
  };
  if (next.balanceMinutes < 0 || next.reservedMinutes < 0) {
    throw new DomainError("INSUFFICIENT_CREDIT", "잔여 수업시간이 부족합니다.", {
      wallet,
      deltaMinutes,
      deltaReservedMinutes,
    });
  }
  if (next.reservedMinutes > next.balanceMinutes) {
    throw new DomainError("INSUFFICIENT_CREDIT", "예약 가능한 수업시간을 초과했습니다.", {
      wallet,
      deltaMinutes,
      deltaReservedMinutes,
    });
  }
  return {
    wallet: next,
    entry: {
      reason,
      deltaMinutes,
      deltaReservedMinutes,
      balanceAfter: next.balanceMinutes,
      reservedAfter: next.reservedMinutes,
    },
  };
}

/** Student paid — grant lesson minutes. */
export function credit(wallet: Wallet, minutes: number, reason: LedgerReason = "topup"): WalletMutation {
  requirePositive(minutes);
  return apply(wallet, reason, minutes, 0);
}

/** Throws INSUFFICIENT_CREDIT (with the shortfall attached) if the wallet cannot cover `minutes`. */
export function assertSufficientCredit(wallet: Wallet, minutes: number): void {
  requirePositive(minutes);
  const available = availableMinutes(wallet);
  if (available < minutes) {
    throw new DomainError(
      "INSUFFICIENT_CREDIT",
      "잔여 수업시간이 부족합니다. 결제 탭에서 시간을 충전해 주세요.",
      { required: minutes, available, shortfallMinutes: minutes - available },
    );
  }
}

/**
 * Student submitted a booking request: fence off the minutes so a second request
 * cannot promise the same time twice while the first is still pending.
 */
export function hold(wallet: Wallet, minutes: number): WalletMutation {
  assertSufficientCredit(wallet, minutes);
  return apply(wallet, "booking_hold", 0, minutes);
}

/** Teacher declined, request expired, or the student withdrew — give the hold back. */
export function releaseHold(wallet: Wallet, minutes: number): WalletMutation {
  requirePositive(minutes);
  if (wallet.reservedMinutes < minutes) {
    throw new DomainError("INSUFFICIENT_HOLD", "해제할 예약 시간이 올바르지 않습니다.", {
      required: minutes,
      reserved: wallet.reservedMinutes,
    });
  }
  return apply(wallet, "hold_release", 0, -minutes);
}

/**
 * Teacher accepted — the held minutes become spent. Balance and hold drop together,
 * so this can never take the wallet negative.
 */
export function settleHold(wallet: Wallet, minutes: number): WalletMutation {
  requirePositive(minutes);
  if (wallet.reservedMinutes < minutes) {
    throw new DomainError("INSUFFICIENT_HOLD", "확정할 예약 시간이 올바르지 않습니다.", {
      required: minutes,
      reserved: wallet.reservedMinutes,
    });
  }
  return apply(wallet, "lesson_charge", -minutes, -minutes);
}

/** Cancellation refund — minutes flow back into the spendable balance. */
export function refund(wallet: Wallet, minutes: number): WalletMutation {
  requirePositive(minutes);
  return apply(wallet, "cancel_refund", minutes, 0);
}

function requirePositive(minutes: number): void {
  if (!Number.isInteger(minutes) || minutes <= 0) {
    throw new DomainError("INSUFFICIENT_CREDIT", "수업시간은 1분 이상의 정수여야 합니다.", { minutes });
  }
}
