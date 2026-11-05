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
  for (const id of ["voice.realtime", "audio.transcribe", "audio.synthesize", "video.submit", "video.status", "video.retrieve", "library.upload", "library.list", "library.read", "library.delete", "google.status", "google.gmail.search", "google.drive.search", "mission.run"]) {
    assert.equal(registry.tools.find(tool => tool.id === id).dispatch, "connected", id);
  }
  assert.equal(registry.tools.find(tool => tool.id === "audio.transcribe").availability, "configured_unverified");
  assert.equal(registry.tools.find(tool => tool.id === "video.submit").availability, "configured_unverified");
});


test("recurring schedules are exposed as a connected tool only when durable memory exists", () => {
  const blocked = buildToolRegistry({});
  const unavailable = blocked.tools.find(tool => tool.id === "schedules.manage");
  assert.equal(unavailable.availability, "blocked");
  assert.equal(unavailable.dispatch, "connected");
  assert.equal(unavailable.endpoint, "/api/schedules");

  const configured = buildToolRegistry({ NASH_MEMORY: { get() {} } });
  const available = configured.tools.find(tool => tool.id === "schedules.manage");
  assert.equal(available.availability, "available");
  assert.equal(available.dispatch, "connected");
});

test("persistent notifications are exposed as a connected tool when durable memory exists", () => {
  const blocked = buildToolRegistry({});
  const unavailable = blocked.tools.find(tool => tool.id === "notifications.manage");
  assert.equal(unavailable.availability, "blocked");
  assert.equal(unavailable.dispatch, "connected");
  assert.equal(unavailable.endpoint, "/api/notifications");
  const configured = buildToolRegistry({ NASH_MEMORY: { get() {} } });
  const available = configured.tools.find(tool => tool.id === "notifications.manage");
  assert.equal(available.availability, "available");
  assert.equal(available.dispatch, "connected");
});

test("network fetch is dispatchable but blocked until an owner allowlist exists", () => {
  const blocked = buildToolRegistry({});
  const tool = blocked.tools.find(item => item.id === "network.fetch");
  assert.equal(tool.availability, "blocked");
  assert.equal(tool.dispatch, "connected");
  const configured = buildToolRegistry({ NASH_NETWORK_ALLOWED_HOSTS: "api.example.com" });
  assert.equal(configured.tools.find(item => item.id === "network.fetch").availability, "configured_unverified");
});
