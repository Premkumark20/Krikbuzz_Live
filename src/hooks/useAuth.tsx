"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { AuthUser } from "@/types/cricket";

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
  setSession: (user: AuthUser, token: string) => void;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const TOKEN_SESSION_KEY = "krikbuzz_session_token";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    try {
      const storedToken =
        typeof window !== "undefined"
          ? window.sessionStorage.getItem(TOKEN_SESSION_KEY)
          : null;

      const res = await fetch("/api/auth/me", {
        headers: storedToken ? { Authorization: `Bearer ${storedToken}` } : undefined,
        credentials: "include",
      });

      if (res.ok) {
        const data = (await res.json()) as { user: AuthUser | null };
        if (data.user) {
          setUser(data.user);
          setToken(storedToken);
        } else {
          if (typeof window !== "undefined") {
            window.sessionStorage.removeItem(TOKEN_SESSION_KEY);
          }
          setUser(null);
          setToken(null);
        }
      } else {
        if (typeof window !== "undefined") {
          window.sessionStorage.removeItem(TOKEN_SESSION_KEY);
        }
        setUser(null);
        setToken(null);
      }
    } catch {
      setUser(null);
      setToken(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const setSession = useCallback((nextUser: AuthUser, nextToken: string) => {
    setUser(nextUser);
    setToken(nextToken);
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(TOKEN_SESSION_KEY, nextToken);
    }
  }, []);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(
      () => undefined
    );
    if (typeof window !== "undefined") {
      window.sessionStorage.removeItem(TOKEN_SESSION_KEY);
    }
    setUser(null);
    setToken(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, token, loading, setSession, logout, refreshSession }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}
