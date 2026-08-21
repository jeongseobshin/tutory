import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui";
import { TeacherProfileForm } from "@/components/teacher/TeacherProfileForm";
import { AvailabilityEditor } from "@/components/teacher/AvailabilityEditor";
import { formatKrw } from "@/lib/domain";
import type { AvailabilityWindow } from "@/lib/domain";

export const metadata: Metadata = { title: "프로필" };
export const dynamic = "force-dynamic";

export default async function TeacherProfilePage() {
  const viewer = await requireRole("teacher");
  const supabase = await createClient();

  const { data: availabilityRows } = await supabase
    .from("teacher_availability")
    .select("*")
    .eq("teacher_id", viewer.id);

  const availability: AvailabilityWindow[] = (availabilityRows ?? []).map((row) => ({
    weekday: row.weekday,
    startMinute: row.start_minute,
    endMinute: row.end_minute,
  }));

  if (!viewer.teacher) {
    return (
      <Alert tone="error">선생님 프로필을 불러오지 못했습니다. 다시 로그인해 주세요.</Alert>
    );
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold">프로필</h1>
        <p className="mt-1 text-muted">
          정산 단가는 시간당 {formatKrw(viewer.teacher.payout_krw_per_hour)}입니다. 변경은 관리자에게
          문의해 주세요.
        </p>
      </header>

      <Card>
        <CardHeader title="수업 가능 시간" description="학생은 이 시간 안에서만 수업을 신청할 수 있습니다." />
        <CardBody>
          <AvailabilityEditor initial={availability} timezone={viewer.profile.timezone} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="선생님 소개" />
        <CardBody>
          <TeacherProfileForm teacher={viewer.teacher} />
        </CardBody>
      </Card>
    </div>
  );
}
