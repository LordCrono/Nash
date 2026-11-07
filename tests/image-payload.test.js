import test from "node:test";
import assert from "node:assert/strict";
import { getSupportedImageMimeType } from "../src/image-payload.js";

test("image payload validator recognizes JPEG, PNG and WebP signatures", () => {
  assert.equal(getSupportedImageMimeType("/9j/4AAQSkZJRgABAQAAAQABAAD/2Q=="), "image/jpeg");
  assert.equal(getSupportedImageMimeType("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/g7sAAAAASUVORK5CYII="), "image/png");
  assert.equal(getSupportedImageMimeType("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v89WAAAAA=="), "image/webp");
});

test("image payload validator rejects non-image data and malformed or oversized base64", () => {
  assert.equal(getSupportedImageMimeType("aGVsbG8="), null);
  assert.equal(getSupportedImageMimeType("not base64!"), null);
  assert.equal(getSupportedImageMimeType("A".repeat(12000004)), null);
  assert.equal(getSupportedImageMimeType(""), null);
});
