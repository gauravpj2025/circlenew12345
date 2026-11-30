import { create } from "axios";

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
  if (authToken) {
    config.headers.Authorization = `Bearer ${authToken}`;
  } else {
    delete config.headers.Authorization;
  }
  return config;
});

export const getErrorMessage = (error, fallback = "Something went wrong.") => {
  if (error?.response?.data?.message) return error.response.data.message;
  if (error?.code === "ECONNABORTED") return "The server took too long to respond.";
  if (error?.request) return "Can’t reach the server. Check your connection and API address.";
  return error?.message || fallback;
};

export default api;
