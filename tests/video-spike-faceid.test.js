import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  validateFaceIdPhoto,
  validateFaceIdTripleLock,
  validateWorkflowJson,
  buildFaceIdPayload,
  handleFaceIdRoute,
} from "../src/video-spike-faceid.js";
import worker from "../src/index.js";

function loadWorkflow(name) {
  return JSON.parse(readFileSync(new URL(`../video-spike/faceid/workflows/${name}`, import.meta.url), "utf8"));
}

function validPhoto(overrides = {}) {
  return {
    filename: "NASH_FACEID_CHECKPOINT_approved.png",
    sizeBytes: 500_000,
    mimeType: "image/png",
    width: 1024,
    height: 1280,
    ...overrides,
  };
}

function tripleLock(overrides = {}) {
  const base = {
    front: validPhoto({ filename: "faceid_front.jpg", mimeType: "image/jpeg" }),
    left: validPhoto({ filename: "faceid_left.jpg", mimeType: "image/jpeg", sizeBytes: 480_000 }),
    right: validPhoto({ filename: "faceid_right.jpg", mimeType: "image/jpeg", sizeBytes: 510_000, width: 900, height: 1200 }),
  };
  return { ...base, ...overrides };
}

test("FaceID: foto válida passa; foto sem frente na Trava Tripla é inválida", () => {
  assert.equal(validateFaceIdPhoto(validPhoto()).valid, true);
  assert.equal(validateFaceIdTripleLock(tripleLock()).valid, true);
  const noFront = validateFaceIdTripleLock(tripleLock({ front: undefined }));
  assert.equal(noFront.valid, false);
  assert.match(noFront.errors.join(" "), /falta a foto de frente/);
});

test("FaceID: foto pequena demais ou com nome inseguro é inválida", () => {
  const small = validateFaceIdPhoto(validPhoto({ width: 100, height: 100 }));
  assert.equal(small.valid, false);
  assert.match(small.errors.join(" "), /512px/);
  const badName = validateFaceIdPhoto(validPhoto({ filename: "../etc/passwd" }));
  assert.equal(badName.valid, false);
});

test("FaceID: workflow com nó desconhecido é inválido; workflow real é válido", () => {
  const e2e = loadWorkflow("wan2.1-faceid-e2e.json");
  const ok = validateWorkflowJson(e2e);
  assert.equal(ok.valid, true);
  assert.ok(ok.stats.nodes > 0);
  const bad = validateWorkflowJson({ 1: { class_type: "NoInexistente", inputs: {} } });
  assert.equal(bad.valid, false);
  assert.match(bad.errors.join(" "), /tipo desconhecido/);
  assert.equal(validateWorkflowJson(JSON.stringify(e2e)).valid, true);
  const badJson = validateWorkflowJson("{não-json");
  assert.equal(badJson.valid, false);
  assert.match(badJson.errors.join(" "), /JSON inválido/);
});

test("FaceID: payload com foto válida é aceito e injeta o prompt nos nós positivos", () => {
  const workflow = loadWorkflow("wan2.1-faceid-video.json");
  const prompt = "o homem parado no estacionamento, luz neon azul";
  const outcome = buildFaceIdPayload({ photo: validPhoto(), prompt, workflow });
  assert.equal(outcome.error, undefined);
  assert.ok(outcome.bytes <= 50000);
  const payload = JSON.parse(outcome.payload).prompt;
  const positive = payload["6"];
  assert.equal(positive.inputs.text, prompt);
  assert.notEqual(payload["7"].inputs.text, prompt);
  assert.equal(payload["40"].inputs.image, "NASH_FACEID_CHECKPOINT_approved.png");
});

test("FaceID: payload com foto inválida ou workflow inválido devolve erro, sem inventar payload", () => {
  const workflow = loadWorkflow("wan2.1-faceid-video.json");
  const badPhoto = buildFaceIdPayload({ photo: validPhoto({ width: 10, height: 10 }), workflow });
  assert.match(badPhoto.error, /Foto inválida/);
  assert.equal(badPhoto.payload, undefined);
  const badWorkflow = buildFaceIdPayload({ workflow: { 1: { class_type: "NoInexistente", inputs: {} } } });
  assert.match(badWorkflow.error, /Workflow inválido/);
  const longPrompt = buildFaceIdPayload({ prompt: "x".repeat(501), workflow });
  assert.match(longPrompt.error, /Prompt inválido/);
});

test("FaceID: handleFaceIdRoute só aceita POST com ação validate ou payload", () => {
  const workflow = loadWorkflow("wan2.1-faceid-video-9x16.json");
  const validated = handleFaceIdRoute({ method: "POST", body: { action: "validate", photo: validPhoto(), workflow } });
  assert.equal(validated.status, 200);
  assert.equal(validated.body.photo.valid, true);
  assert.equal(validated.body.workflow.valid, true);
  const built = handleFaceIdRoute({ method: "POST", body: { action: "payload", photo: validPhoto(), prompt: "teste", workflow } });
  assert.equal(built.status, 200);
  assert.ok(built.body.bytes > 0);
  assert.equal(handleFaceIdRoute({ method: "GET", body: {} }).status, 405);
  assert.equal(handleFaceIdRoute({ method: "POST", body: { action: "dançar" } }).status, 400);
  assert.equal(handleFaceIdRoute({ method: "POST", body: { action: "validate" } }).status, 400);
});

/* Rota no Worker: mesmos guardas do beats (configured + sessão + origem). */
const password = "test-password-for-nash";
const sessionSecret = "test-session-secret-with-at-least-32-characters";
const env = {
  NASH_LOGIN_PASSWORD: password,
  NASH_SESSION_SECRET: sessionSecret,
  LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
  AI: { async run() { return { response: "Olá! Estou funcionando." }; } },
};
const req = (path, options = {}) => new Request("https://nash.example" + path, options);

async function login() {
  const response = await worker.fetch(req("/api/login", {
    method: "POST", headers: { origin: "https://nash.example", "content-type": "application/json" },
    body: JSON.stringify({ password }),
  }), env);
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie").split(";")[0];
}

test("FaceID: POST /api/video-spike/faceid valida e monta o payload; sem sessão, 401", async () => {
  const cookie = await login();
  const headers = { cookie, origin: "https://nash.example", "content-type": "application/json" };
  const noSession = await worker.fetch(req("/api/video-spike/faceid", {
    method: "POST", headers: { origin: "https://nash.example", "content-type": "application/json" },
    body: JSON.stringify({ action: "validate", photo: validPhoto() }),
  }), env);
  assert.equal(noSession.status, 401);
  const workflow = loadWorkflow("wan2.1-faceid-video.json");
  const validated = await worker.fetch(req("/api/video-spike/faceid", {
    method: "POST", headers,
    body: JSON.stringify({ action: "validate", photo: validPhoto(), workflow }),
  }), env);
  assert.equal(validated.status, 200);
  const validatedBody = await validated.json();
  assert.equal(validatedBody.photo.valid, true);
  assert.equal(validatedBody.workflow.valid, true);
  const built = await worker.fetch(req("/api/video-spike/faceid", {
    method: "POST", headers,
    body: JSON.stringify({ action: "payload", photo: validPhoto(), prompt: "teste de rota", workflow }),
  }), env);
  assert.equal(built.status, 200);
  const builtBody = await built.json();
  assert.ok(builtBody.bytes > 0 && builtBody.bytes <= builtBody.limitBytes);
  const bad = await worker.fetch(req("/api/video-spike/faceid", {
    method: "POST", headers,
    body: JSON.stringify({ action: "payload", workflow: { 1: { class_type: "NoInexistente", inputs: {} } } }),
  }), env);
  assert.equal(bad.status, 400);
});
