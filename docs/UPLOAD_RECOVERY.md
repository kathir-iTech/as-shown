# Interrupted photo uploads

Repair dated 29 November 2026 (India time).

## What failed

The reported item remained at “submission outcome is unknown” after a long wait. Request logs showed its session request succeeded but contained no corresponding preview request. The repaired database contained no new reservation. This supports an interrupted upload before admission; it does not establish the user's network failure cause or a YouCam image rejection.

## Changed behavior

- The single photo transmission reports real upload progress. Twenty seconds without upload progress interrupts that transmission; the existing 100-second receipt deadline remains in place.
- A connection failure or unreadable receipt triggers one non-generating recovery check for the same intent. It never automatically resends the photographs or creates a replacement task.
- Recovery returns an existing known task. Existing reserved or uncertain requests remain protected and cannot be silently replaced.
- When there is no active receipt, one atomic Redis operation closes that intent before releasing the form. A delayed original request then fails admission before reserving units or contacting YouCam. A fresh attempt requires fresh approval.
- New missing-receipt checks have session and network limits. Existing entries remain recoverable when those limits are reached. Recovery does not decrement or reset the lifetime allowance.
- The two independent provider file uploads run concurrently after budget authorization. Route logs contain only stage, HTTP status and elapsed time, not photographs or task tokens.

An expired historical receipt is not proof that a provider never charged for an old request. Closing a missing intent neither refunds past use nor cancels a known provider task.

## Reopen an item already stuck on the old version

1. Keep the item and its device data. Refresh the page to load the repair.
2. Select **Recover submitted request** once.
3. If a known task is found, the app checks that same task. If the interrupted upload is closed, review the two photos and approve a fresh attempt when ready.

For an attempt saved over two hours ago, **Older attempt options → Archive old attempt** is available. Confirming archives its intent on this device and unlocks the form while preserving the item. It does not cancel a provider task, claim its outcome, refund units or alter the server's allowance. A fresh preview requires selecting/reviewing the photos and explicit approval, and may use two additional free units. Declining the confirmation leaves the pending attempt in place. Archiving is never automatic.

If recovery itself cannot reach the service, the outcome remains unknown. The app preserves the request rather than assuming it is safe to create another task.

## Verification boundaries

Transport and receipt cases are covered with controlled failures in unit and browser tests. A separate live-database check exercised the actual Lua with isolated, expiring probe keys: missing-intent closure, delayed admission rejection, unchanged uncertain reservations and rate-limit behavior. It made zero generation requests and left the production allowance unchanged at 102 units reserved at that check.

Check the [Quality workflow](https://github.com/kathir-iTech/as-shown/actions/workflows/quality.yml) for the exact revision's full suite. Controlled browser responses are not evidence of a new provider generation. The [28 November provider check](REPAIR_2026_11_28.md) remains separate, dated evidence.

This repair does not restore hosted seller publication, which remains paused under the conservative free-storage allowance. Local editing and exports are unaffected.

## Verified release

Runtime revision `f6685953e2746ff223739fdd848da2166371606f` was staged, checked and promoted as `dpl_JDSdgjEPNqcg4yWyJL8xUgE9yEjf`. [Quality CI](https://github.com/kathir-iTech/as-shown/actions/runs/46179351561) passed **85 unit/integration tests and all 31 browser cases**, plus lint, types, formatting, production build and the production dependency audit. The local browser run could not start its development server within its configured timeout; the full browser result above comes from hosted CI.

Public checks on 29 November used the canonical address at 1440px and the legacy address at 390px. Each deliberately interrupted the browser's photo POST, then used the **real** recovery endpoint and Redis. Both released the form only after closing the intent, required fresh approval, and rejected the same delayed upload with HTTP 409 `UPLOAD_NOT_RECEIVED`. These checks created zero provider tasks and raised no browser page errors.

A separate actual provider check at 03:39 UTC used only the bundled synthetic adult and upper-body garment. It sent one photo POST, received its task receipt in 7.8 seconds and displayed the completed YouCam image in 25.3 seconds. Real upload-progress states were observed. The actual HTML export reopened offline with three decoded images and zero remote requests; browser page errors were zero. This verifies that synthetic path, not the suitability of every user photograph or a guaranteed response time.

The promotional balance was 950 before and 948 after that single task; additional paid spend was zero. The allowance remains conservative: 104 units reserved, including retained historical holds. Post-release error logs contained the two intentionally rejected delayed uploads (`UPLOAD_NOT_RECEIVED`); no unexpected error or fatal entry was returned for the observed 30-minute window.

The follow-up runtime `f9253e63119b2c9d720eef802a4ec0e1ad92f769` adds explicit local archiving for older attempts. [Its Quality CI](https://github.com/kathir-iTech/as-shown/actions/runs/46221898209) passed all **85 unit/integration tests and 32 browser cases**, with unchanged admission and allowance guards. It was staged, checked and promoted as `dpl_87KLMzmasPTmNuHFE8eY6K9f963k`.

The expired-session archive case also passed against the public legacy address: declining confirmation retained the pending attempt; accepting preserved its history and garment, unlocked the controls, invalidated approval and survived reload without sending another preview. On the final deployment, the original 03:39 task was reopened and its actual result digest verified, with zero new task requests and zero browser page errors. No error/fatal console entries were returned for the observed 20-minute window on this deployment. These are bounded observations, not a permanent availability guarantee.
