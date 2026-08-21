import type { Metadata } from "next";
import { requireViewer } from "@/lib/auth";
import { Card, CardBody, CardHeader } from "@/components/ui";
import { SettingsForm } from "@/components/SettingsForm";
import { AvatarUploader } from "@/components/AvatarUploader";

export const metadata: Metadata = { title: "계정 설정" };
export const dynamic = "force-dynamic";

const ROLE_LABELS = { student: "학생", teacher: "선생님", master: "관리자" } as const;

export default async function SettingsPage() {
  const viewer = await requireViewer();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <h1 className="text-2xl font-bold">계정 설정</h1>
        <p className="mt-1 text-muted">
          {viewer.email} · {ROLE_LABELS[viewer.profile.role]} 계정
        </p>
      </header>

      <Card>
        <CardHeader title="프로필 사진" />
        <CardBody>
          <AvatarUploader
            userId={viewer.id}
            name={viewer.profile.full_name}
            avatarUrl={viewer.profile.avatar_url}
          />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="프로필" />
        <CardBody>
          <SettingsForm profile={viewer.profile} />
        </CardBody>
      </Card>
    </div>
  );
}
