/**
 * Browser-only exports. ZIP uses the STORE method (PNGs are already compressed).
 * PDF embeds JPEGs drawn by exactly the same canvas renderer as the preview.
 * No data is uploaded to a third-party service.
 */
export interface ArchiveFile {
  name: string;
  data: Uint8Array;
}

const encoder = new TextEncoder();

/**
 * BlobPart requires bytes backed by a regular ArrayBuffer.
 * TypeScript 5.9 correctly flags Uint8Array<ArrayBufferLike> because it may
 * reference SharedArrayBuffer; make an owned copy of exactly the view's bytes.
 */
function ownedArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function put16(view: DataView, offset: number, value: number): void {
  view.setUint16(offset, value, true);
}

function put32(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value, true);
}

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function makeZip(files: ArchiveFile[]): Blob {
  if (files.length === 0 || files.length > 65535) throw new Error("Некорректное число файлов для ZIP");
  const chunks: BlobPart[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const size = file.data.byteLength;
    if (!file.name || name.length > 65535 || size > 0xffffffff) {
      throw new Error("Файл слишком большой или имеет некорректное имя");
    }
    const checksum = crc32(file.data);
    const header = new Uint8Array(30 + name.length);
    const local = new DataView(header.buffer);
    put32(local, 0, 0x04034b50);
    put16(local, 4, 20);
    put16(local, 6, 0x0800); // UTF-8 filenames
    put16(local, 8, 0); // Store: PNG is already compressed
    put32(local, 14, checksum);
    put32(local, 18, size);
    put32(local, 22, size);
    put16(local, 26, name.length);
    header.set(name, 30);
    chunks.push(ownedArrayBuffer(header), ownedArrayBuffer(file.data));

    const directory = new Uint8Array(46 + name.length);
    const record = new DataView(directory.buffer);
    put32(record, 0, 0x02014b50);
    put16(record, 4, 20);
    put16(record, 6, 20);
    put16(record, 8, 0x0800);
    put16(record, 10, 0);
    put32(record, 16, checksum);
    put32(record, 20, size);
    put32(record, 24, size);
    put16(record, 28, name.length);
    put32(record, 42, offset);
    directory.set(name, 46);
    central.push(directory);
    offset += header.length + size;
    if (offset > 0xffffffff) throw new Error("ZIP превышает ограничение 4 ГБ");
  }
  const centralStart = offset;
  for (const directory of central) {
    chunks.push(ownedArrayBuffer(directory));
    offset += directory.byteLength;
  }
  if (offset > 0xffffffff) throw new Error("ZIP превышает ограничение 4 ГБ");

  const end = new Uint8Array(22);
  const eocd = new DataView(end.buffer);
  put32(eocd, 0, 0x06054b50);
  put16(eocd, 8, files.length);
  put16(eocd, 10, files.length);
  put32(eocd, 12, offset - centralStart);
  put32(eocd, 16, centralStart);
  chunks.push(ownedArrayBuffer(end));
  return new Blob(chunks, { type: "application/zip" });
}

export function makePdf(jpegs: Uint8Array[], width: number, height: number): Blob {
  if (jpegs.length === 0 || !Number.isFinite(width) || !Number.isFinite(height) ||
      width <= 0 || height <= 0) {
    throw new Error("Невозможно создать PDF без страниц");
  }
  const chunks: BlobPart[] = [];
  const offsets: number[] = [0];
  let length = 0;
  const push = (value: string | Uint8Array): void => {
    const data = typeof value === "string" ? encoder.encode(value) : value;
    chunks.push(ownedArrayBuffer(data));
    length += data.byteLength;
  };
  const object = (number: number, body: string): void => {
    offsets[number] = length;
    push(number + " 0 obj\n" + body + "\nendobj\n");
  };

  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, "<< /Type /Pages /Count " + jpegs.length + " /Kids [" +
    jpegs.map((_, index) => 3 + index * 3 + " 0 R").join(" ") + "] >>");

  jpegs.forEach((jpeg, index) => {
    const page = 3 + index * 3;
    const contents = page + 1;
    const image = page + 2;
    const imageName = "Im" + index;
    object(page, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + width + " " +
      height + "] /Resources << /XObject << /" + imageName + " " + image +
      " 0 R >> >> /Contents " + contents + " 0 R >>");

    const commands = "q\n" + width + " 0 0 " + height + " 0 0 cm\n/" +
      imageName + " Do\nQ\n";
    object(contents, "<< /Length " + encoder.encode(commands).byteLength +
      " >>\nstream\n" + commands + "endstream");

    offsets[image] = length;
    push(image + " 0 obj\n<< /Type /XObject /Subtype /Image /Width " + width +
      " /Height " + height + " /ColorSpace /DeviceRGB /BitsPerComponent 8" +
      " /Filter /DCTDecode /Length " + jpeg.byteLength + " >>\nstream\n");
    push(jpeg);
    push("\nendstream\nendobj\n");
  });

  const xrefAt = length;
  push("xref\n0 " + offsets.length + "\n0000000000 65535 f \n");
  for (let number = 1; number < offsets.length; number++) {
    push(String(offsets[number]).padStart(10, "0") + " 00000 n \n");
  }
  push("trailer\n<< /Size " + offsets.length + " /Root 1 0 R >>\nstartxref\n" +
    xrefAt + "\n%%EOF\n");
  return new Blob(chunks, { type: "application/pdf" });
}

export function canvasToBlob(canvas: HTMLCanvasElement, format: "image/png" | "image/jpeg"): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob && blob.type === format) resolve(blob);
      else reject(new Error("Браузер не смог создать файл " + format));
    }, format, format === "image/jpeg" ? 0.92 : undefined);
  });
}

export function safeFilename(topic: string): string {
  return topic.trim().toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "swipelab";
}
