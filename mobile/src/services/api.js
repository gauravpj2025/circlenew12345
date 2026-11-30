import { create } from "axios";
import { recordDiagnostic, updateDiagnosticState } from "./diagnostics";

const API_ERROR_LOG_WINDOW_MS = 30000;
const MAX_SAFE_GET_RETRIES = 2;
const recentFailures = new Map();
const retryDelay = (attempt) => new Promise((resolve) => {
  setTimeout(resolve, 400 * (2 ** (attempt - 1)) + Math.floor(Math.random() * 250));
});

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL || "https://circlenew12345.onrender.com/api";

let authToken = null;

export const setAuthToken = (token) => {
  authToken = token;
};

const api = create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: { "Content-Type": "application/json" },
});

api.interceptors.request.use((config) => {
  config.metadata = { startedAt: Date.now() };
  if (authToken) {
    config.headers.Authorization = `Bearer ${authToken}`;
  } else {
    delete config.headers.Authorization;
  }
  return config;
});

const endpointPath = (config) => {
  const endpoint = (config?.url || "unknown").split("?")[0];
  if (endpoint.startsWith("http")) {
    try {
      return new URL(endpoint).pathname;
    } catch {
      return "unknown";
    }
  }
  return endpoint;
};

api.interceptors.response.use(
  (response) => {
    const config = response.config;
    const durationMs = Date.now() - (config.metadata?.startedAt || Date.now());
    const endpoint = endpointPath(config);
    recordDiagnostic("success", "API", `${config.method?.toUpperCase()} ${endpoint} → ${response.status}`, {
      status: response.status,
      durationMs,
    });
    updateDiagnosticState({ apiStatus: "connected" });
    return response;
  },
  (error) => {
    if (error?.code === "ERR_CANCELED") return Promise.reject(error);
    const config = error?.config;
    const status = error?.response?.status;
    const isSafeGet = config?.method?.toLowerCase() === "get";
    const transientFailure = !error?.response ||
      [408, 425, 429, 500, 502, 503, 504].includes(status);
    const retryCount = config?._safeRetryCount || 0;
    if (
      isSafeGet &&
      !config.skipSafeRetries &&
      transientFailure &&
      retryCount < MAX_SAFE_GET_RETRIES
    ) {
      config._safeRetryCount = retryCount + 1;
      recordDiagnostic("warn", "API", `Retrying GET ${endpointPath(config)}`, {
        attempt: config._safeRetryCount,
        status: status || "no response",
      });
      return retryDelay(config._safeRetryCount).then(() => api.request(config));
    }
    const durationMs = config?.metadata?.startedAt
      ? Date.now() - config.metadata.startedAt
      : undefined;
    const endpoint = endpointPath(config);
    const method = config?.method?.toUpperCase() || "REQUEST";
    const failureKey = `${method} ${endpoint}:${status || error?.code || "no response"}`;
    const now = Date.now();
    const previousFailure = recentFailures.get(failureKey);
    if (previousFailure && now - previousFailure.loggedAt < API_ERROR_LOG_WINDOW_MS) {
      recentFailures.set(failureKey, { ...previousFailure, suppressed: previousFailure.suppressed + 1 });
    } else {
      recordDiagnostic("error", "API", `${method} ${endpoint} failed`, {
        status: status || "no response",
        code: error?.code || error?.name || "unknown",
        durationMs,
        repeatedFailuresSuppressed: previousFailure?.suppressed || 0,
      });
      recentFailures.set(failureKey, { loggedAt: now, suppressed: 0 });
    }
    updateDiagnosticState({ apiStatus: status ? `HTTP ${status}` : "unreachable" });
    return Promise.reject(error);
  },
);

export const getErrorMessage = (error, fallback = "Something went wrong.") => {
  if (error?.response?.data?.message) return error.response.data.message;
  if (error?.code === "ECONNABORTED") return "The server took too long to respond.";
  if (error?.request) return "Can’t reach the server. Check your connection and API address.";
  return error?.message || fallback;
};

export default api;
