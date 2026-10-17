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
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", 0.82);
    if (!data.startsWith("data:image/jpeg;") || data.length > MAX_STORED_CHARS) {
      throw new Error("Изображение слишком большое для локального черновика");
    }
    canvas.width = 0;
    canvas.height = 0;
    return data;
  } finally {
    URL.revokeObjectURL(url);
  }
}
