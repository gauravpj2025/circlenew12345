import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import * as SecureStore from "expo-secure-store";
import api, { setAuthToken } from "../services/api";

const TOKEN_KEY = "safecircle.jwt";
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState(false);

  const restoreSession = useCallback(async () => {
    try {
      const savedToken = await SecureStore.getItemAsync(TOKEN_KEY);
      if (!savedToken) {
        setAuthToken(null);
        setToken(null);
        setUser(null);
        return;
      }

      setAuthToken(savedToken);
      const response = await api.get("/auth/me");
      setToken(savedToken);
      setUser(response.data.user);
    } catch (error) {
      if (error?.response?.status === 401 || error?.response?.status === 404) {
        await SecureStore.deleteItemAsync(TOKEN_KEY);
        setAuthToken(null);
        setToken(null);
        setUser(null);
      } else {
        setSessionError(true);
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
    const response = await api.post("/auth/login", { email, password });
    const nextToken = response.data.token;
    await SecureStore.setItemAsync(TOKEN_KEY, nextToken);
    setAuthToken(nextToken);
    setToken(nextToken);
    setUser(response.data.user);
  }, []);

  const register = useCallback(
    async (name, email, password) =>
      api.post("/auth/register", { name, email, password }),
    [],
  );

  const signOut = useCallback(async () => {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    setAuthToken(null);
    setToken(null);
    setUser(null);
    setSessionError(false);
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
