"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { setAvatarAction } from "@/app/actions/auth";
import { Alert, Avatar, Button } from "@/components/ui";

const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPTED = ["image/png", "image/jpeg", "image/webp", "image/gif"];

export function AvatarUploader({
  userId,
  name,
  avatarUrl,
}: {
  userId: string;
  name: string;
  avatarUrl: string | null;
}) {
  const router = useRouter();
  const supabase = createClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(avatarUrl);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [pending, start] = useTransition();

  async function upload(file: File) {
    setError(null);
    if (!ACCEPTED.includes(file.type)) {
      setError("PNG, JPEG, WebP, GIF 이미지만 올릴 수 있습니다.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("이미지는 5MB 이하여야 합니다.");
      return;
    }

    setUploading(true);
    const localUrl = URL.createObjectURL(file);
    setPreview(localUrl);

    // The storage policy requires the first path segment to be the user's id.
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "png";
    const path = `${userId}/${crypto.randomUUID()}.${extension}`;

    const { error: uploadError } = await supabase.storage
      .from("avatars")
      .upload(path, file, { contentType: file.type, upsert: false });

    if (uploadError) {
      setUploading(false);
      setPreview(avatarUrl);
      setError(`업로드 실패: ${uploadError.message}`);
      return;
    }

    const {
      data: { publicUrl },
    } = supabase.storage.from("avatars").getPublicUrl(path);

    start(async () => {
      const result = await setAvatarAction(publicUrl);
      setUploading(false);
      if (!result.ok) {
        setError(result.message);
        setPreview(avatarUrl);
        return;
      }
      setPreview(publicUrl);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <Avatar name={name} src={preview} size="xl" />
      <div className="space-y-2">
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPTED.join(",")}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file);
            e.target.value = "";
          }}
        />
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={uploading || pending}
            onClick={() => fileRef.current?.click()}
          >
            {uploading || pending ? "올리는 중…" : "사진 변경"}
          </Button>
          {preview ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={uploading || pending}
              onClick={() => {
                setError(null);
                start(async () => {
                  const result = await setAvatarAction(null);
                  if (!result.ok) {
                    setError(result.message);
                    return;
                  }
                  setPreview(null);
                  router.refresh();
                });
              }}
            >
              삭제
            </Button>
          ) : null}
        </div>
        <p className="text-xs text-muted">PNG · JPEG · WebP · GIF, 5MB 이하</p>
        {error ? <Alert tone="error">{error}</Alert> : null}
      </div>
    </div>
  );
}
