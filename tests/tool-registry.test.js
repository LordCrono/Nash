import test from "node:test";
import assert from "node:assert/strict";
import { buildToolRegistry } from "../src/tool-registry.js";

test("tool registry does not mark an unverified ComfyUI endpoint as available", () => {
  const registry = buildToolRegistry({
    COMFYUI_BASE_URL: "https://comfy.example.com",
    COMFYUI_API_TOKEN: "0123456789abcdef",
    COMFYUI_CHECKPOINT: "model.safetensors",
  });
  assert.equal(registry.tools.find(tool => tool.id === "comfyui.generate").availability, "configured_unverified");
  assert.equal(registry.tools.find(tool => tool.id === "image.generate").availability, "configured_unverified");
});

test("tool registry rejects unsafe or incomplete ComfyUI configuration", () => {
  const registry = buildToolRegistry({
    COMFYUI_BASE_URL: "http://localhost:8188",
    COMFYUI_API_TOKEN: "short",
    COMFYUI_CHECKPOINT: "model.safetensors",
  });
  assert.equal(registry.tools.find(tool => tool.id === "comfyui.generate").availability, "blocked");
  assert.equal(registry.tools.find(tool => tool.id === "image.generate").availability, "blocked");
});

test("tool registry distinguishes central dispatch from endpoint availability", () => {
  const registry = buildToolRegistry({ AI: { run: async () => ({ response: "ok" }) } });
  assert.equal(registry.tools.find(tool => tool.id === "core.plan").dispatch, "connected");
  assert.equal(registry.tools.find(tool => tool.id === "compute.inspect").dispatch, "connected");
  assert.equal(registry.tools.find(tool => tool.id === "image.generate").dispatch, "connected");
  assert.equal(registry.tools.find(tool => tool.id === "comfyui.generate").dispatch, "connected");
  assert.equal(registry.tools.find(tool => tool.id === "comfyui.status").dispatch, "connected");
});

test("ComfyUI status lookup needs endpoint and token but not a generation checkpoint", () => {
  const registry = buildToolRegistry({
    COMFYUI_BASE_URL: "https://comfy.example.com",
    COMFYUI_API_TOKEN: "0123456789abcdef",
  });
  assert.equal(registry.tools.find(tool => tool.id === "comfyui.status").availability, "configured_unverified");
  assert.equal(registry.tools.find(tool => tool.id === "comfyui.generate").availability, "blocked");
});

test("multimodal and mission tools are connected to the shared dispatcher with honest configuration states", () => {
  const registry = buildToolRegistry({
    AI: { run: async () => ({ response: "ok" }) },
    NASH_MEMORY: { get: () => ({}) },
    NASH_R2: { put() {}, get() {}, list() {}, delete() {} },
    OPENAI_API_KEY: "configured",
    GOOGLE_CLIENT_ID: "client",
    GOOGLE_CLIENT_SECRET: "secret",
    GOOGLE_REDIRECT_URI: "https://nash.example.com/api/google/oauth/callback",
    COMFYUI_BASE_URL: "https://comfy.example.com",
    COMFYUI_API_TOKEN: "0123456789abcdef",
  });
  for (const id of ["voice.realtime", "audio.transcribe", "audio.synthesize", "video.submit", "video.status", "video.retrieve", "library.upload", "library.list", "library.read", "library.delete", "google.status", "google.gmail.search", "google.drive.search", "mission.run", "mission.run"]) {
    assert.equal(registry.tools.find(tool => tool.id === id).dispatch, "connected", id);
  }
  assert.deepEqual(registry.tools.find(tool => tool.id === "mission.run").input, ["objective", "steps"]);\n  assert.equal(registry.tools.find(tool => tool.id === "audio.transcribe").availability, "configured_unverified");
  assert.equal(registry.tools.find(tool => tool.id === "video.submit").availability, "configured_unverified");
});


test("network fetch is dispatchable but blocked until an owner allowlist exists", () => {
  const blocked = buildToolRegistry({});
  const tool = blocked.tools.find(item => item.id === "network.fetch");
  assert.equal(tool.availability, "blocked");
  assert.equal(tool.dispatch, "connected");
  const configured = buildToolRegistry({ NASH_NETWORK_ALLOWED_HOSTS: "api.example.com" });
  assert.equal(configured.tools.find(item => item.id === "network.fetch").availability, "configured_unverified");
});


test("code sandbox stays blocked without the paid Dynamic Workers Loader binding", () => {
  const registry = buildToolRegistry({});
  const tool = registry.tools.find(item => item.id === "code.sandbox");
  assert.equal(tool.availability, "blocked");
  assert.equal(tool.dispatch, "connected");
});

test("code sandbox becomes configured but unverified only when a Worker Loader exists", () => {
  const registry = buildToolRegistry({ LOADER: { load() {} } });
  const tool = registry.tools.find(item => item.id === "code.sandbox");
  assert.equal(tool.availability, "configured_unverified");
  assert.equal(tool.dispatch, "connected");
});

test("image generation remains unverified until a real image request succeeds, even when Workers AI is bound", () => {
  const registry = buildToolRegistry({ AI: { run: async () => ({ response: "text only" }) } });
  const tool = registry.tools.find(item => item.id === "image.generate");
  assert.equal(tool.availability, "configured_unverified");
  assert.equal(tool.dispatch, "connected");
});
