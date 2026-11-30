const MAX_ENTRIES = 250;
const listeners = new Set();
let entries = [];
let state = {
  apiStatus: "not tested",
  socketConnected: false,
  locationPermission: "unknown",
  lastLocationUpdate: null,
  lastMemberLocationAt: null,
  activePoolStatus: "none",
};

const notify = () => {
  const snapshot = getDiagnosticsSnapshot();
  listeners.forEach((listener) => listener(snapshot));
};

const safeDetails = (details) => {
  if (!details || typeof details !== "object") return undefined;
  return Object.fromEntries(
    Object.entries(details).filter(([key, value]) =>
      !/(token|password|secret|authorization|body|text|latitude|longitude|email)/i.test(key) &&
      ["string", "number", "boolean"].includes(typeof value),
    ),
  );
};

export function recordDiagnostic(level, category, message, details) {
  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(),
    level,
    category,
    message,
    details: safeDetails(details),
  };
  entries = [entry, ...entries].slice(0, MAX_ENTRIES);

  console.log(`[SafeCircle][${level.toUpperCase()}][${category}] ${message}`, entry.details || "");
  notify();
  return entry;
}

export function updateDiagnosticState(patch) {
  state = { ...state, ...patch };
  notify();
}

export function getDiagnosticsSnapshot() {
  return { entries: [...entries], state: { ...state } };
}

export function subscribeDiagnostics(listener) {
  listeners.add(listener);
  listener(getDiagnosticsSnapshot());
  return () => listeners.delete(listener);
}

export function clearDiagnostics() {
  entries = [];
  notify();
}
