export class PreviewUploadError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export type UploadProgress = {
  phase: "uploading" | "waiting";
  percent?: number;
};

/** One transmission only. Recovery is a separate, non-generating operation. */
export function uploadPreview(
  form: FormData,
  intent: string,
  onProgress: (progress: UploadProgress) => void,
): Promise<{ ok: boolean; status: number; result: Record<string, string> }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let settled = false;
    let stall: ReturnType<typeof setTimeout> | undefined;
    let abortCode = "UPLOAD_INTERRUPTED";
    const finish = (error?: PreviewUploadError) => {
      if (settled) return false;
      settled = true;
      if (stall) clearTimeout(stall);
      if (error) reject(error);
      return true;
    };
    const armStall = () => {
      if (stall) clearTimeout(stall);
      stall = setTimeout(() => {
        abortCode = "UPLOAD_STALLED";
        xhr.abort();
        finish(
          new PreviewUploadError(
            abortCode,
            "The photo upload stopped making progress. Checking whether the request reached the server…",
          ),
        );
      }, 20000);
    };
    xhr.upload.addEventListener("progress", (event) => {
      armStall();
      onProgress({
        phase: "uploading",
        ...(event.lengthComputable
          ? { percent: Math.floor((event.loaded / event.total) * 100) }
          : {}),
      });
    });
    xhr.upload.addEventListener("load", () => {
      if (stall) clearTimeout(stall);
      stall = undefined;
      onProgress({ phase: "waiting" });
    });
    xhr.open("POST", "/api/preview");
    xhr.setRequestHeader("Idempotency-Key", intent);
    xhr.timeout = 100000;
    xhr.addEventListener("load", () => {
      let result: Record<string, string>;
      try {
        const parsed: unknown = JSON.parse(xhr.responseText);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
          throw new Error();
        result = parsed as Record<string, string>;
      } catch {
        finish(
          new PreviewUploadError(
            "PREVIEW_RESPONSE_UNREADABLE",
            "The upload response could not be read. Checking the saved request instead of sending again…",
          ),
        );
        return;
      }
      if (finish())
        resolve({
          ok: xhr.status >= 200 && xhr.status < 300,
          status: xhr.status,
          result,
        });
    });
    xhr.addEventListener("error", () =>
      finish(
        new PreviewUploadError(
          "UPLOAD_CONNECTION_LOST",
          "The connection was interrupted. Checking whether the request reached the server…",
        ),
      ),
    );
    xhr.addEventListener("timeout", () =>
      finish(
        new PreviewUploadError(
          "PREVIEW_RESPONSE_TIMEOUT",
          "A task receipt did not arrive in time. Checking the same request…",
        ),
      ),
    );
    xhr.addEventListener("abort", () =>
      finish(
        new PreviewUploadError(
          abortCode,
          "The upload was interrupted. Checking the same request…",
        ),
      ),
    );
    onProgress({ phase: "uploading", percent: 0 });
    armStall();
    try {
      xhr.send(form);
    } catch {
      finish(
        new PreviewUploadError(
          "UPLOAD_CONNECTION_LOST",
          "The upload could not be sent. Checking the saved request…",
        ),
      );
    }
  });
}
