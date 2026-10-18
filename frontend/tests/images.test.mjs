import test from "node:test";
import assert from "node:assert/strict";
import { optimizeImageFile, removeFlatBackground } from "../.tmp-tests/images.js";

test("rejects unsupported image types before reading the file", async () => {
  await assert.rejects(
    optimizeImageFile({ type: "image/svg+xml", size: 1024 }),
    /JPG, PNG и WEBP/
  );
});

test("rejects files larger than 8 MB before loading", async () => {
  await assert.rejects(
    optimizeImageFile({ type: "image/jpeg", size: 9 * 1024 * 1024 }),
    /8 МБ/
  );
});

