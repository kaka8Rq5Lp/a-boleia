import AsyncStorage from "@react-native-async-storage/async-storage";
import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { Platform } from "react-native";

const DEFAULT_API_URL = Platform.OS === "android" ? "http://10.0.2.2:4000" : "http://localhost:4000";
const PUBLIC_API_URL = "https://a-boleia.onrender.com";

function defaultApiUrl(): string {
  if (Capacitor.isNativePlatform()) return PUBLIC_API_URL;
  if (Platform.OS === "web" && typeof window !== "undefined" && window.location?.origin) {
    if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
      return "http://localhost:4000";
    }
    return window.location.origin;
  }
  if (Platform.OS === "android" && __DEV__) return DEFAULT_API_URL;
  if (Platform.OS !== "web") return PUBLIC_API_URL;
  return DEFAULT_API_URL;
}

/** Base URL of the A Boleia API. Configure EXPO_PUBLIC_API_URL in .env for devices/production. */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || defaultApiUrl()).replace(/\/+$/, "");

const TOKEN_STORAGE_KEY = "a_boleia_session_token";

let currentToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export class ApiError extends Error {
  status: number;
  code: string | undefined;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export function setApiToken(token: string | null): void {
  currentToken = token;
}

export function getApiToken(): string | null {
  return currentToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export async function loadStoredToken(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export async function storeToken(token: string): Promise<void> {
  try {
    await AsyncStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // If storage is unavailable the session still works in memory.
  }
}

export async function clearStoredToken(): Promise<void> {
  try {
    await AsyncStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
}

/** Resolves relative /uploads/... paths to the API server; leaves absolute/data URLs untouched. */
export function mediaUrl(url: string | null | undefined): string {
  if (!url) return "";
  if (/^(https?:|data:|blob:|file:)/i.test(url)) return url;
  return `${API_URL}${url.startsWith("/") ? "" : "/"}${url}`;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH";
  body?: unknown;
  timeoutMs?: number;
  handleUnauthorized?: boolean;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, timeoutMs = 60_000, handleUnauthorized = true } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (currentToken) headers.Authorization = `Bearer ${currentToken}`;

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    throw new ApiError(
      0,
      aborted
        ? "O servidor demorou demasiado a responder. Tenta novamente."
        : "Não foi possível contactar o servidor. Verifica a tua ligação à internet.",
      "network_error",
    );
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text().catch(() => "");
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const record = (data && typeof data === "object" ? data : {}) as { error?: unknown; code?: unknown };
    const message =
      typeof record.error === "string" ? record.error : `O servidor respondeu com um erro (${response.status}).`;
    const code = typeof record.code === "string" ? record.code : undefined;
    if (response.status === 401 && currentToken && handleUnauthorized) {
      unauthorizedHandler?.();
    }
    throw new ApiError(response.status, message, code);
  }

  return data as T;
}

export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "GET" }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "POST", body: body ?? {} }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "PATCH", body: body ?? {} }),
};

/**
 * POST helper for GPS uploads. On native Android it goes through CapacitorHttp (native HTTP)
 * so background location sharing keeps sending fixes even when the WebView is throttled.
 */
export async function apiPostNative<T>(path: string, body: unknown): Promise<T> {
  if (!Capacitor.isNativePlatform()) {
    return apiRequest<T>(path, { method: "POST", body });
  }
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  if (currentToken) headers.Authorization = `Bearer ${currentToken}`;
  let response;
  try {
    response = await CapacitorHttp.post({
      url: `${API_URL}${path}`,
      headers,
      data: body,
    });
  } catch {
    throw new ApiError(0, "Não foi possível contactar o servidor. Verifica a tua ligação à internet.", "network_error");
  }
  let data: unknown = response.data;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      data = null;
    }
  }
  if (response.status < 200 || response.status >= 300) {
    const record = (data && typeof data === "object" ? data : {}) as { error?: unknown; code?: unknown };
    const message =
      typeof record.error === "string"
        ? record.error
        : `O servidor respondeu com um erro (${response.status}).`;
    const code = typeof record.code === "string" ? record.code : undefined;
    if (response.status === 401 && currentToken) unauthorizedHandler?.();
    throw new ApiError(response.status, message, code);
  }
  return data as T;
}

/** Human-friendly error message for any thrown value. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Ocorreu um erro inesperado. Tenta novamente.";
}
