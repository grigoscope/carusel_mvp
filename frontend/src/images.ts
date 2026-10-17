/** Local image handling: no file leaves the browser. */
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const MAX_STORED_CHARS = 1_600_000;

export async function loadSlideImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Не удалось прочитать изображение"));
    image.src = source;
  });
}

export async function optimizeImageFile(file: File): Promise<string> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    throw new Error("Поддерживаются только JPG, PNG и WEBP");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error("Изображение должно быть не больше 8 МБ");
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await loadSlideImage(url);
    if (!image.naturalWidth || !image.naturalHeight) {
      throw new Error("Изображение повреждено");
    }
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas недоступен");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    // Keep transparency in pasted PNG/WEBP stickers instead of destroying it
    // by converting every image to JPEG. Opaque pictures still use compact JPG.
    let transparent = false;
    if (file.type !== "image/jpeg") {
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 3; i < pixels.length; i += 4) {
        if (pixels[i] < 255) { transparent = true; break; }
      }
    }
    if (!transparent) {
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = "source-over";
    }
    const data = canvas.toDataURL(transparent ? "image/png" : "image/jpeg", 0.82);
    if (!data.startsWith(transparent ? "data:image/png;" : "data:image/jpeg;") ||
        data.length > MAX_STORED_CHARS) {
      throw new Error("Изображение слишком большое для локального черновика");
    }
    canvas.width = 0;
    canvas.height = 0;
    return data;
  } finally {
    URL.revokeObjectURL(url);
  }
}


/**
 * Remove a mostly uniform background connected to the four image edges.
 * Deterministic flood fill, entirely in the browser: no AI, server or upload.
 * Returns a new pixel buffer; never modifies the source if the attempt fails.
 */
export function removeFlatBackground(
  input: Uint8ClampedArray, width: number, height: number, tolerance = 48
): { pixels: Uint8ClampedArray; removed: number } {
  const count = width * height;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 2 || height < 2 ||
    input.length !== count * 4) throw new Error("Некорректный размер изображения");
  const p = (x: number, y: number) => (y * width + x) * 4;
  const samples = [
    p(0, 0), p(width - 1, 0), p(0, height - 1), p(width - 1, height - 1)
  ];
  // An object in one corner is OK; require agreement among three corners.
  let reference = samples[0], agreeing = 0;
  let bestCount = 0;
  for (const sample of samples) {
    const members = samples.filter(point =>
      Math.hypot(input[point] - input[sample], input[point + 1] - input[sample + 1],
        input[point + 2] - input[sample + 2]) < tolerance);
    if (members.length > bestCount) {
      bestCount = members.length;
      agreeing = members.length;
      reference = sample;
    }
  }
  if (agreeing < 3) throw new Error("Фон слишком неоднородный для удаления без ИИ");
  const [r, g, b] = [input[reference], input[reference + 1], input[reference + 2]];
  const thresholdSq = tolerance * tolerance;
  const matches = (point: number) => {
    const i = point * 4;
    const dr = input[i] - r, dg = input[i + 1] - g, db = input[i + 2] - b;
    return dr * dr + dg * dg + db * db <= thresholdSq;
  };
  const visited = new Uint8Array(count);
  const queue = new Int32Array(count);
  let head = 0, tail = 0;
  const add = (index: number) => {
    if (!visited[index] && matches(index)) {
      visited[index] = 1;
      queue[tail++] = index;
    }
  };
  for (let x = 0; x < width; x++) {
    add(x);
    add((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    add(y * width);
    add(y * width + width - 1);
  }
  while (head < tail) {
    const index = queue[head++];
    const x = index % width;
    if (x > 0) add(index - 1);
    if (x + 1 < width) add(index + 1);
    if (index >= width) add(index - width);
    if (index + width < count) add(index + width);
  }
  if (tail < count * .03 || tail > count * .96) {
    throw new Error("Не удалось безопасно отделить объект от фона. Нужен более однотонный фон.");
  }
  const result = new Uint8ClampedArray(input);
  for (let i = 0; i < count; i++) if (visited[i]) result[i * 4 + 3] = 0;
  return { pixels: result, removed: tail };
}

/** Convert one prepared local image into a transparent PNG only on success. */
export async function removeImageBackground(imageSource: string): Promise<string> {
  const image = await loadSlideImage(imageSource);
  const limit = 1100;
  const scale = Math.min(1, limit / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(2, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(2, Math.round(image.naturalHeight * scale));
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Обработка Canvas недоступна");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const processed = removeFlatBackground(data.data, canvas.width, canvas.height);
    data.data.set(processed.pixels);
    ctx.putImageData(data, 0, 0);
    const output = canvas.toDataURL("image/png");
    if (!output.startsWith("data:image/png;base64,") || output.length > MAX_STORED_CHARS) {
      throw new Error("Прозрачное PNG слишком велико для хранения. Попробуй фото попроще.");
    }
    return output;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
