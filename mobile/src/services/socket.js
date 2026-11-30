import { io } from "socket.io-client";
import { API_BASE_URL } from "./api";
import { recordDiagnostic, updateDiagnosticState } from "./diagnostics";

export const SOCKET_URL =
  process.env.EXPO_PUBLIC_SOCKET_URL ||
  API_BASE_URL.replace(/\/api\/?$/, "").replace(/\/$/, "");

const connectedSockets = new Set();
let locationEventCount = 0;

export const connectSocket = (token) => {
  recordDiagnostic("info", "Socket", "Connecting to real-time service");
  const socket = io(SOCKET_URL, {
    auth: { token },
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
  });
  socket.on("connect", () => {
    connectedSockets.add(socket);
    recordDiagnostic("success", "Socket", "Connected", { socketId: socket.id });
    updateDiagnosticState({ socketConnected: true });
  });
  socket.on("disconnect", (reason) => {
    connectedSockets.delete(socket);
    recordDiagnostic("warn", "Socket", "Disconnected", { reason });
    updateDiagnosticState({ socketConnected: connectedSockets.size > 0 });
  });
  socket.on("connect_error", (error) => {
    recordDiagnostic("error", "Socket", "Connection failed", { code: error?.message || "unknown" });
    updateDiagnosticState({ socketConnected: connectedSockets.size > 0 });
  });
  socket.io.on("reconnect_attempt", (attempt) => {
    recordDiagnostic("warn", "Socket", "Reconnecting", { attempt });
  });
  socket.io.on("reconnect", (attempt) => {
    recordDiagnostic("success", "Socket", "Reconnected", { attempt });
  });
  return socket;
};

export const emitSocketEvent = (socket, eventName, payload, details = {}) => {
  if (!socket) {
    recordDiagnostic("error", "Socket", `Could not emit ${eventName}: socket is unavailable`);
    return false;
  }
  if (eventName === "update-pool-location") {
    locationEventCount += 1;
    if (locationEventCount === 1 || locationEventCount % 5 === 0) {
      recordDiagnostic("info", "Socket", `Sending ${eventName}`, { ...details, sample: locationEventCount });
    }
  } else {
    recordDiagnostic(
      socket.connected ? "info" : "warn",
      "Socket",
      `Sending ${eventName}${socket.connected ? "" : " while disconnected"}`,
      details,
    );
  }
  socket.emit(eventName, payload);
  return true;
};
