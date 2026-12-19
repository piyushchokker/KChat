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

    createRetSession()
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
