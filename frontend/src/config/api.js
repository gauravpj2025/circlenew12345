
import axios from "axios";

const API = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "https://circlenew12345.onrender.com/api",
  headers: {
    "Content-Type": "application/json"
  }
});

API.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

API.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response) {
      console.error(
        `API request failed with status ${error.response.status}:`,
        error.config?.url,
        error.response.data
      );
    } else if (error.request) {
      console.error("API request received no response:", error.config?.url, error.message);
    } else {
      console.error("API request could not be configured:", error.message);
    }

    return Promise.reject(error);
  }
);

export default API;
