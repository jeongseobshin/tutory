"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { Avatar } from "@/components/ui";
import { signOutAction } from "@/app/actions/auth";
import { NotificationBell } from "@/components/NotificationBell";
import { NextLessonBanner, type NextLesson } from "@/components/NextLessonBanner";
import type { Role } from "@/lib/domain";
import { formatMinutes } from "@/lib/domain";

export interface NavItem {
  href: string;
  label: string;
  icon: string;
}

export const NAV_BY_ROLE: Record<Role, NavItem[]> = {
  student: [
    { href: "/teachers", label: "선생님 찾기", icon: "🔍" },
    { href: "/lessons", label: "내 수업", icon: "🎧" },
    { href: "/wallet", label: "결제", icon: "💳" },
  ],
  teacher: [
    { href: "/teacher/requests", label: "수업 신청", icon: "📥" },
    { href: "/teacher/schedule", label: "내 일정", icon: "📅" },
    { href: "/teacher/students", label: "학생", icon: "🎓" },
    { href: "/teacher/earnings", label: "정산", icon: "💰" },
    { href: "/teacher/profile", label: "프로필", icon: "👤" },
  ],
  master: [
    { href: "/master", label: "대시보드", icon: "📊" },
    { href: "/master/teachers", label: "선생님", icon: "🧑‍🏫" },
    { href: "/master/students", label: "학생", icon: "🎓" },
    { href: "/master/payouts", label: "정산", icon: "💰" },
  ],
};

export function AppShell({
  role,
  name,
  avatar,
  balanceMinutes,
  userId,
  timezone,
  nextLesson,
  children,
}: {
  role: Role;
  name: string;
  avatar: string | null;
  balanceMinutes: number | null;
  userId: string;
  timezone: string;
  nextLesson: NextLesson | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const items = NAV_BY_ROLE[role];

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className="min-h-dvh">
      {nextLesson && role !== "master" ? (
        <NextLessonBanner
          lesson={nextLesson}
          timezone={timezone}
          role={role === "teacher" ? "teacher" : "student"}
        />
      ) : null}

      <header className="sticky top-0 z-40 border-b border-app surface/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
          <Link
            href="/dashboard"
            className="shrink-0 text-lg font-black tracking-tight text-brand-700 dark:text-brand-300"
          >
            Tutory
          </Link>

          <nav className="hidden flex-1 items-center gap-1 md:flex">
            {items.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "rounded-full px-3 py-1.5 text-sm font-semibold transition-colors",
                  isActive(item.href)
                    ? "bg-brand-50 text-brand-800 dark:bg-brand-950 dark:text-brand-200"
                    : "text-muted hover:surface-muted",
                )}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            {role === "student" && balanceMinutes !== null ? (
              <Link
                href="/wallet"
                className="hidden rounded-full surface-muted px-3 py-1.5 text-xs font-semibold sm:block"
              >
                잔여 {formatMinutes(balanceMinutes)}
              </Link>
            ) : null}

            <NotificationBell userId={userId} />

            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="계정 메뉴"
              >
                <Avatar name={name} src={avatar} size="sm" />
              </button>
              {menuOpen ? (
                <>
                  <button
                    type="button"
                    aria-hidden
                    tabIndex={-1}
                    className="fixed inset-0 z-10 cursor-default"
                    onClick={() => setMenuOpen(false)}
                  />
                  <div
                    role="menu"
                    className="absolute right-0 z-20 mt-2 w-52 overflow-hidden rounded-xl border border-app surface shadow-lg"
                  >
                    <div className="border-b border-app px-4 py-3">
                      <p className="truncate text-sm font-semibold">{name}</p>
                      <p className="text-xs text-muted">
                        {role === "student" ? "학생" : role === "teacher" ? "선생님" : "관리자"}
                      </p>
                    </div>
                    <Link
                      href="/settings"
                      role="menuitem"
                      onClick={() => setMenuOpen(false)}
                      className="block px-4 py-2.5 text-sm hover:surface-muted"
                    >
                      계정 설정
                    </Link>
                    <form action={signOutAction}>
                      <button
                        type="submit"
                        role="menuitem"
                        className="w-full px-4 py-2.5 text-left text-sm text-red-600 hover:surface-muted dark:text-red-400"
                      >
                        로그아웃
                      </button>
                    </form>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-24 pt-6 md:pb-10">{children}</main>

      {/* Mobile tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-app surface md:hidden">
        <ul className="mx-auto flex max-w-md">
          {items.slice(0, 5).map((item) => (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                className={cn(
                  "flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium",
                  isActive(item.href) ? "text-brand-600 dark:text-brand-400" : "text-muted",
                )}
              >
                <span aria-hidden className="text-base">
                  {item.icon}
                </span>
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
