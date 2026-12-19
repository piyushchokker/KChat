"use client";

import { useEffect, useState } from "react";
import { buildFallbackFrontendMetadataOptions } from "@/lib/document-metadata-defaults";
import type { FrontendMetadataOptions } from "@/types/document-metadata-options";
import { backendJson } from "@/services/backend-client";

type MetadataOptionsResponse = {
  options?: FrontendMetadataOptions;
  error?: string;
};

const FALLBACK_METADATA_OPTIONS = buildFallbackFrontendMetadataOptions();

function getErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return "Failed to fetch metadata options";
}

export function useDocumentMetadataOptions() {
  const [options, setOptions] = useState<FrontendMetadataOptions>(
    FALLBACK_METADATA_OPTIONS
  );
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let isActive = true;

    const loadOptions = async () => {
      try {
        const payload = await backendJson<MetadataOptionsResponse>("/documents/metadata-options", {
          cache: "no-store", signal: controller.signal,
        });
        if (isActive && payload.options) {
          setOptions(payload.options);
        }
      } catch (err: unknown) {
        if (!isActive || controller.signal.aborted) {
          return;
        }

        setError(getErrorMessage(err));
      } finally {
        if (isActive) {
          setIsLoading(false);
        }
      }
    };

    void loadOptions();

    return () => {
      isActive = false;
      controller.abort();
    };
  }, []);

  return {
    options,
    isLoading,
    error,
  };
}
