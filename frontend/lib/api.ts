import { clearSession, getAccessToken } from "@/lib/auth-storage";

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4001/api";

type FieldError = {
  field?: string;
  message: string;
};

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly fieldErrors: FieldError[];

  constructor(
    message: string,
    status: number,
    code?: string,
    fieldErrors: FieldError[] = [],
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

type ApiFetchOptions = RequestInit & {
  /** Giriş gibi isteklerde 401, oturum düşmesi değil hatalı bilgi demektir. */
  skipAuthRedirect?: boolean;
};

export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const { skipAuthRedirect, ...init } = options;
  const token = getAccessToken();
  const headers = new Headers(init.headers);

  if (init.body && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;

  try {
    response = await fetch(`${API_URL}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(
      "Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.",
      0,
      "NETWORK_ERROR",
    );
  }

  const data =
    response.status === 204 ? null : await response.json().catch(() => null);

  if (response.status === 401 && !skipAuthRedirect) {
    clearSession();

    if (
      typeof window !== "undefined" &&
      window.location.pathname !== "/login"
    ) {
      window.location.replace("/login");
    }
  }

  if (!response.ok) {
    throw new ApiError(
      data?.message ?? "İstek sırasında bir hata oluştu.",
      response.status,
      data?.code,
      data?.errors ?? [],
    );
  }

  return data as T;
}
/** Backend'in alan hatalarını { alanAdı: mesaj } haline getirir. */
export function getFieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError)) {
    return {};
  }

  return Object.fromEntries(
    error.fieldErrors
      .filter((item) => item.field)
      .map((item) => [
        item.field!.replace(/^(body|query|params)\./, ""),
        item.message,
      ]),
  );
}
