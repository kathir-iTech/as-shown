import { createPreview, safeError } from "@/provider/youcam";
export const maxDuration = 90;
export async function POST(request: Request) {
  const started = Date.now();
  console.info(JSON.stringify({ event: "preview-request-received" }));
  try {
    const response = await createPreview(request);
    console.info(
      JSON.stringify({
        event: "preview-response-sent",
        status: response.status,
        elapsedMs: Date.now() - started,
      }),
    );
    return response;
  } catch (error) {
    console.info(
      JSON.stringify({
        event: "preview-response-stopped",
        elapsedMs: Date.now() - started,
      }),
    );
    return safeError(error);
  }
}
