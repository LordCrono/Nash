import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const memory = await readFile(new URL("../src/memory.js", import.meta.url), "utf8");
const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const recoveryClient = await readFile(new URL("../public/password-recovery.js", import.meta.url), "utf8");

test("owner password record endpoint is included in the Durable Object route allowlist", () => {
  assert.match(memory, /!isAutonomy\s*&&\s*!isPassword\)\s*return json\(\{ error: "Rota interna não encontrada\."/);
  assert.match(memory, /if \(isPassword\)\s*\{/);
  assert.match(memory, /transaction\.put\(PASSWORD_KEY/);
});

test("login page loads the owner recovery form handler", () => {
  assert.match(html, /id="password-recovery-form"/);
  assert.match(html, /password-recovery\.js/);
  assert.match(recoveryClient, /fetch\("\/api\/password\/recover"/);
});

test("recovery endpoint requires same-origin, rate limit, and high-entropy recovery secret", () => {
  const route = worker.slice(worker.indexOf('if (url.pathname === "/api/password/recover")'), worker.indexOf('if (url.pathname === "/api/login")'));
  assert.ok(route.length > 0);
  assert.match(route, /sameOrigin\(request, url\)/);
  assert.match(route, /LOGIN_RATE_LIMITER/);
  assert.match(route, /NASH_RECOVERY_CODE/);
  assert.match(route, /length < 32/);
  assert.match(route, /safeEqual\(recoveryCode, env\.NASH_RECOVERY_CODE\)/);
});
