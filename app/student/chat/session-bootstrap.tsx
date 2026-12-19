"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createRetSession } from "@/services/chat-service";

export default function SessionBootstrap() {
  const router = useRouter();
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const initialize = async () => {
      // The chat page permits a verified first-time student without an app
      // profile, but FastAPI requires that profile before issuing a session.
      // Sync only when no profile exists so established users don't pay for
      // the full account-sync path on every new chat.
      const profileResponse = await fetch("/api/user/profile", { cache: "no-store" });
      if (profileResponse.status === 404) {
        const syncResponse = await fetch("/api/auth/sync", {
          method: "POST",
          cache: "no-store",
        });
        if (!syncResponse.ok) {
          const payload = await syncResponse.json().catch(() => ({}));
          throw new Error(payload.error || "Could not create your student profile");
        }
      } else if (!profileResponse.ok) {
        const payload = await profileResponse.json().catch(() => ({}));
        throw new Error(payload.error || "Could not verify your student profile");
      }

      return createRetSession();
    };

    initialize()
      .then((sessionId) => router.replace(`/student/chat/${encodeURIComponent(sessionId)}`))
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : "Could not start chat");
      });
  }, [router]);

  if (error) {
    return <div role="alert" className="p-6 text-red-700">{error}</div>;
  }
  return <div className="p-6">Starting chat…</div>;
}
