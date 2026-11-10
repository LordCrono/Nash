import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const loginPage = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");
const authClient = await readFile(new URL("../public/neon-auth.js", import.meta.url), "utf8");
const recoveryGuide = await readFile(new URL("../docs/LOGIN_RECOVERY.md", import.meta.url), "utf8");

test("login page exposes the passwordless owner email OTP flow", () => {
  assert.match(loginPage, /id="login-email"/);
  assert.match(loginPage, /id="login-code"/);
  assert.match(loginPage, /id="login-send-code"/);
  assert.match(loginPage, /Entre sem senha/);
  assert.match(loginPage, /código de acesso ao e-mail do proprietário/);
});

test("NASH UI sends and verifies OTP through the Neon Auth client", () => {
  assert.match(app, /window\.nashAuth\.sendCode/);
  assert.match(app, /window\.nashAuth\.verifyCode/);
  assert.match(authClient, /\/api\/auth\/email-otp\/send-verification-otp/);
  assert.match(authClient, /\/api\/auth\/sign-in\/email-otp/);
  assert.match(authClient, /\/api\/auth\/token/);
  assert.match(authClient, /headers\.set\("authorization", "Bearer " \+ token\)/);
  const authScript = loginPage.indexOf('src="./neon-auth.js');
  const appScript = loginPage.indexOf('src="./App.js');
  assert.ok(authScript >= 0 && appScript > authScript, "Neon Auth client must load before the application");
});

test("legacy password recovery is not presented as an active login UI", () => {
  assert.doesNotMatch(loginPage, /password-recovery-form/);
  assert.doesNotMatch(loginPage, /Esqueci minha senha/);
  assert.match(recoveryGuide, /não está conectada à interface atual/i);
});

test("recovery documentation distinguishes Neon OTP from the legacy Resend password flow", () => {
  assert.match(recoveryGuide, /Neon Auth/);
  assert.match(recoveryGuide, /RESEND_API_KEY/);
  assert.match(recoveryGuide, /NASH_LOGIN_PASSWORD/);
  assert.match(recoveryGuide, /não redefine a identidade Neon Auth/i);
});
