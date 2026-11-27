import clsx from "clsx";
import { Loader2, X } from "lucide-react";
import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";

type BtnVariant = "primary" | "secondary" | "ghost" | "danger" | "gradient" | "white";
export function Button({
  variant = "primary",
  size = "md",
  loading,
  icon,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: "sm" | "md" | "lg"; loading?: boolean; icon?: ReactNode }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={clsx(
        "inline-flex items-center justify-center gap-2 rounded-full font-medium transition focus-visible:outline-none focus-visible:ring-4 disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" && "h-8 px-3.5 text-[13px]",
        size === "md" && "h-10 px-5 text-sm",
        size === "lg" && "h-12 px-7 text-[15px]",
        variant === "primary" && "btn-gloss btn-primary text-white focus-visible:ring-navy-600/25",
        variant === "secondary" && "glass-pill text-navy-900 ring-1 ring-slate-200/80 hover:ring-slate-300 focus-visible:ring-navy-600/15",
        variant === "ghost" && "text-navy-800 hover:bg-navy-900/5",
        variant === "danger" && "btn-gloss bg-gradient-to-br from-rose-500 to-rose-700 text-white shadow-[0_10px_22px_-12px_rgb(190_18_60/0.9)] hover:brightness-110 focus-visible:ring-critical/25",
        variant === "gradient" && "btn-gloss brand-gradient text-white shadow-[0_12px_26px_-12px_rgb(124_58_237/0.85)] hover:brightness-110",
        variant === "white" && "bg-white text-navy-900 shadow-soft hover:shadow-lift",
        className,
      )}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={clsx("card", className)}>
      {children}
    </div>
  );
}

export function CardHeader({ title, subtitle, action, icon }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-3">
      <div className="flex items-start gap-3">
        {icon && <div className="mt-0.5 grid size-9 place-items-center rounded-xl bg-gradient-to-br from-sky-50 to-indigo-100 text-navy-800 shadow-[inset_0_1px_0_#fff] ring-1 ring-indigo-100">{icon}</div>}
        <div>
          <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[13px] text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

const STATUS_STYLES: Record<string, string> = {
  // form workflow
  NOT_STARTED: "bg-slate-100 text-slate-600",
  INCOMPLETE: "bg-amber-50 text-amber-800 ring-amber-200",
  SUBMITTED: "bg-sky-50 text-sky-800 ring-sky-200",
  SDV: "bg-indigo-50 text-indigo-800 ring-indigo-200",
  SIGNED: "bg-violet-50 text-violet-800 ring-violet-200",
  FROZEN: "bg-cyan-50 text-cyan-800 ring-cyan-200",
  LOCKED: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  // subject
  SCREENED: "bg-slate-100 text-slate-700",
  SCREEN_FAILED: "bg-rose-50 text-rose-700 ring-rose-200",
  ENROLLED: "bg-sky-50 text-sky-800 ring-sky-200",
  RANDOMIZED: "bg-indigo-50 text-indigo-800 ring-indigo-200",
  ON_TREATMENT: "bg-orange-50 text-orange-800 ring-orange-200",
  COMPLETED: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  WITHDRAWN: "bg-rose-50 text-rose-700 ring-rose-200",
  // queries / deviations
  OPEN: "bg-amber-50 text-amber-800 ring-amber-200",
  REOPENED: "bg-orange-50 text-orange-800 ring-orange-200",
  RESPONDED: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  CLOSED: "bg-sky-50 text-sky-800 ring-sky-200",
  CANCELLED: "bg-slate-100 text-slate-500",
  // study env
  DESIGN: "bg-violet-50 text-violet-800 ring-violet-200",
  UAT: "bg-amber-50 text-amber-800 ring-amber-200",
  LIVE: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  PENDING: "bg-amber-50 text-amber-800 ring-amber-200",
  APPROVED: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  REJECTED: "bg-rose-50 text-rose-700 ring-rose-200",
  ACTIVE: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  NOT_DONE: "bg-rose-50 text-rose-700 ring-rose-200",
  DRAFT: "bg-slate-100 text-slate-600",
  MINOR: "bg-amber-50 text-amber-800 ring-amber-200",
  MAJOR: "bg-orange-50 text-orange-800 ring-orange-200",
  CRITICAL: "bg-rose-50 text-rose-700 ring-rose-200",
  AVAILABLE: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  ASSIGNED: "bg-indigo-50 text-indigo-800 ring-indigo-200",
};
const STATUS_LABEL: Record<string, string> = { SDV: "SDV done", SIGNED: "PI signed", LIVE: "Production", DESIGN: "Design", UAT: "UAT" };

export function StatusPill({ status, label, dot = true }: { status: string; label?: string; dot?: boolean }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ring-1 ring-transparent ring-inset",
        STATUS_STYLES[status] ?? "bg-slate-100 text-slate-700",
      )}
    >
      {dot && <span className="size-1.5 rounded-full bg-current opacity-70" />}
      {label ?? STATUS_LABEL[status] ?? status.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}
    </span>
  );
}

export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={clsx("inline-flex items-center rounded-md bg-navy-900/5 px-1.5 py-0.5 font-mono text-[11px] text-navy-800", className)}>{children}</span>;
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
      <Loader2 className="size-5 animate-spin text-navy-600" /> {label ?? "Loading…"}
    </div>
  );
}

export function Empty({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      {icon && <div className="mb-4 grid size-14 place-items-center rounded-2xl bg-navy-900/5 text-navy-700">{icon}</div>}
      <p className="font-semibold text-ink">{title}</p>
      {text && <p className="mt-1 max-w-sm text-sm text-slate-500">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  // portal: glass cards use backdrop-filter, which would otherwise trap position:fixed overlays inside them
  return createPortal(
    <div className="fade fixed inset-0 z-50 grid place-items-center bg-navy-950/40 p-4 backdrop-blur-[2px]" onMouseDown={onClose}>
      <div className={clsx("rise w-full overflow-hidden rounded-3xl bg-white shadow-2xl", width)} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <div className="modal-head flex items-start justify-between border-b border-line px-6 py-4">
          <div>
            <h2 className="text-base font-semibold">{title}</h2>
            {subtitle && <p className="mt-0.5 text-[13px] text-slate-500">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="rounded-full p-1.5 text-slate-400 hover:bg-mist hover:text-ink" aria-label="Close">
            <X className="size-4" />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-6 py-5 scroll-thin">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line bg-mist/60 px-6 py-3.5">{footer}</div>}
      </div>
    </div>
,
    document.body,
  );
}

export function Drawer({ open, onClose, title, subtitle, children, width = "max-w-xl" }: { open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; width?: string }) {
  if (!open) return null;
  return createPortal(
    <div className="fade fixed inset-0 z-50 flex justify-end bg-navy-950/30" onMouseDown={onClose}>
      <aside className={clsx("slide-in flex h-full w-full flex-col bg-white shadow-2xl", width)} onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head flex items-start justify-between border-b border-line px-6 py-4">
          <div>
            <h2 className="text-base font-semibold">{title}</h2>
            {subtitle && <p className="mt-0.5 text-[13px] text-slate-500">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="rounded-full p-1.5 text-slate-400 hover:bg-mist" aria-label="Close">
            <X className="size-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto scroll-thin">{children}</div>
      </aside>
    </div>
,
    document.body,
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, className }: { tabs: { id: T; label: ReactNode; count?: number }[]; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={clsx("glass-pill flex gap-1 overflow-x-auto rounded-full p-1 ring-1 ring-white/80 scroll-thin", className)}>
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          className={clsx(
            "flex shrink-0 items-center gap-1.5 rounded-full px-4 py-1.5 text-[13px] font-medium transition",
            value === t.id ? "tab-active" : "text-slate-600 hover:bg-white hover:text-ink",
          )}
        >
          {t.label}
          {t.count !== undefined && (
            <span className={clsx("rounded-full px-1.5 text-[10.5px]", value === t.id ? "bg-white/20" : "bg-slate-100 text-slate-500")}>{t.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, required, error, hint, children, className }: { label: ReactNode; required?: boolean; error?: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={clsx("block", className)}>
      <span className="label">
        {label}
        {required && <span className="ml-0.5 text-critical">*</span>}
      </span>
      {children}
      {error ? <span className="mt-1 block text-xs text-critical">{error}</span> : hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions }: { eyebrow?: ReactNode; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-hero rise relative mb-6 flex flex-wrap items-end justify-between gap-4 overflow-hidden rounded-[28px] px-7 py-6 text-white">
      <svg className="pointer-events-none absolute right-0 bottom-0 h-full w-[55%] opacity-30" viewBox="0 0 600 120" preserveAspectRatio="none" aria-hidden>
        <path className="page-hero-ecg" d="M0 80 H220 L240 80 L255 40 L272 110 L290 60 L302 80 H420 L432 70 L444 80 H600" fill="none" stroke="url(#phg)" strokeWidth="2.5" strokeLinejoin="round" />
        <defs><linearGradient id="phg" x1="0" x2="1"><stop offset="0" stopColor="#7dd3fc" /><stop offset="1" stopColor="#e879f9" /></linearGradient></defs>
      </svg>
      <div className="pointer-events-none absolute -top-16 -right-10 size-56 rounded-full bg-white/10 blur-2xl" />
      <div className="relative">
        {eyebrow && <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-sky-200 ring-1 ring-white/15">{eyebrow}</div>}
        <h1 className="text-[28px] font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 max-w-3xl text-[13.5px] text-white/75">{subtitle}</p>}
      </div>
      {actions && <div className="relative flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={clsx("relative h-5 w-9 rounded-full transition", checked ? "bg-navy-800" : "bg-slate-300")}
      >
        <span className={clsx("absolute top-0.5 size-4 rounded-full bg-white shadow transition", checked ? "left-[18px]" : "left-0.5")} />
      </button>
      {label}
    </label>
  );
}

export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function Progress({ value, className, tone = "navy" }: { value: number; className?: string; tone?: "navy" | "gradient" }) {
  return (
    <div className={clsx("h-1.5 w-full overflow-hidden rounded-full bg-slate-100", className)}>
      <div className={clsx("h-full rounded-full transition-all duration-700", tone === "gradient" ? "brand-gradient" : "bg-navy-700")} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}
