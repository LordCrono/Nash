import test from "node:test";
import assert from "node:assert/strict";
import { generateGeminiImage, validateGeminiImageInput } from "../src/gemini-image.js";

const validPng = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
]).toString("base64");

test("Nano Banana requires explicit confirmation and accepts only supported resolution and aspect ratio", () => {
  assert.equal(validateGeminiImageInput({ prompt: "capa de álbum" }).valid, false);
  assert.equal(validateGeminiImageInput({ prompt: "capa de álbum", confirmed: true, imageSize: "8K" }).valid, false);
  assert.equal(validateGeminiImageInput({ prompt: "capa de álbum", confirmed: true, aspectRatio: "0:0" }).valid, false);
  assert.deepEqual(
    validateGeminiImageInput({ prompt: "  capa de álbum  ", confirmed: true, imageSize: "2K", aspectRatio: "16:9" }),
    { valid: true, prompt: "capa de álbum", imageSize: "2K", aspectRatio: "16:9" },
  );
});

test("Nano Banana calls the official Gemini endpoint and returns a verified image with cost metadata", async () => {
  let calledUrl = "";
  let calledOptions;
  const result = await generateGeminiImage(
    { prompt: "capa de álbum", confirmed: true, imageSize: "1K", aspectRatio: "1:1" },
    { GEMINI_API_KEY: "server-side-test-key-1234567890" },
    async (url, options) => {
      calledUrl = String(url);
      calledOptions = options;
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [
          { inlineData: { mimeType: "image/png", data: validPng } },
        ] } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  );
  assert.equal(calledUrl, "https://generativelanguage.googleapis.com/v1/models/gemini-3.1-flash-image:generateContent");
  assert.equal(calledOptions.method, "POST");
  assert.equal(calledOptions.headers["x-goog-api-key"], "server-side-test-key-1234567890");
  const body = JSON.parse(calledOptions.body);
  assert.equal(body.contents[0].parts[0].text, "capa de álbum");
  assert.equal(body.generationConfig.responseFormat.image.imageSize, "1K");
  assert.equal(result.model, "gemini-3.1-flash-image");
  assert.equal(result.modelName, "Nano Banana 2");
  assert.equal(result.mimeType, "image/png");
  assert.equal(result.estimatedCostUsd, 0.067);
  assert.equal(result.dataUri, "data:image/png;base64," + validPng);
});

test("Nano Banana refuses missing credentials and malformed provider image payloads", async () => {
  let calls = 0;
  const missingKey = await generateGeminiImage(
    { prompt: "capa", confirmed: true },
    {},
    async () => { calls += 1; return new Response("{}"); },
  );
  assert.match(missingKey.error, /GEMINI_API_KEY/);
  assert.equal(calls, 0);

  const invalidImage = await generateGeminiImage(
    { prompt: "capa", confirmed: true },
    { GEMINI_API_KEY: "server-side-test-key-1234567890" },
    async () => new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: "aGVsbG8=" } }] } }],
    }), { status: 200 }),
  );
  assert.match(invalidImage.error, /arquivo de imagem/);
});

test("Nano Banana reports provider rejection without exposing response bodies or retrying", async () => {
  let calls = 0;
  const result = await generateGeminiImage(
    { prompt: "capa", confirmed: true },
    { GEMINI_API_KEY: "server-side-test-key-1234567890" },
    async () => { calls += 1; return new Response("private provider diagnostic", { status: 429 }); },
  );
  assert.equal(calls, 1);
  assert.match(result.error, /HTTP 429/);
  assert.doesNotMatch(JSON.stringify(result), /private provider diagnostic/);
});
