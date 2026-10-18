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

