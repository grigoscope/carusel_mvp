import type { GenerateRequest, GenerateResponse } from "./types";

export async function generateCarousel(payload: GenerateRequest): Promise<GenerateResponse> {
  const response = await fetch("/api/v1/carousels/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    if (response.status === 422) {
      throw new Error("Проверьте тему и тезисы. Тема должна быть от 3 символов, а текст от 10.");
    }
    throw new Error("Не удалось связаться с сервером. Проверьте, запущен ли FastAPI.");
  }
  return response.json() as Promise<GenerateResponse>;
}
