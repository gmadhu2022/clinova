import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, setUnauthorizedHandler, tokenStore } from "./api";
import type { Me, Study } from "./types";

interface AuthState {
  me: Me | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<Me>;
  logout: (reason?: string) => void;
  refreshMe: () => Promise<void>;
  studyId: number | null;
  setStudyId: (id: number | null) => void;
  siteId: number | null;
  setSiteId: (id: number | null) => void;
  study: Study | undefined;
  can: (perm: string) => boolean;
  logoutReason: string | null;
}

const Ctx = createContext<AuthState | null>(null);
const IDLE_WARN_MS = 60_000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(!!tokenStore.get());
  const [logoutReason, setLogoutReason] = useState<string | null>(null);
  const [studyId, setStudyIdState] = useState<number | null>(() => Number(localStorage.getItem("clinova.study")) || null);
  const [siteId, setSiteIdState] = useState<number | null>(() => Number(localStorage.getItem("clinova.site")) || null);

  const setStudyId = (id: number | null) => {
    setStudyIdState(id);
    setSiteIdState(null);
    localStorage.removeItem("clinova.site");
    id ? localStorage.setItem("clinova.study", String(id)) : localStorage.removeItem("clinova.study");
  };
  const setSiteId = (id: number | null) => {
    setSiteIdState(id);
    id ? localStorage.setItem("clinova.site", String(id)) : localStorage.removeItem("clinova.site");
  };

  const logout = useCallback(
    (reason?: string) => {
      const had = !!tokenStore.get();
      if (had) api.post("/auth/logout").catch(() => {});
      tokenStore.clear();
      setMe(null);
      qc.clear();
      setLogoutReason(reason ?? null);
    },
    [qc],
  );

  useEffect(() => setUnauthorizedHandler(() => logout("Your session has expired. Please sign in again.")), [logout]);

  const refreshMe = useCallback(async () => {
    const m = await api.get<Me>("/auth/me");
    setMe(m);
  }, []);

  useEffect(() => {
    if (!tokenStore.get()) return;
    refreshMe().catch(() => tokenStore.clear()).finally(() => setLoading(false));
  }, [refreshMe]);

  // choose a default study once memberships are known
  useEffect(() => {
    if (!me) return;
    if (!studyId || !me.studies.some((s) => s.id === studyId)) setStudyId(me.studies[0]?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  const login = async (email: string, password: string) => {
    const r = await api.post<{ access_token: string; user: Me }>("/auth/login", { email, password });
    tokenStore.set(r.access_token);
    setLogoutReason(null);
    setMe(r.user);
    return r.user;
  };

  // 21 CFR 11.300: automatic sign-out after a period of inactivity, with sliding token refresh
  const lastActivity = useRef(Date.now());
  const lastRefresh = useRef(Date.now());
  useEffect(() => {
    if (!me) return;
    const mark = () => (lastActivity.current = Date.now());
    const events = ["mousedown", "keydown", "scroll", "touchstart"];
    events.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    const limit = me.session_minutes * 60_000;
    const t = window.setInterval(async () => {
      const idle = Date.now() - lastActivity.current;
      if (idle > limit) {
        logout(`You were signed out after ${me.session_minutes} minutes of inactivity.`);
      } else if (idle < IDLE_WARN_MS && Date.now() - lastRefresh.current > limit / 3) {
        lastRefresh.current = Date.now();
        try {
          const r = await api.post<{ access_token: string }>("/auth/refresh");
          tokenStore.set(r.access_token);
        } catch {
          /* handled by 401 handler */
        }
      }
    }, 15_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, mark));
      window.clearInterval(t);
    };
  }, [me, logout]);

  // never use a study remembered from another user's session until it is confirmed to be one of mine
  const validStudyId = me && studyId && (me.is_superuser || me.studies.some((s) => s.id === studyId)) ? studyId : null;
  const { data: study } = useQuery({
    queryKey: ["study", validStudyId],
    queryFn: () => api.get<Study>(`/studies/${validStudyId}`),
    enabled: !!validStudyId,
  });

  const can = useCallback((perm: string) => !!me?.is_superuser || !!study?.permissions?.includes(perm), [me, study]);

  const value = useMemo(
    () => ({ me, loading, login, logout, refreshMe, studyId: validStudyId, setStudyId, siteId, setSiteId, study, can, logoutReason }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [me, loading, validStudyId, siteId, study, can, logoutReason, logout, refreshMe],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside provider");
  return v;
}
