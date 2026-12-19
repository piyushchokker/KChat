import type { DocumentMetadata, UploadedDocument } from "@/types";
import { backendFetch, backendJson } from "./backend-client";
const SHOULD_DEBUG_REGISTRAR_UPLOAD =
  process.env.NEXT_PUBLIC_DEBUG_REGISTRAR_UPLOAD === "true";

function logRegistrarUploadClientPayload(
  file: File,
  metadata: DocumentMetadata,
  metadataJson: string
) {
  const payloadPreview = {
    endpoint: "/api/documents/upload",
    method: "POST",
    file: {
      name: file.name,
      type: file.type || null,
      sizeBytes: file.size,
      lastModified: file.lastModified,
      lastModifiedIso:
        file.lastModified > 0 ? new Date(file.lastModified).toISOString() : null,
    },
    metadata,
    metadataJson,
  };

  console.log(
    "[Registrar Upload Debug] Client payload:\n" +
      JSON.stringify(payloadPreview, null, 2)
  );
}

/**
 * Upload a document through the unified backend.
 */
export async function uploadDocument(
  file: File,
  metadata: DocumentMetadata
): Promise<UploadedDocument> {
  const formData = new FormData();
  const metadataJson = JSON.stringify(metadata);
  formData.append("file", file);
  formData.append("metadata", metadataJson);

  if (SHOULD_DEBUG_REGISTRAR_UPLOAD) {
    logRegistrarUploadClientPayload(file, metadata, metadataJson);
  }

  const res = await backendFetch("/documents/upload", {
    method: "POST",
    body: formData,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => null) as
      | { detail?: unknown; error?: unknown; message?: unknown } | null;
    const message = err?.detail ?? err?.error ?? err?.message;
    throw new Error(typeof message === "string" ? message : "Failed to upload document");
  }

  const data = await res.json();
  return {
    id: data.id,
    file: null,
    metadata: data.metadata,
    uploadedAt: new Date(data.uploadedAt),
    status: data.status === "failed" ? "failed" : "processing",
  };
}

/**
 * Get all documents with optional filtering.
 */
export async function getDocuments(filters?: {
  type?: string;
  course?: string;
  library?: string;
  school?: string;
  visibility?: string;
  status?: string;
  year?: string;
  q?: string;
  mine?: boolean;
  all?: boolean;
  page?: number;
  limit?: number;
}): Promise<{ documents: UploadedDocument[]; pagination: { page: number; limit: number; total: number | null } }> {
  const params = new URLSearchParams();
  if (filters?.type) params.set("type", filters.type);
  if (filters?.library) params.set("library", filters.library);
  if (filters?.school) params.set("school", filters.school);
  if (filters?.course) params.set("course", filters.course);
  if (filters?.visibility) params.set("visibility", filters.visibility);
  if (filters?.status) params.set("status", filters.status);
  if (filters?.year) params.set("year", filters.year);
  if (filters?.q) params.set("q", filters.q);
  if (filters?.mine !== undefined) params.set("mine", String(filters.mine));
  if (filters?.all !== undefined) params.set("all", String(filters.all));
  if (filters?.page) params.set("page", String(filters.page));
  if (filters?.limit) params.set("limit", String(filters.limit));

  return backendJson(`/documents/upload?${params.toString()}`);
}

/**
 * Get a single document by ID.
 */
export async function getDocument(id: string) {
  return backendJson(`/documents/${encodeURIComponent(id)}`);
}

/**
 * Update a document's metadata.
 */
export async function updateDocument(
  id: string,
  updates: Partial<DocumentMetadata>
) {
  const patch: Record<string, unknown> = {};
  if (updates.title !== undefined) patch.title = updates.title;
  if (updates.effectiveFrom !== undefined) patch.effective_from = updates.effectiveFrom;
  if (updates.effectiveTill !== undefined) patch.effective_till = updates.effectiveTill;
  return backendJson(`/documents/${encodeURIComponent(id)}`, {
    method: "PATCH", body: JSON.stringify(patch),
  });
}

/**
 * Delete a document.
 */
export async function deleteDocument(id: string): Promise<void> {
  await backendJson(`/documents/${encodeURIComponent(id)}`, { method: "DELETE" });
}
