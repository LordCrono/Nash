import test from "node:test";
import assert from "node:assert/strict";
import { classifyCommand, getCommandCapability } from "../src/command-router.js";

test("classifies natural-language image commands", () => {
  assert.equal(classifyCommand("Crie uma imagem de um skatista cyberpunk").intent, "image_generation");
});

test("classifies web, mail, drive, ComfyUI, video, task and browser intents", () => {
  assert.equal(classifyCommand("Pesquise na internet novidades sobre FLUX").intent, "web_search");
  assert.equal(classifyCommand("Procure meus e-mails do banco").intent, "gmail_search");
  assert.equal(classifyCommand("Encontre o arquivo no Google Drive").intent, "drive_search");
  assert.equal(classifyCommand("Gere pelo ComfyUI").intent, "comfyui_generation");
  assert.equal(classifyCommand("Crie um vídeo de skate").intent, "video_generation");
  assert.equal(classifyCommand("Veja minhas tarefas pendentes").intent, "task_management");
  assert.equal(classifyCommand("Acesse o site e clique em entrar").intent, "browser_control");
});

test("ordinary conversation remains on the AI chat path", () => {
  assert.equal(classifyCommand("Como melhorar meu beat de trap?").intent, "conversation");
});

test("empty and oversized commands are rejected", () => {
  assert.equal(classifyCommand("   ").intent, "invalid");
  assert.equal(classifyCommand("x".repeat(4001)).intent, "invalid");
});

test("capability status reflects actual configured dependencies", () => {
  assert.equal(getCommandCapability("image_generation", { AI: {} }).available, true);
  assert.equal(getCommandCapability("web_search", { GEMINI_API_KEY: "configured" }).available, true);
  assert.equal(getCommandCapability("browser_control", {}).available, false);
  assert.equal(getCommandCapability("comfyui_generation", {}).available, false);
});
