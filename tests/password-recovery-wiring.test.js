import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
const memory = await readFile(new URL("../src/memory.js", import.meta.url), "utf8");
const auth = await readFile(new URL("../src/neon-auth.js", import.meta.url), "utf8");
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const authClient = await readFile(new URL("../public/neon-auth.js", import.meta.url), "utf8");
const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");

test("owner recovery-code storage remains private and single-use", () => {
  assert.ok(memory.includes('if (!isBackup && !isStudy && !isJobs && !isSchedules && !isNotifications && !isConversation && !isChats && !isGoogleToken && !isToolRuns && !isToolRunLease && !isAutonomy && !isPassword && !isRecoveryCode && !isComfyRunnerSession && !isKaggleToken && !isMemorySearch && !isMemoryNotes && !isCoreMemory && !isCoreObservability && !["GET", "PUT", "DELETE"].includes(request.method))'));
  assert.ok(memory.includes('"nash:owner-recovery-code:v1"'));
  assert.ok(memory.includes('transaction.put(PASSWORD_KEY'));
  assert.ok(memory.includes('attempts >= 5'));
});

test("NASH exposes password login as primary and owner email OTP as fallback", () => {
  assert.match(html, /id="login-password"/);
  assert.match(html, /id="login-email"/);
  assert.match(html, /id="login-code"/);
  assert.match(html, /id="login-send-code"/);
  assert.match(html, /id="otp-login-form"/);
  assert.match(html, /neon-auth\.js/);
  assert.match(app, /fetch\("\/api\/login"/);
  assert.match(app, /fetch\("\/api\/logout"[\s\S]{0,180}\} catch \{/);
  assert.match(app, /window\.nashAuth\.sendCode/);
  assert.match(app, /window\.nashAuth\.verifyCode/);
  assert.match(app, /window\.nashAuth\.getToken\(\)/);
  assert.match(authClient, /email-otp\/send-verification-otp/);
  assert.match(authClient, /sign-in\/email-otp/);
});

test("password recovery request and completion are wired from the login UI", () => {
  assert.match(worker, /url\.pathname === "\/api\/password\/recovery\/request"/);
  assert.match(worker, /url\.pathname === "\/api\/password\/recover"/);
  assert.match(app, /fetch\("\/api\/password\/recovery\/request"/);
  assert.match(app, /fetch\("\/api\/password\/recover"/);
  assert.match(app, /password\.value !== confirmation\.value/);
  assert.match(html, /id="password-recovery-request-form"/);
  assert.match(html, /id="password-recovery-form"/);
  assert.match(html, /id="password-recovery-code"/);
});

test("Worker proxies only owner-scoped Neon Auth OTP, token and sign-out routes", () => {
  assert.match(worker, /url\.pathname\.startsWith\("\/api\/auth\/"\)/);
  assert.match(worker, /proxyNeonAuth\(request, url, env\)/);
  assert.match(auth, /NASH_OWNER_EMAIL/);
  assert.match(auth, /NASH_OWNER_AUTH_USER_ID/);
  assert.match(auth, /email\.trim\(\)\.toLowerCase\(\) !== NASH_OWNER_EMAIL/);
  assert.match(auth, /\/email-otp\/send-verification-otp/);
  assert.match(auth, /\/sign-in\/email-otp/);
  assert.match(auth, /\/token/);
  assert.match(auth, /\/sign-out/);
});

test("protected Worker routes accept only verified owner JWTs or explicitly configured legacy sessions", () => {
  assert.match(worker, /verifyNeonAccessToken\(bearer\[1\]\)/);
  assert.match(auth, /payload\.sub !== NASH_OWNER_AUTH_USER_ID/);
  assert.match(auth, /payload\.iss !== NEON_AUTH_ORIGIN/);
  assert.match(auth, /crypto\.subtle\.verify/);
  assert.match(auth, /Ed25519/);
  assert.match(worker, /function legacyConfigured\(env\)/);
});
