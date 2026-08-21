import { requireViewer } from "@/lib/auth";
import { AppShell } from "@/components/AppShell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireViewer();
  return (
    <AppShell
      role={viewer.profile.role}
      name={viewer.profile.full_name}
      avatar={viewer.profile.avatar_url}
      balanceMinutes={viewer.wallet ? viewer.wallet.balance_minutes - viewer.wallet.reserved_minutes : null}
      userId={viewer.id}
    >
      {children}
    </AppShell>
  );
}
