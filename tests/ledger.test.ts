import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  finishRun,
  priorRun,
  recoverRun,
  redisCommand,
  reserveRun,
  type LedgerEntry,
  type RunResponse,
} from "../provider/ledger";
const sid = "b1395f64-a568-4afa-8162-9b86543dbc3c";
const intent = "22fbf9d0-3290-4a17-9e61-fae811e3d031";
const request = () => new Request("https://asshown.test/api/preview");
const response: RunResponse = {
  state: "running",
  token: "test-token",
  createdAt: new Date().toISOString(),
  shopperDigest: "a".repeat(64),
  referenceDigest: "b".repeat(64),
  itemDigest: "c".repeat(64),
};
beforeEach(() => {
  vi.stubEnv("KV_REST_API_URL", "https://ledger-test.upstash.io");
  vi.stubEnv("KV_REST_API_TOKEN", "test-only-no-real-credential");
  vi.stubEnv("ASSHOWN_TOKEN_SECRET", "test-only-signing-secret-".repeat(3));
  vi.stubEnv("ASSHOWN_LIFETIME_UNIT_CAP", "800");
  vi.stubEnv("VERCEL", "");
  vi.stubEnv("ASSHOWN_REPAIR_KV_REST_API_URL", "");
  vi.stubEnv("ASSHOWN_REPAIR_KV_REST_API_TOKEN", "");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it("reserves through one atomic script and stores no raw session, images or IP", async () => {
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ result: ["reserved"] }));
  const lease = await reserveRun(request(), sid, intent, "input-fingerprint");
  const command = JSON.parse(String(spy.mock.calls[0][1]?.body));
  expect(command[0]).toBe("EVAL");
  expect(command[2]).toBe(4);
  expect(JSON.stringify(command)).not.toContain(sid);
  expect(JSON.stringify(command)).not.toContain("input-fingerprint");
  expect(lease.entry.state).toBe("reserved");
});
it("uses the repaired resource as a credential pair, without stale endpoint fallback", async () => {
  vi.stubEnv(
    "ASSHOWN_REPAIR_KV_REST_API_URL",
    "https://repaired-test.upstash.io",
  );
  vi.stubEnv("ASSHOWN_REPAIR_KV_REST_API_TOKEN", "test-only-repaired-token");
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ result: "PONG" }));
  expect(await redisCommand(["PING"])).toBe("PONG");
  expect(String(spy.mock.calls[0][0])).toBe("https://repaired-test.upstash.io");
  expect(spy.mock.calls[0][1]?.headers).toMatchObject({
    Authorization: "Bearer test-only-repaired-token",
  });
  spy.mockClear();
  vi.stubEnv("ASSHOWN_REPAIR_KV_REST_API_TOKEN", "");
  await expect(redisCommand(["PING"])).rejects.toMatchObject({
    code: "LEDGER_UNAVAILABLE",
  });
  expect(spy).not.toHaveBeenCalled();
});

it("fails closed on Redis unavailability and redacts upstream details", async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(
    new Error("private-upstream-token"),
  );
  await expect(
    reserveRun(request(), sid, intent, "same"),
  ).rejects.toMatchObject({ code: "LEDGER_UNAVAILABLE" });
  await expect(redisCommand(["GET", "test"])).rejects.not.toThrow(
    "private-upstream-token",
  );
});
it("rejects unsafe Redis endpoints before transmitting credentials", async () => {
  vi.stubEnv("KV_REST_API_URL", "https://attacker.test");
  const spy = vi.spyOn(globalThis, "fetch");
  await expect(redisCommand(["GET", "test"])).rejects.toThrow();
  expect(spy).not.toHaveBeenCalled();
});
it("rejects global budget exhaustion and hourly rate exhaustion", async () => {
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ result: ["budget"] }));
  await expect(
    reserveRun(request(), sid, intent, "same"),
  ).rejects.toMatchObject({ code: "CREDITS_RESERVED" });
  spy.mockResolvedValue(Response.json({ result: ["rate"] }));
  await expect(
    reserveRun(request(), sid, intent, "same"),
  ).rejects.toMatchObject({ code: "PREVIEW_RATE_LIMIT" });
});
it("replays a known matching response, but refuses changed bindings", async () => {
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ result: ["reserved"] }));
  const lease = await reserveRun(request(), sid, intent, "same");
  const existing = { ...lease.entry, state: "running", response };
  spy.mockImplementation(async () =>
    Response.json({ result: ["existing", JSON.stringify(existing)] }),
  );
  expect((await reserveRun(request(), sid, intent, "same")).existing).toEqual(
    response,
  );
  await expect(
    reserveRun(request(), sid, intent, "changed"),
  ).rejects.toMatchObject({ code: "INTENT_CONFLICT" });
});
it("never converts an uncertain or expired request into a fresh task", () => {
  const entry: LedgerEntry = {
    state: "reserved",
    fingerprint: "a".repeat(64),
    createdAt: Date.now(),
  };
  expect(() => priorRun(entry)).toThrow("already reserved");
  expect(() => priorRun({ ...entry, state: "unknown" })).toThrow(
    "already reserved",
  );
  expect(() =>
    priorRun({
      ...entry,
      state: "running",
      response,
      createdAt: Date.now() - 7_200_001,
    }),
  ).toThrow("expired");
});
it("persists an outcome with compare-and-set rather than overwriting a different run", async () => {
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ result: 0 }));
  await expect(
    finishRun(
      "test",
      { state: "reserved", fingerprint: "a".repeat(64), createdAt: Date.now() },
      "running",
      response,
    ),
  ).rejects.toThrow("could not be saved");
  expect(spy).toHaveBeenCalledTimes(1);
});
it("recovery returns an existing session-bound request without changing it", async () => {
  const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      result: JSON.stringify({
        state: "running",
        fingerprint: "a".repeat(64),
        createdAt: Date.now(),
        response,
      }),
    }),
  );
  expect(await recoverRun(sid, intent)).toEqual(response);
  const command = JSON.parse(String(spy.mock.calls[0][1]?.body));
  expect(command[0]).toBe("EVAL");
  expect(command[2]).toBe(3);
  expect(command[3]).toMatch(/^asshown:v3:run:/);
  expect(JSON.stringify(command)).not.toContain("units-reserved");
});
it("missing-request recovery installs a no-generation fence, with no unit reservation", async () => {
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (_url, init) => {
      const c = JSON.parse(String(init?.body));
      return Response.json({ result: c.at(-1) });
    });
  expect(await recoverRun(sid, intent)).toMatchObject({
    state: "not-submitted",
    code: "UPLOAD_NOT_RECEIVED",
  });
  const c = JSON.parse(String(spy.mock.calls[0][1]?.body));
  expect(JSON.parse(c.at(-1))).toMatchObject({
    state: "cancelled-before-admission",
  });
  expect(JSON.stringify(c)).not.toContain("units-reserved");
});
it("a late original upload cannot reserve units after its missing-request fence", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      result: [
        "existing",
        JSON.stringify({
          state: "cancelled-before-admission",
          fingerprint: "a".repeat(64),
          createdAt: Date.now(),
        }),
      ],
    }),
  );
  await expect(
    reserveRun(request(), sid, intent, "late-photos"),
  ).rejects.toMatchObject({ code: "UPLOAD_NOT_RECEIVED" });
});
it("rate limiting a missing-request check never releases the form as not submitted", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({ result: "RECOVERY_RATE_LIMIT" }),
  );
  await expect(recoverRun(sid, intent)).rejects.toMatchObject({
    code: "RECOVERY_RATE_LIMIT",
    status: 429,
  });
});
it("recovery of an existing unknown reservation never claims it was not submitted", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      result: JSON.stringify({
        state: "unknown",
        fingerprint: "a".repeat(64),
        createdAt: Date.now(),
      }),
    }),
  );
  await expect(recoverRun(sid, intent)).rejects.toMatchObject({
    code: "SUBMISSION_UNKNOWN",
  });
});
it("an invalid request ID or excessive lifetime cap never reaches Redis", async () => {
  const spy = vi.spyOn(globalThis, "fetch");
  await expect(reserveRun(request(), sid, "invalid", "same")).rejects.toThrow();
  vi.stubEnv("ASSHOWN_LIFETIME_UNIT_CAP", "801");
  await expect(reserveRun(request(), sid, intent, "same")).rejects.toThrow(
    "allowance",
  );
  expect(spy).not.toHaveBeenCalled();
});
it("a paused deployment sends an atomic no-new-reservations gate", async () => {
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ result: ["paused"] }));
  await expect(
    reserveRun(request(), sid, intent, "same", false),
  ).rejects.toMatchObject({ code: "LIVE_PAUSED" });
  const command = JSON.parse(String(spy.mock.calls[0][1]?.body));
  expect(command.at(-1)).toBe("0");
});
it("refund settlement includes the persistent allowance in the same atomic operation", async () => {
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ result: 1 }));
  await finishRun(
    "test-run",
    { state: "reserved", fingerprint: "a".repeat(64), createdAt: Date.now() },
    "stopped",
    undefined,
    true,
  );
  const command = JSON.parse(String(spy.mock.calls[0][1]?.body));
  expect(command[2]).toBe(2);
  expect(command[4]).toBe("asshown:v3:units-reserved");
  expect(command.at(-1)).toBe("release-before-submission");
});
