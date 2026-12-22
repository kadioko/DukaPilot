import { t, type Lang } from "@/lib/i18n";
import { clearActiveOfflineSalesScope, hasPendingOfflineSales } from "@/lib/offlineSalesStorage";
import { clearActiveOfflineCropScope, hasPendingOfflineCropOperations } from "@/lib/offlineCropStorage";
import { clearPendingCashSessionOpen } from "@/lib/cashSessionOpenStorage";
import * as Sentry from "@sentry/nextjs";
import { diagnosticEndpoint } from "@/lib/apiDiagnostics";
import { apiRetryDelayMs, shouldRetryApiFailure } from "@/lib/apiRetry";

const PROD_API_URL = "https://dukapilotproduction.up.railway.app/api";
const LOCAL_API_URL = "http://localhost:4000/api";
const BROWSER_API_PATH = "/_api";
const REQUEST_TIMEOUT_MS = 20000;
const API_DIAGNOSTIC_DEDUP_MS = 60_000;
export const BRANCH_KEY = "dukapilot_selected_branch";
export function selectedBranchId() { return typeof window === "undefined" ? "" : sessionStorage.getItem(BRANCH_KEY) || ""; }
export async function switchBranch(id: string) {
  if (await hasPendingOfflineSales()) throw new Error("Sync or resolve pending offline sales before switching branches.");
  if (hasPendingOfflineCropOperations()) throw new Error("Sync or resolve pending crop records before switching branches.");
  clearPendingCashSessionOpen();
  sessionStorage.setItem(BRANCH_KEY, id);
  invalidateCurrentSession();
  window.location.assign("/dashboard");
}

export interface ApiErrorDetail {
  row?: number;
  field?: string;
  message: string;
}

export type ApiFailureType = "NETWORK" | "TIMEOUT" | "HTTP" | "INVALID_RESPONSE";
type ApiFailureReporting = "default" | "background" | "deferred" | "deferred-retry";

export interface ApiRequestContext {
  requestId: string;
  endpoint: string;
  method: string;
  attempt: number;
  durationMs?: number;
  timeoutStage?: "headers" | "body";
  timeoutTimerLagMs?: number;
  apiHostname: string;
  upstreamHostname?: string;
  transport: "same-origin-proxy" | "direct-api";
  gatewayError?: "ROUTER_EXTERNAL_TARGET_ERROR";
  edgeRequestId?: string;
  responseContentType?: string;
}

export class ApiError extends Error {
  status?: number;
  code?: string;
  details?: ApiErrorDetail[];
  failureType?: ApiFailureType;
  request?: ApiRequestContext;

  constructor(
    message: string,
    payload?: { code?: string; details?: ApiErrorDetail[] },
    status?: number,
    request?: ApiRequestContext,
    failureType?: ApiFailureType,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = payload?.code;
    this.details = payload?.details;
    this.request = request;
    this.failureType = failureType;
  }
}

function isProductionRuntime() {
  return process.env.NODE_ENV === "production" || process.env.NEXT_PUBLIC_VERCEL_ENV === "production";
}

function normalizeBaseUrl(url?: string): string {
  const normalized = String(url || "").trim().replace(/\n/g, "").replace(/\/$/, "");
  if (!normalized) return isProductionRuntime() ? PROD_API_URL : LOCAL_API_URL;
  const staleHost = ["dukaos", "production.up.railway.app"].join("-");
  if (normalized.includes(staleHost)) return PROD_API_URL;
  try {
    const parsed = new URL(normalized);
    const isLocal = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
    if (isProductionRuntime() && (isLocal || parsed.protocol !== "https:")) return PROD_API_URL;
    if (!isProductionRuntime() && parsed.protocol !== "https:" && !isLocal) return PROD_API_URL;
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return isProductionRuntime() ? PROD_API_URL : LOCAL_API_URL;
  }
}

function getBaseUrl(): string {
  if (typeof window !== "undefined" && window.location.hostname !== "localhost") {
    return BROWSER_API_PATH;
  }

  if (process.env.NEXT_PUBLIC_API_URL) {
    return normalizeBaseUrl(process.env.NEXT_PUBLIC_API_URL);
  }

  return normalizeBaseUrl();
}

export function createApiRequestId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function requestContext(baseUrl: string, path: string, method: string, requestId: string, attempt = 1): ApiRequestContext {
  const endpoint = diagnosticEndpoint(path);
  const browserOrigin = typeof window !== "undefined" ? window.location.origin : PROD_API_URL;
  try {
    const target = new URL(baseUrl, browserOrigin);
    const proxy = baseUrl === BROWSER_API_PATH;
    return {
      requestId,
      endpoint,
      method,
      attempt,
      apiHostname: target.hostname || "same-origin",
      ...(proxy ? { upstreamHostname: new URL(PROD_API_URL).hostname } : {}),
      transport: proxy ? "same-origin-proxy" : "direct-api",
    };
  } catch {
    return { requestId, endpoint, method, attempt, apiHostname: "invalid-url", transport: "direct-api" };
  }
}

const lastApiDiagnosticAt = new Map<string, number>();

function reportApiFailure(error: ApiError, context: ApiRequestContext, reporting: ApiFailureReporting = "default") {
  const status = error.status;
  const failureType = error.failureType || "HTTP";
  const data = {
    requestId: context.requestId,
    endpoint: context.endpoint,
    method: context.method,
    attempt: context.attempt,
    durationMs: context.durationMs,
    timeoutStage: context.timeoutStage,
    timeoutTimerLagMs: context.timeoutTimerLagMs,
    apiHostname: context.apiHostname,
    upstreamHostname: context.upstreamHostname,
    transport: context.transport,
    gatewayError: context.gatewayError,
    edgeRequestId: context.edgeRequestId,
    responseContentType: context.responseContentType,
    status,
    networkErrorType: failureType === "NETWORK" ? "fetch-rejected" : undefined,
    timedOut: failureType === "TIMEOUT",
  };

  // Keep expected authorization/validation outcomes out of the error stream,
  // but leave a safe breadcrumb for any later error on the same session.
  Sentry.addBreadcrumb({ category: "api", level: status && status < 500 ? "info" : "error", message: `API ${context.method} ${context.endpoint} failed`, data });
  if (reporting === "deferred-retry" && (failureType === "INVALID_RESPONSE" || [502, 503, 504].includes(status || 0) || context.gatewayError === "ROUTER_EXTERNAL_TARGET_ERROR")) return;
  if (failureType === "HTTP" && status && status < 500) return;

  // Header counts and similar shell refreshes must never turn a short-lived
  // connection interruption into a product error. Keep the breadcrumb so a
  // later, relevant issue still has the network context.
  if (["background", "deferred", "deferred-retry"].includes(reporting) && (failureType === "NETWORK" || failureType === "TIMEOUT")) return;

  const key = `${failureType}:${status || "none"}:${context.method}:${context.endpoint}:${context.apiHostname}`;
  const now = Date.now();
  if ((lastApiDiagnosticAt.get(key) || 0) + API_DIAGNOSTIC_DEDUP_MS > now) return;
  lastApiDiagnosticAt.set(key, now);

  Sentry.withScope((scope) => {
    scope.setTag("api.endpoint", context.endpoint);
    scope.setTag("api.method", context.method);
    scope.setTag("api.hostname", context.apiHostname);
    scope.setTag("api.transport", context.transport);
    scope.setTag("api.failure_type", failureType);
    scope.setTag("api.attempt", String(context.attempt));
    if (status) scope.setTag("api.status", String(status));
    scope.setContext("api_request", data);
    const network = typeof navigator === "undefined"
      ? undefined
      : (navigator as Navigator & { connection?: { type?: string; effectiveType?: string; rtt?: number; downlink?: number } }).connection;
    scope.setContext("client_connectivity", {
      online: typeof navigator === "undefined" ? undefined : navigator.onLine,
      visibilityState: typeof document === "undefined" ? undefined : document.visibilityState,
      connectionType: network?.type,
      effectiveType: network?.effectiveType,
      rttMs: Number.isFinite(network?.rtt) ? network?.rtt : undefined,
      downlinkMbps: Number.isFinite(network?.downlink) ? network?.downlink : undefined,
      language: typeof navigator === "undefined" ? undefined : navigator.language,
      environment: process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.NODE_ENV || "unknown",
    });
    scope.setFingerprint(["api-request", failureType, context.method, context.endpoint, String(status || "none")]);
    Sentry.captureException(error);
  });
}

export function isNetworkError(error: unknown): error is ApiError {
  return error instanceof ApiError && (error.failureType === "NETWORK" || error.failureType === "TIMEOUT");
}

function isAbortError(cause: unknown) {
  return typeof cause === "object" && cause !== null && "name" in cause && cause.name === "AbortError";
}

function nowMs() {
  return typeof performance === "undefined" ? Date.now() : performance.now();
}

function scheduleRequestTimeout(controller: AbortController, context: ApiRequestContext, stage: "headers" | "body") {
  const deadline = nowMs() + REQUEST_TIMEOUT_MS;
  return setTimeout(() => {
    context.timeoutStage = stage;
    context.timeoutTimerLagMs = Math.max(0, Math.round(nowMs() - deadline));
    controller.abort();
  }, REQUEST_TIMEOUT_MS);
}

export function getFriendlyErrorMessage(message: string, lang: Lang): string {
  const normalized = message.trim();

  if (normalized === "Invalid phone or PIN") {
    return t("auth.error.invalidCredentials", lang);
  }

  if (normalized === "No account found for this phone number") {
    return t("auth.error.accountNotFound", lang);
  }
  if (normalized === "This phone number needs account review. Contact DukaPilot support.") {
    return lang === "sw" ? "Nambari hii inahitaji ukaguzi wa akaunti. Wasiliana na msaada wa DukaPilot." : normalized;
  }

  if (normalized === "Session expired") {
    return t("auth.error.sessionExpired", lang);
  }

  if (normalized.includes("Too many authentication attempts")) {
    return t("auth.error.rateLimited", lang);
  }

  if (normalized === "Unable to reach the DukaPilot server. Confirm the API URL is correct and the backend is online.") {
    return t("api.error.unavailable", lang);
  }

  if (normalized === "The request timed out. Please try again.") {
    return t("api.error.timeout", lang);
  }

  if (normalized === "The DukaPilot server returned an unexpected response format.") {
    return t("auth.error.unexpectedResponse", lang);
  }

  if (normalized === "Subscription required" || normalized === "SUBSCRIPTION_REQUIRED") {
    return t("billing.subscriptionRequired", lang);
  }

  if (normalized === "Pro plan required" || normalized === "PLAN_UPGRADE_REQUIRED" || normalized.includes("requires DukaPilot Pro")) {
    return lang === "sw" ? "Sehemu hii inahitaji mpango wa DukaPilot Pro." : "This feature requires the DukaPilot Pro plan.";
  }

  return normalized;
}

function getHttpErrorMessage(status: number, rawMessage: string, lang: Lang) {
  if (status >= 500) return t("api.error.temporary", lang);
  const knownMessage = getFriendlyErrorMessage(rawMessage, lang);
  if (knownMessage !== rawMessage) return knownMessage;
  if (status === 401) return t("auth.error.sessionExpired", lang);
  if (status === 403) return t("api.error.permissionDenied", lang);
  if (status === 404) return t("api.error.notFound", lang);
  return rawMessage;
}

let refreshingPromise: Promise<boolean> | null = null;
let authFailureHandled = false;
const SESSION_HINT_KEY = "dukapilot_session_active";
let currentSessionCache: { value: unknown; expiresAt: number } | null = null;
let currentSessionRequest: Promise<unknown> | null = null;
let currentSessionGeneration = 0;

function handleAuthenticationFailure() {
  if (typeof window !== "undefined" && !authFailureHandled) {
    authFailureHandled = true;
    const hadActiveSession = window.localStorage.getItem(SESSION_HINT_KEY) === "1";
    window.localStorage.removeItem(SESSION_HINT_KEY);
    clearPendingCashSessionOpen();
    if (window.location.pathname !== "/") {
      window.location.href = hadActiveSession ? "/?notice=session-expired" : "/?notice=login-required";
    }
  }
}

async function tryRefreshToken(): Promise<boolean> {
  if (refreshingPromise) return refreshingPromise;

  refreshingPromise = (async () => {
    try {
      const baseUrl = getBaseUrl();
      const res = await fetch(`${baseUrl}/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) return false;
      return true;
    } catch {
      return false;
    } finally {
      refreshingPromise = null;
    }
  })();

  return refreshingPromise;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  lang: Lang = "en",
  _isRetry = false,
  reporting: ApiFailureReporting = "default",
  attempt = 1,
  deferFailureReporting = false,
): Promise<T> {
  const baseUrl = getBaseUrl();
  const requestId = createApiRequestId();
  const startedAt = nowMs();
  const context = requestContext(baseUrl, path, options.method || "GET", requestId, attempt);
  const reportFailure = (error: ApiError) => {
    if (!deferFailureReporting) reportApiFailure(error, context, reporting);
  };
  if (["/auth/login", "/auth/logout", "/auth/register"].includes(path) && typeof window !== "undefined") {
    sessionStorage.removeItem(BRANCH_KEY);
    clearPendingCashSessionOpen();
    if (path === "/auth/login" || path === "/auth/register") {
      clearActiveOfflineSalesScope();
      clearActiveOfflineCropScope();
    }
  }
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-DukaPilot-Language": lang,
    "X-Request-ID": requestId,
    ...(selectedBranchId() ? { "X-DukaPilot-Branch": selectedBranchId() } : {}),
    ...(options.headers as Record<string, string>),
  };

  let res: Response;
  const controller = new AbortController();
  const externalSignal = options.signal;
  const cancelRequest = () => controller.abort();
  if (externalSignal?.aborted) cancelRequest();
  else externalSignal?.addEventListener("abort", cancelRequest, { once: true });
  const timeoutId = scheduleRequestTimeout(controller, context, "headers");
  try {
    res = await fetch(`${baseUrl}${path}`, { ...options, headers, credentials: "include", signal: controller.signal });
  } catch (cause) {
    if (externalSignal?.aborted) throw new DOMException("Request cancelled", "AbortError");
    const timedOut = context.timeoutStage === "headers" || isAbortError(cause);
    const error = new ApiError(
      timedOut ? t("api.error.timeout", lang) : t("api.error.unavailable", lang),
      undefined,
      undefined,
      context,
      timedOut ? "TIMEOUT" : "NETWORK",
    );
    context.durationMs = Math.max(0, Math.round(nowMs() - startedAt));
    reportFailure(error);
    throw error;
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener("abort", cancelRequest);
  }
  context.durationMs = Math.max(0, Math.round(nowMs() - startedAt));
  const responseRequestId = res.headers.get("x-request-id");
  if (responseRequestId && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(responseRequestId)) {
    context.requestId = responseRequestId;
  }
  const edgeRequestId = res.headers.get("x-vercel-id");
  if (edgeRequestId && edgeRequestId.length <= 200 && !/[\r\n]/.test(edgeRequestId)) context.edgeRequestId = edgeRequestId;
  const contentType = res.headers.get("content-type") || "";
  context.responseContentType = contentType.slice(0, 120);

  // On 401, attempt token refresh once then retry
  // A failed sign-in is not an expired session. Read its response normally so
  // the login form can explain whether to retry a PIN or create an account.
  const canRefreshSession = path !== "/auth/login" && path !== "/auth/register";
  if (res.status === 401 && canRefreshSession && !_isRetry) {
    const refreshed = await tryRefreshToken();
    if (refreshed) {
      return request<T>(path, options, lang, true, reporting, attempt, deferFailureReporting);
    }
    handleAuthenticationFailure();
    const error = new ApiError(t("auth.error.sessionExpired", lang), undefined, 401, context, "HTTP");
    reportFailure(error);
    throw error;
  }

  if (res.status === 401 && canRefreshSession) {
    handleAuthenticationFailure();
    const error = new ApiError(t("auth.error.sessionExpired", lang), undefined, 401, context, "HTTP");
    reportFailure(error);
    throw error;
  }

  if (res.status === 204) return undefined as T;

  const isJson = contentType.includes("application/json");
  let payload: string | { error?: string; code?: string; details?: ApiErrorDetail[] } | null;
  if (externalSignal?.aborted) cancelRequest();
  else externalSignal?.addEventListener("abort", cancelRequest, { once: true });
  const bodyTimeoutId = scheduleRequestTimeout(controller, context, "body");
  try {
    payload = isJson ? await res.json() : await res.text();
  } catch (cause) {
    if (externalSignal?.aborted) throw new DOMException("Request cancelled", "AbortError");
    const failureType = !res.ok ? "HTTP" : context.timeoutStage === "body" ? "TIMEOUT" : cause instanceof SyntaxError ? "INVALID_RESPONSE" : "NETWORK";
    const message = !res.ok ? getHttpErrorMessage(res.status, "", lang) : failureType === "TIMEOUT" ? t("api.error.timeout", lang) : failureType === "NETWORK" ? t("api.error.unavailable", lang) : t("auth.error.unexpectedResponse", lang);
    context.durationMs = Math.max(0, Math.round(nowMs() - startedAt));
    const error = new ApiError(message, undefined, res.status, context, failureType);
    reportFailure(error);
    throw error;
  } finally {
    clearTimeout(bodyTimeoutId);
    externalSignal?.removeEventListener("abort", cancelRequest);
  }
  context.durationMs = Math.max(0, Math.round(nowMs() - startedAt));

  if (!res.ok) {
    const rawMessage =
      typeof payload === "string"
        ? payload || `Request failed with status ${res.status}`
        : payload?.error || `Request failed with status ${res.status}`;

    if (res.status >= 500 && typeof rawMessage === "string" && rawMessage.includes("ROUTER_EXTERNAL_TARGET_ERROR")) {
      context.gatewayError = "ROUTER_EXTERNAL_TARGET_ERROR";
    }

    const error = new ApiError(getHttpErrorMessage(res.status, rawMessage, lang), typeof payload === "string" ? undefined : payload || undefined, res.status, context, "HTTP");
    reportFailure(error);
    throw error;
  }

  if (!isJson) {
    const error = new ApiError(t("auth.error.unexpectedResponse", lang), undefined, res.status, context, "INVALID_RESPONSE");
    reportFailure(error);
    throw error;
  }

  return payload as T;
}

async function retryNetworkRequest<T>(
  path: string,
  options: RequestInit = {},
  lang: Lang | undefined,
  firstAttemptReporting: ApiFailureReporting,
  retryReporting: ApiFailureReporting,
  retryGatewayErrors = false,
): Promise<T> {
  const startedAt = Date.now();
  const initialBranch = selectedBranchId();
  let attempt = 1;
  while (true) {
    try {
      return await request<T>(path, options, lang, false, retryGatewayErrors ? "deferred-retry" : firstAttemptReporting, attempt, true);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;

      if (!shouldRetryApiFailure({
        failureType: error.failureType,
        status: error.status,
        gatewayError: error.request?.gatewayError,
      }, attempt, retryGatewayErrors)) {
        if (error.request) reportApiFailure(error, error.request, attempt === 1 ? firstAttemptReporting : retryReporting);
        throw error;
      }

      await new Promise((resolve) => setTimeout(resolve, apiRetryDelayMs(attempt, error.failureType)));
      if (options.signal?.aborted) throw new DOMException("Request cancelled", "AbortError");
      // A suspended tab may resume a retry timer minutes later. Do not replay
      // stale credentials or an adjustment after the user switched branches.
      if ((path === "/auth/login" && Date.now() - startedAt > 2 * REQUEST_TIMEOUT_MS)
        || (path === "/stock/adjust" && selectedBranchId() !== initialBranch)) {
        if (error.request) reportApiFailure(error, error.request, retryReporting);
        throw error;
      }
      attempt += 1;
    }
  }
}

async function backgroundRequest<T>(path: string, options: RequestInit = {}, lang?: Lang): Promise<T> {
  // A browser can briefly lose the connection during navigation or wake-up.
  // These calls are either shell reads or the idempotent logout route.
  return retryNetworkRequest<T>(path, options, lang, "background", "background");
}

async function readRequest<T>(path: string, lang?: Lang, signal?: AbortSignal): Promise<T> {
  // GETs can be retried after a lost response or transient gateway failure.
  return retryNetworkRequest<T>(path, { signal }, lang, "deferred", "default", true);
}

export const api = {
  get: <T>(path: string, lang?: Lang, signal?: AbortSignal) => readRequest<T>(path, lang, signal),
  getRecoverable: <T>(path: string, lang?: Lang, signal?: AbortSignal) => retryNetworkRequest<T>(path, { signal }, lang, "deferred", "deferred", true),
  getBackground: <T>(path: string, lang?: Lang) => backgroundRequest<T>(path, {}, lang),
  postBackground: <T>(path: string, body: unknown, lang?: Lang) =>
    backgroundRequest<T>(path, { method: "POST", body: JSON.stringify(body) }, lang),
  postBestEffort: <T>(path: string, body: unknown, lang?: Lang) =>
    request<T>(path, { method: "POST", body: JSON.stringify(body) }, lang, false, "background"),
  post: <T>(path: string, body: unknown, lang?: Lang) => {
    const options = { method: "POST", body: JSON.stringify(body) };
    if (path === "/sales") {
      // A final transport failure is queued locally by the POS and retried
      // with the same clientReference; the sync history is the durable signal.
      return retryNetworkRequest<T>(path, options, lang, "deferred", "deferred");
    }
    if (
      path === "/stock/adjust" &&
      typeof body === "object" && body !== null &&
      "productId" in body && typeof body.productId === "string" && body.productId &&
      "requestKey" in body && typeof body.requestKey === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestKey)
    ) {
      // StockMovement deduplicates this product/key and rejects changed payloads.
      return retryNetworkRequest<T>(path, options, lang, "deferred", "default", true);
    }
    if (
      path === "/products" &&
      typeof body === "object" && body !== null &&
      "createRequestId" in body &&
      typeof body.createRequestId === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.createRequestId)
    ) {
      // Product creation is server-idempotent; retry a lost response with the same key.
      return retryNetworkRequest<T>(path, options, lang, "deferred", "default", true);
    }
    if (
      path === "/cash-sessions/open" &&
      typeof body === "object" && body !== null &&
      "clientRequestId" in body &&
      typeof body.clientRequestId === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.clientRequestId)
    ) {
      // The server persists this key with the opened session, making uncertain retries safe.
      return retryNetworkRequest<T>(path, options, lang, "deferred", "default", true);
    }
    if (path === "/auth/login") return retryNetworkRequest<T>(path, options, lang, "deferred", "default");
    return request<T>(path, options, lang);
  },
  patch: <T>(path: string, body: unknown, lang?: Lang) =>
    path === "/settings/menu" || path === "/settings/profile"
      ? retryNetworkRequest<T>(path, { method: "PATCH", body: JSON.stringify(body) }, lang, "deferred", "default")
      : request<T>(path, { method: "PATCH", body: JSON.stringify(body) }, lang),
  put: <T>(path: string, body: unknown, lang?: Lang) =>
    request<T>(path, { method: "PUT", body: JSON.stringify(body) }, lang),
  delete: <T>(path: string, lang?: Lang) => request<T>(path, { method: "DELETE" }, lang),
};

// AppShell and route pages often mount together. Coalesce the same session
// lookup so navigation does not create a fan-out of /auth/me requests.
export async function getCurrentSession<T>(): Promise<T> {
  if (currentSessionCache && currentSessionCache.expiresAt > Date.now()) return currentSessionCache.value as T;
  if (currentSessionRequest) return currentSessionRequest as Promise<T>;
  const generation = currentSessionGeneration;
  const request = api.get<T>("/auth/me")
    .then((value) => {
      if (generation === currentSessionGeneration) currentSessionCache = { value, expiresAt: Date.now() + 30_000 };
      return value;
    })
    .finally(() => { if (currentSessionRequest === request) currentSessionRequest = null; });
  currentSessionRequest = request;
  return request;
}

// Public pages may personalize optional content, but a missing session must
// never redirect a signed-out visitor away from the page.
export async function getOptionalCurrentSession<T>(): Promise<T | null> {
  try {
    const res = await fetch(`${getBaseUrl()}/auth/me`, { credentials: "include", headers: { "X-DukaPilot-Language": "en" } });
    if (!res.ok) return null;
    return await res.json() as T;
  } catch {
    return null;
  }
}

export function invalidateCurrentSession() {
  currentSessionGeneration += 1;
  currentSessionCache = null;
  currentSessionRequest = null;
}

export async function downloadFile(path: string, filename: string, lang: Lang = "en") {
  const headers: Record<string, string> = selectedBranchId() ? { "X-DukaPilot-Branch": selectedBranchId() } : {};

  const res = await fetch(`${getBaseUrl()}${path}`, { headers, credentials: "include" });
  if (!res.ok) {
    const payload = await res.text();
    throw new Error(getFriendlyErrorMessage(payload || `Request failed with status ${res.status}`, lang));
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function setToken(_token?: string) {
  authFailureHandled = false;
  // Kept as a compatibility no-op for older callers. Authentication lives in
  // Secure, HttpOnly cookies and no access token is stored in browser script.
}

export function markSessionActive() {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(SESSION_HINT_KEY, "1");
  }
  authFailureHandled = false;
}

export function hasSessionHint(): boolean {
  return typeof window !== "undefined" && window.localStorage.getItem(SESSION_HINT_KEY) === "1";
}

export function clearToken() {
  invalidateCurrentSession();
  if (typeof window !== "undefined") {
    clearActiveOfflineSalesScope();
    sessionStorage.removeItem(BRANCH_KEY);
    localStorage.removeItem(SESSION_HINT_KEY);
    localStorage.removeItem("dukapilot_token");
    localStorage.removeItem("dukaos_token");
  }
}

export function formatTZS(amount: number): string {
  return `TZS ${Number(amount).toLocaleString("en-TZ")}`;
}
