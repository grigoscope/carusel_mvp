/** Account endpoints are opt-in. Never store session tokens in browser storage. */
export interface Account {
  id: string;
  email: string;
  plan: "free" | "premium" | string;
}
export interface RemoteProjectSummary {
  id: string;
  topic: string;
  created_at: number;
  updated_at: number;
}
export interface RemoteProject extends RemoteProjectSummary {
  draft: unknown;
  revision: string;
}

function csrfToken(): string {
  const match = document.cookie.split(";").map(cookie => cookie.trim())
    .find(cookie => cookie.startsWith("swipelab_csrf="));
  return match ? decodeURIComponent(match.slice("swipelab_csrf=".length)) : "";
}

export class AccountError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = "AccountError";
  }
}

async function send<T>(path: string, init: RequestInit = {}, mutation = false): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("Content-Type", "application/json");
  if (mutation) headers.set("X-CSRF-Token", csrfToken());
  let response: Response;
  try {
    response = await fetch("/api/v1" + path, {
      ...init, credentials: "same-origin", cache: "no-store", headers
    });
  } catch {
    throw new AccountError(0, "Нет связи с сервером. Попробуй позже.");
  }
  if (!response.ok) {
    const friendly: Record<number, string> = {
      400: path === "/auth/verify-email" || path === "/auth/reset-password"
        ? "Ссылка недействительна, истекла или уже использована."
        : "Проверь введённые данные.",
      401: "Неверная почта или пароль, либо сессия истекла.",
      403: "Доступ запрещён. Возможно, нужно подтвердить почту.",
      404: "Проект недоступен.",
      409: "Такой email или проект уже существует, либо достигнут лимит.",
      412: "Конфликт версий. Скачай копию несохранённых правок, затем обнови страницу, чтобы не перезаписать изменения с другого устройства.",
      422: "Проверь почту, пароль и размер проекта.",
      428: "Нужна свежая версия проекта. Перезагрузи облачный список.",
      429: "Слишком много попыток. Попробуй позже.",
      503: "Аккаунты сейчас недоступны."
    };
    throw new AccountError(response.status, friendly[response.status] ?? "Не удалось выполнить действие.");
  }
  if (response.status === 204) return undefined as T;
  return await response.json() as T;
}

export async function accountFeatureAvailable(): Promise<boolean> {
  try {
    const response = await send<{ accounts_enabled: boolean }>("/features");
    return response.accounts_enabled === true;
  } catch {
    return false;
  }
}

export async function currentAccount(): Promise<Account | null> {
  try {
    return await send<Account>("/auth/me");
  } catch (cause) {
    if (cause instanceof AccountError && cause.status === 401) return null;
    throw cause;
  }
}

export interface MailActionResult { message: string }

export function registerAccount(email: string, password: string): Promise<MailActionResult> {
  return send<MailActionResult>("/auth/register", {
    method: "POST", body: JSON.stringify({ email, password })
  });
}

export function resendVerification(email: string): Promise<MailActionResult> {
  return send<MailActionResult>("/auth/resend-verification", {
    method: "POST", body: JSON.stringify({ email })
  });
}

export function requestPasswordReset(email: string): Promise<MailActionResult> {
  return send<MailActionResult>("/auth/request-password-reset", {
    method: "POST", body: JSON.stringify({ email })
  });
}

export function verifyEmail(token: string): Promise<Account> {
  return send<Account>("/auth/verify-email", {
    method: "POST", body: JSON.stringify({ token })
  });
}

export function resetPassword(token: string, password: string): Promise<MailActionResult> {
  return send<MailActionResult>("/auth/reset-password", {
    method: "POST", body: JSON.stringify({ token, password })
  });
}

export function loginAccount(email: string, password: string): Promise<Account> {
  return send<Account>("/auth/login", {
    method: "POST", body: JSON.stringify({ email, password })
  });
}

export function logoutAccount(): Promise<void> {
  return send<void>("/auth/logout", { method: "POST" }, true);
}

export function listCloudProjects(): Promise<RemoteProjectSummary[]> {
  return send<RemoteProjectSummary[]>("/projects");
}

export function getCloudProject(id: string): Promise<RemoteProject> {
  return send<RemoteProject>("/projects/" + encodeURIComponent(id));
}

export function storeCloudProject(id: string, draft: object): Promise<RemoteProject> {
  return send<RemoteProject>("/projects/" + encodeURIComponent(id), {
    method: "PUT", headers: { "If-None-Match": "*" }, body: JSON.stringify({ draft })
  }, true);
}

/** Update only if the remote content is still the version we loaded. */
export function updateCloudProject(id: string, draft: object, revision: string): Promise<RemoteProject> {
  return send<RemoteProject>("/projects/" + encodeURIComponent(id), {
    method: "PUT", headers: { "If-Match": revision }, body: JSON.stringify({ draft })
  }, true);
}

export function deleteCloudProject(id: string, revision: string): Promise<void> {
  return send<void>("/projects/" + encodeURIComponent(id), {
    method: "DELETE", headers: { "If-Match": revision }
  }, true);
}

/** Premium AI carousel generation: cookies/CSRF remain in our API client. */
export interface AiGeneratedSlide {
  role: "cover" | "content" | "closing";
  eyebrow: string;
  title: string;
  body: string;
}
export interface AiGenerationResult {
  slides: AiGeneratedSlide[];
}
export function generatePremiumCarousel(payload: {
  prompt: string;
  slide_count: number;
  mode: "auto" | "steps" | "case" | "list";
}): Promise<AiGenerationResult> {
  return send<AiGenerationResult>("/ai/carousels/generate",{
    method:"POST",body:JSON.stringify(payload)
  },true).catch((cause:unknown)=>{
    if(cause instanceof AccountError && cause.status===403)
      throw new Error("Для генерации нужен активный Premium. Проверь вход и подписку.");
    if(cause instanceof AccountError && cause.status===503)
      throw new Error("ИИ ещё не настроен на сервере. Генерация временно недоступна.");
    if(cause instanceof AccountError && cause.status===429)
      throw new Error("Генерации происходят слишком часто. Попробуй позже.");
    throw cause;
  });
}

/** Initiate a manual email-based Premium enquiry, never a payment/activation.
 * Backend validates session, CSRF, tariff and signed-in user email.
 */
export interface PremiumEnquiryResult {
  mailto_url: string;
}
export function createPremiumEnquiry(payload:{
  period:"monthly"|"yearly"; currency:"usd"|"rub";
}):Promise<PremiumEnquiryResult> {
  return send<PremiumEnquiryResult>("/premium/requests", {
    method:"POST",body:JSON.stringify(payload)
  },true);
}
