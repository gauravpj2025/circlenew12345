import { io } from "socket.io-client";
import { API_BASE_URL } from "./api";

const socketUrl =
  process.env.EXPO_PUBLIC_SOCKET_URL ||
  API_BASE_URL.replace(/\/api\/?$/, "").replace(/\/$/, "");

export const connectSocket = (token) =>
  io(socketUrl, {
    auth: { token },
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
  });
