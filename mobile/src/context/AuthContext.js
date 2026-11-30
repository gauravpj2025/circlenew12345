import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import * as SecureStore from "expo-secure-store";
import api, { setAuthToken } from "../services/api";
import { recordDiagnostic } from "../services/diagnostics";

const TOKEN_KEY = "safecircle.jwt";
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState(false);

  const restoreSession = useCallback(async () => {
    recordDiagnostic("info", "Auth", "Restoring saved session");
    try {
      const savedToken = await SecureStore.getItemAsync(TOKEN_KEY);
      if (!savedToken) {
        setAuthToken(null);
        setToken(null);
        setUser(null);
        recordDiagnostic("info", "Auth", "No saved session found");
        return;
      }

      setAuthToken(savedToken);
      const response = await api.get("/auth/me");
      setToken(savedToken);
      setUser(response.data.user);
      recordDiagnostic("success", "Auth", "Saved session restored");
    } catch (error) {
      if (error?.response?.status === 401 || error?.response?.status === 404) {
        await SecureStore.deleteItemAsync(TOKEN_KEY);
        setAuthToken(null);
        setToken(null);
        setUser(null);
        recordDiagnostic("warn", "Auth", "Saved session is no longer valid", { status: error?.response?.status });
      } else {
        setSessionError(true);
        recordDiagnostic("error", "Auth", "Could not restore saved session", {
          code: error?.code || error?.name || "unknown",
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) restoreSession();
    });
    return () => { active = false; };
  }, [restoreSession]);

  const retrySession = useCallback(async () => {
    setLoading(true);
    setSessionError(false);
    await restoreSession();
  }, [restoreSession]);

  const login = useCallback(async (email, password) => {
    recordDiagnostic("info", "Auth", "Sign-in requested");
    try {
      const response = await api.post("/auth/login", { email, password });
      const nextToken = response.data.token;
      await SecureStore.setItemAsync(TOKEN_KEY, nextToken);
      setAuthToken(nextToken);
      setToken(nextToken);
      setUser(response.data.user);
      recordDiagnostic("success", "Auth", "Sign-in succeeded");
    } catch (error) {
      recordDiagnostic("error", "Auth", "Sign-in failed", {
        status: error?.response?.status || "no response",
        code: error?.code || error?.name || "unknown",
      });
      throw error;
    }
  }, []);

  const register = useCallback(
    async (name, email, password) => {
      recordDiagnostic("info", "Auth", "Registration requested");
      try {
        const response = await api.post("/auth/register", { name, email, password });
        recordDiagnostic("success", "Auth", "Registration succeeded");
        return response;
      } catch (error) {
        recordDiagnostic("error", "Auth", "Registration failed", {
          status: error?.response?.status || "no response",
          code: error?.code || error?.name || "unknown",
        });
        throw error;
      }
    },
    [],
  );

  const signOut = useCallback(async () => {
    recordDiagnostic("info", "Auth", "Sign-out requested");
    try {
      await SecureStore.deleteItemAsync(TOKEN_KEY);
      setAuthToken(null);
      setToken(null);
      setUser(null);
      setSessionError(false);
      recordDiagnostic("success", "Auth", "Signed out");
    } catch (error) {
      recordDiagnostic("error", "Auth", "Could not securely sign out", {
        code: error?.code || error?.name || "unknown",
      });
      throw error;
    }
  }, []);

  const value = useMemo(
    () => ({
      user,
      token,
      loading,
      sessionError,
      login,
      register,
      signOut,
      retrySession,
    }),
    [user, token, loading, sessionError, login, register, signOut, retrySession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}
