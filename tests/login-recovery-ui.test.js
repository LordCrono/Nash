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
  assert.match(loginPage, /NASH_LOGIN_PASSWORD/);
  assert.match(loginPage, /NASH_SESSION_SECRET/);
  assert.match(loginPage, /Seus chats e sua memória não são apagados/);
  assert.match(loginPage, /ambiente \(Preview ou produção\)/);
});

test("recovery documentation explains the verified-owner requirement", () => {
  assert.match(recoveryGuide, /não existe, neste momento, provedor de e-mail verificado/i);
  assert.match(recoveryGuide, /não deve ser implementado/);
  assert.match(recoveryGuide, /NASH_LOGIN_PASSWORD/);
});
