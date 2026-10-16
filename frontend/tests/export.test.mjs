import test from "node:test";
import assert from "node:assert/strict";
import { crc32, makeZip, makePdf, safeFilename } from "../.tmp-tests/export.js";

test("CRC32 uses the ZIP standard polynomial", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
});

test("ZIP archive contains correctly named sequential entries and directory", async () => {
  const first = new Uint8Array([137, 80, 78, 71]);
  const second = new Uint8Array([1, 2, 3, 4, 5]);
  const archive = makeZip([
    { name: "slide-01.png", data: first },
    { name: "slide-02.png", data: second }
  ]);
  assert.equal(archive.type, "application/zip");
  const bytes = new Uint8Array(await archive.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const decode = new TextDecoder();
  let offset = 0;
  for (const [name, data] of [["slide-01.png", first], ["slide-02.png", second]]) {
    assert.equal(view.getUint32(offset, true), 0x04034b50);
    assert.equal(view.getUint16(offset + 8, true), 0); // stored, not deflated
    assert.equal(view.getUint32(offset + 14, true), crc32(data));
    assert.equal(view.getUint32(offset + 18, true), data.byteLength);
    const nameLength = view.getUint16(offset + 26, true);
    assert.equal(decode.decode(bytes.subarray(offset + 30, offset + 30 + nameLength)), name);
    offset += 30 + nameLength;
    assert.deepEqual(bytes.subarray(offset, offset + data.byteLength), data);
    offset += data.byteLength;
  }
  // End-of-central-directory: entry count, size and pointer must be consistent.
  const end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50);
  assert.equal(view.getUint16(end + 10, true), 2);
  assert.equal(view.getUint32(end + 16, true), offset);
  assert.ok(view.getUint32(end + 12, true) > 0);
});

test("ZIP copies only the bytes of a shared, offset-backed view", async () => {
  const buffer = new SharedArrayBuffer(16);
  const view = new Uint8Array(buffer, 5, 3);
  view.set([42, 43, 44]);
  const blob = makeZip([{ name: "part.bin", data: view }]);
  const archive = new Uint8Array(await blob.arrayBuffer());
  const dataStart = 30 + "part.bin".length;
  assert.deepEqual([...archive.subarray(dataStart, dataStart + 3)], [42, 43, 44]);
});

test("PDF exports as a multipage PDF with sequential image objects", async () => {
  // Tests PDF object/xref structure, not JPEG decoding (browser provides real JPEGs).
  const jpeg = new Uint8Array([255, 216, 255, 217]);
  const pdf = makePdf([jpeg, jpeg], 1080, 1350);
  assert.equal(pdf.type, "application/pdf");
  const content = new TextDecoder("latin1").decode(await pdf.arrayBuffer());
  assert.ok(content.startsWith("%PDF-1.4"));
  assert.match(content, /\/Count 2 \/Kids \[3 0 R 6 0 R\]/);
  assert.equal((content.match(/\/Type \/Page \/Parent/g) || []).length, 2);
  assert.equal((content.match(/\/Filter \/DCTDecode/g) || []).length, 2);
  assert.match(content, /xref\n0 9\n/);
  assert.match(content, /%%EOF/);
});

test("empty exports fail instead of producing broken files", () => {
  assert.throws(() => makeZip([]));
  assert.throws(() => makePdf([], 1080, 1350));
});

test("download filenames handle Cyrillic, whitespace and empty text", () => {
  assert.equal(safeFilename(" 5 ошибок Python! "), "5-ошибок-python");
  assert.equal(safeFilename("---"), "swipelab");
});
