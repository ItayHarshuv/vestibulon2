import { App as CapacitorApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { apiFetch } from "~/lib/api";
import { usePatientAppUsage } from "./usePatientAppUsage";
import {
  authSessionResponseSchema,
  type AuthUser,
  getZodErrorMessage,
} from "~/lib/validation";

type AuthContextValue = {
  user: AuthUser | null;
  isLoading: boolean;
  isReconnecting: boolean;
  refreshSession: () => Promise<AuthUser | null>;
  setUserPoints: (points: number) => void;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);
const sessionCheckIntervalMs = 60_000;
const sessionCheckTimeoutMs = 8_000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const sessionRequest = useRef<Promise<AuthUser | null> | null>(null);
  const signingOut = useRef(false);
  const flushAppUsage = usePatientAppUsage(
    user?.role === "patient" ? user.id : undefined,
  );

  const checkSession = useCallback((updateProfile: boolean) => {
    if (signingOut.current) return Promise.resolve(null);
    if (sessionRequest.current) return sessionRequest.current;

    const request = (async () => {
      const controller = new AbortController();
      const timeout = window.setTimeout(
        () => controller.abort(),
        sessionCheckTimeoutMs,
      );
      try {
        const response = await apiFetch("/api/auth/session", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Failed to fetch session");

        const result = authSessionResponseSchema.safeParse(
          await response.json(),
        );
        if (!result.success) {
          throw new Error(
            getZodErrorMessage(result.error, "Invalid session response"),
          );
        }

        const sessionUser = result.data.user;
        setUser((currentUser) =>
          !updateProfile &&
          currentUser?.id === sessionUser?.id &&
          currentUser?.role === sessionUser?.role
            ? currentUser
            : sessionUser,
        );
        setIsReconnecting(false);
        setIsLoading(false);
        return sessionUser;
      } finally {
        window.clearTimeout(timeout);
        sessionRequest.current = null;
      }
    })();
    sessionRequest.current = request;
    return request;
  }, []);

  async function refreshSession() {
    // A check already in flight may have started before sign-in or a profile update.
    await sessionRequest.current?.catch(() => undefined);
    return checkSession(true);
  }

  async function signOut() {
    signingOut.current = true;
    try {
      flushAppUsage.current?.();
      await sessionRequest.current?.catch(() => undefined);
      const response = await apiFetch("/api/auth/sign-out", { method: "POST" });
      if (!response.ok) throw new Error("Failed to sign out");
      setUser(null);
    } finally {
      signingOut.current = false;
    }
  }

  function setUserPoints(points: number) {
    setUser((currentUser) =>
      currentUser
        ? {
            ...currentUser,
            points,
          }
        : currentUser,
    );
  }

  const shouldCheckSession = isLoading || user !== null;

  useEffect(() => {
    if (!shouldCheckSession) return;

    let disposed = false;
    let checking = false;
    let timer: number;
    let retryDelayMs = 2_000;

    async function check() {
      if (disposed || checking) return;
      window.clearTimeout(timer);
      if (signingOut.current) {
        timer = window.setTimeout(onResume, retryDelayMs);
        return;
      }
      checking = true;
      let delay = sessionCheckIntervalMs;
      try {
        await checkSession(false);
        retryDelayMs = 2_000;
      } catch {
        if (!disposed) setIsReconnecting(true);
        delay = retryDelayMs;
        retryDelayMs = Math.min(retryDelayMs * 2, 15_000);
      } finally {
        checking = false;
        if (!disposed) timer = window.setTimeout(onResume, delay);
      }
    }

    const onResume = () => void check();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") onResume();
    };

    window.addEventListener("focus", onResume);
    window.addEventListener("online", onResume);
    window.addEventListener("pageshow", onResume);
    document.addEventListener("visibilitychange", onVisibilityChange);
    const nativeListener = Capacitor.isNativePlatform()
      ? CapacitorApp.addListener("appStateChange", ({ isActive }) => {
          if (isActive) onResume();
        }).catch(() => undefined)
      : undefined;
    onResume();

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      window.removeEventListener("focus", onResume);
      window.removeEventListener("online", onResume);
      window.removeEventListener("pageshow", onResume);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      void nativeListener
        ?.then((listener) => listener?.remove())
        .catch(() => undefined);
    };
  }, [checkSession, shouldCheckSession]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isReconnecting,
        refreshSession,
        setUserPoints,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }

  return context;
}
