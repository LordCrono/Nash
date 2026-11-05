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
