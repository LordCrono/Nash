import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const memory = await readFile(new URL("../src/memory.js", import.meta.url), "utf8");
const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const recoveryClient = await readFile(new URL("../public/password-recovery.js", import.meta.url), "utf8");

test("owner recovery code is stored in a private Durable Object key with transactional single use", () => {
  assert.match(memory, /!isRecoveryCode\s*&&\s*!\["GET", "PUT", "DELETE"\]/);
  assert.match(memory, /nash:owner-recovery-code:v1/);
  assert.match(memory, /transaction\.put\(PASSWORD_KEY/);
  assert.match(memory, /attempts >= 5/);
});

test("login page exposes email-code request and password reset controls", () => {
  assert.match(html, /id="password-recovery-form"/);
  assert.match(html, /id="recovery-send-code"/);
  assert.match(html, /password-recovery\.js/);
  assert.doesNotMatch(html, /NASH_RECOVERY_CODE/);
  assert.match(recoveryClient, /fetch\("\/api\/password\/recovery\/request"/);
  assert.match(recoveryClient, /fetch\("\/api\/password\/recover"/);
});

test("email recovery endpoint requires same-origin, rate limit, owner email and mail API configuration", () => {
  const requestRoute = worker.slice(worker.indexOf('if (url.pathname === "/api/password/recovery/request")'), worker.indexOf('if (url.pathname === "/api/password/recover")'));
  const resetRoute = worker.slice(worker.indexOf('if (url.pathname === "/api/password/recover")'), worker.indexOf('if (url.pathname === "/api/login")'));
  assert.ok(requestRoute.length > 0 && resetRoute.length > 0);
  assert.match(requestRoute, /sameOrigin\(request, url\)/);
  assert.match(requestRoute, /LOGIN_RATE_LIMITER/);
  assert.match(requestRoute, /RESEND_API_KEY/);
  assert.match(requestRoute, /NASH_OWNER_EMAIL/);
  assert.match(requestRoute, /api\.resend\.com\/emails/);
  assert.match(resetRoute, /emailCode/);
  assert.match(resetRoute, /sameOrigin\(request, url\)/);
});
