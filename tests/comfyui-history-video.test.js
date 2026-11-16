import test from "node:test";
import assert from "node:assert/strict";
import { getComfyHistory } from "../src/comfyui.js";

const env = {
  COMFYUI_BASE_URL: "https://comfy.example.com",
  COMFYUI_API_TOKEN: "test-token-that-is-long-enough",
};

test("ComfyUI history exposes SaveVideo outputs as playable video media", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const promptId = "12345678-1234-1234-1234-123456789abc";
  globalThis.fetch = async url => {
    assert.match(String(url), /\/history\//);
    return Response.json({
      [promptId]: {
        status: { status_str: "success", completed: true },
        outputs: {
          "50": {
            videos: [{
              filename: "NASH_00001.mp4",
              subfolder: "video",
              type: "output",
            }],
          },
        },
      },
    });
  };

  const result = await getComfyHistory(env, promptId);
  assert.equal(result.state, "completed");
  assert.deepEqual(result.outputs, [{
    filename: "NASH_00001.mp4",
    subfolder: "video",
    type: "output",
    mediaKind: "video",
  }]);
});

test("ComfyUI completed history without output is terminal and returns no media", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const promptId = "abcdef12-3456-7890-abcd-ef1234567890";
  globalThis.fetch = async () => Response.json({
    [promptId]: {
      status: { status_str: "success", completed: true },
      outputs: {},
    },
  });

  const result = await getComfyHistory(env, promptId);
  assert.equal(result.state, "completed");
  assert.deepEqual(result.outputs, []);
});

test("ComfyUI execution errors remain failed rather than pending", async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const promptId = "fedcba98-7654-3210-fedc-ba9876543210";
  globalThis.fetch = async () => Response.json({
    [promptId]: {
      status: { status_str: "error", completed: true },
      outputs: {},
    },
  });

  const result = await getComfyHistory(env, promptId);
  assert.equal(result.state, "failed");
  assert.deepEqual(result.outputs, []);
});
