import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { uploadPreview } from "../domain/preview-upload";
class Xhr extends EventTarget {
  static current: Xhr;
  upload = new EventTarget();
  status = 200;
  responseText = '{"state":"running","token":"controlled"}';
  timeout = 0;
  send = vi.fn();
  open = vi.fn();
  setRequestHeader = vi.fn();
  abort = vi.fn(() => this.dispatchEvent(new Event("abort")));
  constructor() {
    super();
    Xhr.current = this;
  }
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("XMLHttpRequest", Xhr);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it("reports real upload progress and sends only once", async () => {
  const progress = vi.fn();
  const waiting = uploadPreview(new FormData(), "test-intent", progress);
  const x = Xhr.current;
  x.upload.dispatchEvent(
    Object.assign(new Event("progress"), {
      loaded: 25,
      total: 100,
      lengthComputable: true,
    }),
  );
  expect(progress).toHaveBeenLastCalledWith({
    phase: "uploading",
    percent: 25,
  });
  x.upload.dispatchEvent(new Event("load"));
  expect(progress).toHaveBeenLastCalledWith({ phase: "waiting" });
  x.dispatchEvent(new Event("load"));
  await expect(waiting).resolves.toMatchObject({
    ok: true,
    result: { state: "running" },
  });
  expect(x.send).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});
it("stops a stalled upload after twenty seconds with no automatic resend", async () => {
  const waiting = uploadPreview(new FormData(), "test-intent", vi.fn());
  const checked = expect(waiting).rejects.toMatchObject({
    code: "UPLOAD_STALLED",
  });
  await vi.advanceTimersByTimeAsync(20000);
  await checked;
  expect(Xhr.current.abort).toHaveBeenCalledTimes(1);
  expect(Xhr.current.send).toHaveBeenCalledTimes(1);
});
it("an unreadable response becomes a recovery classification rather than a second upload", async () => {
  const waiting = uploadPreview(new FormData(), "test-intent", vi.fn());
  const checked = expect(waiting).rejects.toMatchObject({
    code: "PREVIEW_RESPONSE_UNREADABLE",
  });
  Xhr.current.responseText = "<html>upstream timeout</html>";
  Xhr.current.dispatchEvent(new Event("load"));
  await checked;
  expect(Xhr.current.send).toHaveBeenCalledTimes(1);
});
