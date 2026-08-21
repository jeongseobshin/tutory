import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PublicEnvScript } from "@/components/PublicEnvScript";

export const metadata: Metadata = {
  title: {
    default: "Tutory · 화상 영어 튜터링",
    template: "%s · Tutory",
  },
  description:
    "원하는 선생님을 골라 일정을 제안하고, 화상 수업을 듣고, 피드백으로 복습하는 1:1 영어 튜터링 플랫폼.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#101215" },
  ],
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <head>
        <PublicEnvScript />
      </head>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
