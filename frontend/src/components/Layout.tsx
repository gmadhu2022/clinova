import clsx from "clsx";
import {
  Activity, AlertTriangle, BarChart3, BookOpen, ChevronDown, ChevronRight, ChevronsLeft, ChevronsRight,
  ClipboardList, Code2, FileCheck2, FlaskConical, HelpCircle, History, KeyRound, LayoutDashboard, LogOut,
  MessageCircle, MessageSquareWarning, Rocket, Send, ShieldAlert, ShieldCheck, Sparkles, UserPlus, Users, X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Logo } from "./Logo";
import { useAuth } from "../lib/auth";
import { api, errMsg } from "../lib/api";
import type { Site } from "../lib/types";
import { fmtDateTime, initials } from "../lib/format";

interface NavItem { to: string; label: string; icon: ReactNode; superuser?: boolean; children?: NavItem[] }

// Mirrors the Evalus sidebar (Dashboard · Patient enrollment · eCRF data entry ▸ Manually / AI Based · Reports ▸)
// and adds the study-build modules from the Octalsoft screens.
const NAV: NavItem[] = [
  { to: "/", label: "Dashboard", icon: <LayoutDashboard className="size-[18px]" /> },
  { to: "/subjects", label: "Patient enrollment", icon: <UserPlus className="size-[18px]" /> },
  {
    to: "/ecrf",
    label: "eCRF data entry",
    icon: <ClipboardList className="size-[18px]" />,
    children: [
      { to: "/ecrf", label: "Manually", icon: <ShieldCheck className="size-4" /> },
      { to: "/ecrf/ai", label: "AI Based", icon: <Sparkles className="size-4" /> },
    ],
  },
  { to: "/queries", label: "Query management", icon: <MessageSquareWarning className="size-[18px]" /> },
  { to: "/review", label: "Review & sign-off", icon: <FileCheck2 className="size-[18px]" /> },
  { to: "/deviations", label: "Protocol deviations", icon: <ShieldAlert className="size-[18px]" /> },
  { to: "/setup", label: "Study setup", icon: <FlaskConical className="size-[18px]" /> },
  { to: "/release", label: "Release management", icon: <Rocket className="size-[18px]" /> },
  {
    to: "/reports",
    label: "Reports",
    icon: <BarChart3 className="size-[18px]" />,
    children: [
      { to: "/reports", label: "Reports & exports", icon: <BarChart3 className="size-4" /> },
      { to: "/audit", label: "Audit trail", icon: <History className="size-4" /> },
    ],
  },
  { to: "/admin", label: "Administration", icon: <Users className="size-[18px]" />, superuser: true },
  { to: "/developers", label: "API", icon: <Code2 className="size-[18px]" /> },
];

const ENV: Record<string, { label: string; cls: string }> = {
  DESIGN: { label: "Database builder", cls: "bg-violet-500/10 text-violet-700 ring-violet-500/20" },
  UAT: { label: "UAT", cls: "bg-amber-500/10 text-amber-800 ring-amber-500/25" },
  LIVE: { label: "Production", cls: "bg-emerald-500/10 text-emerald-700 ring-emerald-500/20" },
  LOCKED: { label: "Database locked", cls: "bg-slate-500/10 text-slate-700 ring-slate-500/20" },
};

function Sidebar({ collapsed, setCollapsed }: { collapsed: boolean; setCollapsed: (v: boolean) => void }) {
  const { me, study } = useAuth();
  const loc = useLocation();
  const [open, setOpen] = useState<string | null>(loc.pathname.startsWith("/ecrf") ? "/ecrf" : loc.pathname.startsWith("/reports") || loc.pathname.startsWith("/audit") ? "/reports" : null);
  const roles = study?.my_roles?.length ? study.my_roles : me?.is_superuser ? ["STUDY_ADMIN"] : [];
  const roleName = (r: string) => me?.role_names[r]?.replace(/\s*\(.*\)/, "") ?? r;
  const groupActive = (i: NavItem) => i.children?.some((c) => (c.to === "/" ? loc.pathname === "/" : loc.pathname.startsWith(c.to)));
  return (
    <aside className={clsx("sidebar-glass no-print sticky top-0 z-30 flex h-screen shrink-0 flex-col text-white transition-[width] duration-300", collapsed ? "w-[76px]" : "w-[272px]")}>
      <div className={clsx("flex h-[72px] items-center border-b border-white/10", collapsed ? "justify-center" : "justify-between px-5")}>
        {collapsed ? <Logo size="sm" tone="light" tagline={false} /> : <Logo size="sm" tone="light" />}
        {!collapsed && (
          <button onClick={() => setCollapsed(true)} className="rounded-lg p-1.5 text-white/50 hover:bg-white/10 hover:text-white" aria-label="Collapse sidebar">
            <ChevronsLeft className="size-4" />
          </button>
        )}
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-5 scroll-thin">
        {NAV.filter((i) => !i.superuser || me?.is_superuser).map((item) =>
          item.children ? (
            <div key={item.to}>
              <button
                onClick={() => (collapsed ? setCollapsed(false) : setOpen(open === item.to ? null : item.to))}
                className={clsx(
                  "flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-[14.5px] font-medium transition",
                  groupActive(item) ? "nav-active" : "text-white/75 hover:bg-white/10 hover:text-white",
                  collapsed && "justify-center",
                )}
                title={item.label}
              >
                {item.icon}
                {!collapsed && (
                  <>
                    <span className="flex-1 text-left">{item.label}</span>
                    {open === item.to ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                  </>
                )}
              </button>
              {!collapsed && open === item.to && (
                <div className="fade mt-1 ml-4 space-y-1 border-l border-white/15 pl-3">
                  {item.children.map((c) => (
                    <NavLink
                      key={c.to}
                      to={c.to}
                      end
                      className={({ isActive }) =>
                        clsx("flex items-center gap-2.5 rounded-xl px-3 py-2 text-[14px] transition", isActive ? "bg-white/15 font-semibold text-white ring-1 ring-white/20" : "text-white/65 hover:bg-white/10 hover:text-white")
                      }
                    >
                      {c.icon}
                      {c.label}
                    </NavLink>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              title={item.label}
              className={({ isActive }) =>
                clsx(
                  "flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-[14.5px] font-medium transition",
                  isActive ? "nav-active" : "text-white/75 hover:bg-white/10 hover:text-white",
                  collapsed && "justify-center",
                )
              }
            >
              {item.icon}
              {!collapsed && item.label}
            </NavLink>
          ),
        )}
      </nav>
      <div className="border-t border-white/10 p-3">
        {collapsed ? (
          <button onClick={() => setCollapsed(false)} className="mx-auto flex rounded-lg p-2 text-white/50 hover:bg-white/10" aria-label="Expand sidebar">
            <ChevronsRight className="size-4" />
          </button>
        ) : (
          <>
            <NavLink to="/developers" className="mb-2 flex items-center gap-3 rounded-2xl px-3 py-2 text-[14px] text-white/75 hover:bg-white/10 hover:text-white">
              <span className="grid size-8 place-items-center rounded-full bg-white/10 ring-1 ring-white/15"><HelpCircle className="size-4" /></span> Help & developer guide
            </NavLink>
            <div className="flex items-center gap-3 rounded-2xl bg-white/[0.06] px-3 py-2.5 ring-1 ring-white/10">
              <div className="grid size-9 place-items-center rounded-full brand-gradient text-[12px] font-semibold text-white shadow-lift">{initials(me?.full_name ?? "?")}</div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14px] font-semibold">{me?.full_name}</div>
                <div className="truncate text-[11.5px] text-white/55">{roles.map(roleName).join(", ") || "—"}</div>
              </div>
            </div>
            <div className="mt-2 flex items-center justify-center gap-1.5 text-[11px] text-white/40"><ShieldCheck className="size-3" /> v2.2 · 21 CFR Part 11</div>
          </>
        )}
      </div>
    </aside>
  );
}

function Picker<T extends { id: number }>({ label, value, items, render, onPick, allLabel }: { label: string; value: T | undefined; items: T[]; render: (t: T) => ReactNode; onPick: (t: T | null) => void; allLabel?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} className="flex min-w-[190px] items-center gap-4 rounded-2xl px-4 py-1.5 text-left transition hover:bg-mist">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">{label}</div>
          <div className="max-w-[260px] truncate text-[14px] font-semibold text-navy-900">{value ? render(value) : allLabel ?? "Select"}</div>
        </div>
        <ChevronRight className={clsx("size-4 text-slate-400 transition", open && "rotate-90")} />
      </button>
      {open && (
        <div className="rise absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-2xl bg-white p-1.5 shadow-2xl ring-1 ring-line">
          {allLabel && (
            <button onClick={() => (onPick(null), setOpen(false))} className={clsx("w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-mist", !value && "bg-mist font-semibold")}>
              {allLabel}
            </button>
          )}
          {items.map((i) => (
            <button key={i.id} onClick={() => (onPick(i), setOpen(false))} className={clsx("w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-mist", value?.id === i.id && "bg-mist font-semibold")}>
              {render(i)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Topbar() {
  const { me, study, studyId, setStudyId, siteId, setSiteId, logout } = useAuth();
  const nav = useNavigate();
  const [menu, setMenu] = useState(false);
  const { data: sites = [] } = useQuery({ queryKey: ["sites", studyId], queryFn: () => api.get<Site[]>(`/studies/${studyId}/sites`), enabled: !!studyId });
  const env = study ? ENV[study.status] : undefined;
  return (
    <header className="topbar-glass no-print sticky top-0 z-30 flex h-[72px] items-center justify-between gap-4 px-6">
      <div className="flex items-center gap-3">
        {env && (
          <span className={clsx("inline-flex items-center gap-2 rounded-full px-3 py-1 text-[12px] font-semibold ring-1", env.cls)}>
            <Activity className="size-3.5" /> {env.label}
            {study && <span className="font-normal opacity-70">· v{study.version}</span>}
          </span>
        )}
        {study && <span className="hidden text-[12px] text-slate-500 xl:inline">{study.blinding === "DOUBLE" ? "Double-blind" : study.blinding === "SINGLE" ? "Single-blind" : "Open label"}</span>}
      </div>
      <div className="glass-pill flex items-center gap-1 rounded-[22px] p-1 ring-1 ring-white/80">
        <Picker label="Study" value={me?.studies.find((s) => s.id === studyId)} items={me?.studies ?? []} render={(s) => s.code} onPick={(s) => s && setStudyId(s.id)} />
        <div className="h-8 w-px bg-line" />
        <Picker label="Site" value={sites.find((s) => s.id === siteId)} items={sites} render={(s) => `${s.site_number} · ${s.name}`} onPick={(s) => setSiteId(s?.id ?? null)} allLabel="All sites" />
        <div className="h-8 w-px bg-line" />
        <button onClick={() => window.open("/print/acrf", "_blank")} className="grid size-10 place-items-center rounded-xl text-navy-800 hover:bg-mist" title="Annotated CRF (aCRF)">
          <BookOpen className="size-5" />
        </button>
        <div className="relative">
          <button onClick={() => setMenu(!menu)} className="flex items-center gap-2 rounded-2xl py-1.5 pr-3 pl-1.5 hover:bg-mist">
            <span className="grid size-9 place-items-center rounded-full brand-gradient text-[12px] font-semibold text-white">{initials(me?.full_name ?? "?")}</span>
            <ChevronDown className="size-4 text-slate-400" />
          </button>
          {menu && (
            <div className="rise absolute right-0 z-40 mt-2 w-64 rounded-2xl bg-white p-1.5 shadow-2xl ring-1 ring-line" onMouseLeave={() => setMenu(false)}>
              <div className="px-3 py-2">
                <div className="text-sm font-semibold">{me?.full_name}</div>
                <div className="text-xs text-slate-500">{me?.email}</div>
              </div>
              <button onClick={() => (setMenu(false), nav("/change-password"))} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-mist">
                <KeyRound className="size-4" /> Change password
              </button>
              <button onClick={() => logout()} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-critical hover:bg-rose-50">
                <LogOut className="size-4" /> Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

interface Msg { id: number; text: string; sender: string; to: string; created_at: string; mine: boolean }

/** Floating chat button (bottom-right, as in the Evalus screens): the study communication centre. */
function ChatDock() {
  const { studyId, me } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [toRole, setToRole] = useState("");
  const { data = [] } = useQuery({ queryKey: ["messages", studyId], queryFn: () => api.get<Msg[]>(`/studies/${studyId}/messages`), enabled: !!studyId && open, refetchInterval: open ? 20_000 : false });
  const send = useMutation({
    mutationFn: () => api.post<{ emailed: number }>(`/studies/${studyId}/messages`, { text, to_role: toRole || null, email: true }),
    onSuccess: (r) => {
      setText("");
      qc.invalidateQueries({ queryKey: ["messages"] });
      toast.success(`Message posted${r.emailed ? ` · e-mailed to ${r.emailed}` : ""}`);
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  if (!studyId) return null;
  return (
    <div className="no-print fixed right-6 bottom-6 z-40">
      {open && (
        <div className="rise mb-3 flex h-[460px] w-[360px] flex-col overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-line">
          <div className="page-hero flex items-center justify-between px-4 py-3 text-white">
            <div>
              <div className="text-sm font-semibold">Communication centre</div>
              <div className="text-[11px] opacity-70">Messages to the study team · also sent by e-mail</div>
            </div>
            <button onClick={() => setOpen(false)} className="rounded-full p-1 hover:bg-white/10" aria-label="Close"><X className="size-4" /></button>
          </div>
          <div className="flex flex-1 flex-col-reverse gap-2 overflow-y-auto p-3 scroll-thin">
            {data.map((m) => (
              <div key={m.id} className={clsx("max-w-[85%] rounded-2xl px-3 py-2 text-[13px]", m.mine ? "self-end bg-navy-800 text-white" : "self-start bg-mist")}>
                <div className={clsx("mb-0.5 text-[10.5px]", m.mine ? "text-white/70" : "text-slate-500")}>{m.sender} → {m.to} · {fmtDateTime(m.created_at)}</div>
                {m.text}
              </div>
            ))}
            {!data.length && <div className="m-auto text-center text-sm text-slate-400">No messages yet</div>}
          </div>
          <div className="border-t border-line p-3">
            <select className="input mb-2 h-9 py-1 text-[12.5px]" value={toRole} onChange={(e) => setToRole(e.target.value)}>
              <option value="">Whole study team</option>
              {Object.entries(me?.role_names ?? {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <div className="flex gap-2">
              <input className="input h-10" placeholder="Write a message…" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && text.trim().length > 1 && send.mutate()} />
              <button disabled={text.trim().length < 2 || send.isPending} onClick={() => send.mutate()} className="grid size-10 shrink-0 place-items-center rounded-xl bg-navy-800 text-white disabled:opacity-40" aria-label="Send">
                <Send className="size-4" />
              </button>
            </div>
          </div>
        </div>
      )}
      <button onClick={() => setOpen(!open)} className="btn-gloss brand-gradient ml-auto grid size-14 place-items-center rounded-full text-white shadow-[0_14px_30px_-10px_rgb(124_58_237/0.8)] transition hover:scale-105" aria-label="Communication centre">
        <MessageCircle className="size-6" />
      </button>
    </div>
  );
}

/** Detects when /api is answered by something other than Clinova (e.g. another app on the same port). */
function ApiBanner() {
  const { data, isError } = useQuery({
    queryKey: ["health"],
    queryFn: async () => {
      const r = await fetch("/api/health");
      if (!r.ok) throw new Error(String(r.status));
      return (await r.json()) as { app?: string };
    },
    refetchInterval: 30_000,
    retry: false,
  });
  if (!isError && (!data || data.app === "Clinova EDC")) return null;
  return (
    <div className="no-print flex items-center gap-3 bg-rose-600 px-6 py-2.5 text-[13px] text-white">
      <AlertTriangle className="size-4 shrink-0" />
      <span>
        {isError ? "The Clinova API is not reachable." : `Another service (${data?.app ?? "unknown"}) is answering on the API port.`} Start the backend with{" "}
        <code className="rounded bg-white/20 px-1.5">start-backend.cmd</code> — it listens on port 8100.
      </span>
    </div>
  );
}

export function Layout() {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("clinova.nav") === "1");
  useEffect(() => {
    localStorage.setItem("clinova.nav", collapsed ? "1" : "0");
    document.documentElement.style.setProperty("--sidebar", collapsed ? "76px" : "272px");
  }, [collapsed]);
  return (
    <div className="flex min-h-screen">
      <Sidebar collapsed={collapsed} setCollapsed={setCollapsed} />
      <div className="flex min-w-0 flex-1 flex-col">
        <ApiBanner />
        <Topbar />
        <main className="mx-auto w-full max-w-[1500px] flex-1 px-6 py-7 lg:px-8">
          <Outlet />
        </main>
      </div>
      <ChatDock />
    </div>
  );
}
