import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const loginPage = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const recoveryGuide = await readFile(new URL("../docs/LOGIN_RECOVERY.md", import.meta.url), "utf8");

test("login page exposes a functional one-time password recovery flow", () => {
  assert.match(loginPage, /id="login-password"/);
  assert.match(loginPage, /Entrar com senha/);
  assert.match(loginPage, /<summary>Entrar com código por e-mail<\/summary>/);
  assert.match(loginPage, /id="otp-login-form"/);
  assert.match(loginPage, /id="password-recovery-request-form"/);
  assert.match(loginPage, /id="password-recovery-form"/);
  assert.match(loginPage, /id="password-recovery-code"/);
  assert.match(loginPage, /id="password-recovery-new"/);
  assert.match(loginPage, /id="password-recovery-confirm"/);
  assert.match(loginPage, /Enviar código de recuperação/);
  assert.match(loginPage, /Redefinir senha e entrar/);
  assert.match(loginPage, /expira em 10 minutos/);
  assert.match(loginPage, /Seus chats e sua memória são preservados/);
});

test("recovery documentation explains the verified sender and server prerequisites", () => {
  assert.match(recoveryGuide, /RESEND_API_KEY/);
  assert.match(recoveryGuide, /NASH_OWNER_EMAIL/);
  assert.match(recoveryGuide, /NASH_FROM_EMAIL/);
  assert.match(recoveryGuide, /10 minutos/);
  assert.match(recoveryGuide, /não comprova entrega de e-mail/i);
});
