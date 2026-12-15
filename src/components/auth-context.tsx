"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export interface ClientUser {
  id: string;
  username: string;
  email: string | null;
  fullName: string;
  mustResetPassword: boolean;
  roles: string[];
  permissions: string[];
}

interface AuthContextValue {
  user: ClientUser | null;
  loading: boolean;
  refreshUser: () => Promise<ClientUser | null>;
  setAuthenticatedUser: (user: ClientUser | null) => void;
  hasPermission: (code: string) => boolean;
  hasRole: (role: string) => boolean;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  refreshUser: async () => null,
  setAuthenticatedUser: () => {},
  hasPermission: () => false,
  hasRole: () => false,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<ClientUser | null>(null);
  const [loading, setLoading] = useState(true);

  const setAuthenticatedUser = useCallback((nextUser: ClientUser | null) => {
    setUser(nextUser);
    setLoading(false);
  }, []);

  const refreshUser = useCallback(async (): Promise<ClientUser | null> => {
    try {
      const res = await fetch("/api/auth/me", {
        cache: "no-store",
        credentials: "include",
      });
      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
        return data.user as ClientUser;
      } else {
        setUser(null);
        return null;
      }
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const hasPermission = useCallback(
    (code: string) => {
      if (!user) return false;
      if (user.roles.includes("SUPER_ADMIN")) return true;
      return user.permissions.includes(code);
    },
    [user]
  );

  const hasRole = useCallback(
    (role: string) => {
      return Boolean(user?.roles.includes(role));
    },
    [user]
  );

  return (
    <AuthContext.Provider
      value={{ user, loading, refreshUser, setAuthenticatedUser, hasPermission, hasRole }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
