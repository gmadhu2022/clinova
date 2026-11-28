const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? "/api/v1";
const TOKEN_KEY = "clinova.token";

export class ApiError extends Error {
  status: number;
  errors: Record<string, string>;
  data: unknown;
  constructor(status: number, message: string, errors: Record<string, string> = {}, data?: unknown) {
    super(message);
    this.status = status;
    this.errors = errors;
    this.data = data;
  }
}

export const tokenStore = {
  get: () => sessionStorage.getItem(TOKEN_KEY),
  set: (t: string) => sessionStorage.setItem(TOKEN_KEY, t),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
};

let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

async function request<T>(method: string, path: string, body?: unknown, isForm = false): Promise<T> {
  const headers: Record<string, string> = {};
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
  });
  if (res.status === 401 && !path.startsWith("/auth/login")) {
    onUnauthorized();
  }
  const ct = res.headers.get("content-type") ?? "";
  const data = ct.includes("application/json") ? await res.json() : await res.text();
  if (!res.ok) {
    if (typeof data === "string" && /<html|<!doctype/i.test(data)) {
      const title = data.match(/<title>([^<]*)<\/title>/i)?.[1]?.trim();
      throw new ApiError(res.status, `The Clinova server is not reachable (${title || `HTTP ${res.status}`}). Check that the backend service is running.`, {}, data);
    }
    const detail = (data as { detail?: unknown })?.detail ?? data;
    if (typeof detail === "string") throw new ApiError(res.status, detail, {}, data);
    if (detail && typeof detail === "object" && "message" in detail) {
      const d = detail as { message: string; errors?: Record<string, string> };
      throw new ApiError(res.status, d.message, d.errors ?? {}, detail);
    }
    throw new ApiError(res.status, `Request failed (${res.status})`, {}, data);
  }
  return data as T;
}

export const api = {
  get: <T>(p: string) => request<T>("GET", p),
  post: <T>(p: string, b?: unknown) => request<T>("POST", p, b ?? {}),
  put: <T>(p: string, b: unknown) => request<T>("PUT", p, b),
  patch: <T>(p: string, b: unknown) => request<T>("PATCH", p, b),
  del: <T>(p: string) => request<T>("DELETE", p),
  upload: <T>(p: string, f: FormData) => request<T>("POST", p, f, true),
};

export async function download(path: string, filename: string) {
  const res = await fetch(BASE + path, { headers: { Authorization: `Bearer ${tokenStore.get()}` } });
  if (!res.ok) throw new ApiError(res.status, "Download failed");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
