import clsx from "clsx";
import { AlertCircle, ArrowRight, Check, ChevronDown, Eye, EyeOff, Info, Lock, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Logo } from "../components/Logo";
import { Button } from "../components/ui";
import { useAuth } from "../lib/auth";

const REMEMBER_KEY = "clinova.remember";

const DEMO = [
  ["admin@clinova.com", "System admin"],
  ["dm@clinova.com", "Data manager"],
  ["crc@clinova.com", "CRC · site 01"],
  ["pi@clinova.com", "Investigator"],
  ["cra@clinova.com", "Monitor (CRA)"],
  ["pharmacist@clinova.com", "Unblinded pharmacist"],
];

/** Static, illustrative preview of the study dashboard shown beside the sign-in form. */
function ProductPreview() {
  const stages = [
    { label: "Submitted", value: 38, color: "#2a78d6" },
    { label: "SDV", value: 24, color: "#1baf7a" },
    { label: "PI signed", value: 16, color: "#6250d6" },
    { label: "Locked", value: 22, color: "#0b2545" },
  ];
  const rows = [
    ["230401S014", "Visit 3 · Day 7", "SDV pending", "bg-amber-50 text-amber-800"],
    ["230401S009", "End of study", "Locked", "bg-emerald-50 text-emerald-800"],
  ];
  return (
    <div className="rise rounded-2xl bg-white p-5 text-ink shadow-[0_24px_60px_-20px_rgba(0,0,0,0.45)]" style={{ animationDelay: "120ms" }}>
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.12em] text-slate-400 uppercase">Study overview</div>
          <div className="mt-0.5 text-[13.5px] font-semibold">POLPARAPI-03 · Phase III</div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
          <span className="size-1.5 rounded-full bg-emerald-500" /> Production
        </span>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2.5">
        {[
          ["Enrolled", "48", "/ 60"],
          ["Open queries", "12", "≤14 days"],
          ["Forms locked", "86%", "of submitted"],
        ].map(([l, v, s]) => (
          <div key={l} className="rounded-xl bg-mist px-3 py-2.5">
            <div className="text-[11px] text-slate-500">{l}</div>
            <div className="text-lg leading-tight font-semibold">
              {v} <span className="text-[11px] font-normal text-slate-400">{s}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4">
        <div className="mb-1.5 text-[11px] font-medium text-slate-500">CRF review status</div>
        <div className="flex h-2.5 gap-[2px] overflow-hidden rounded-full">
          {stages.map((s) => (
            <div key={s.label} style={{ width: `${s.value}%`, background: s.color }} />
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {stages.map((s) => (
            <span key={s.label} className="flex items-center gap-1.5 text-[11px] text-slate-600">
              <span className="size-2 rounded-sm" style={{ background: s.color }} />
              {s.label} {s.value}%
            </span>
          ))}
        </div>
      </div>
      <div className="mt-4 divide-y divide-line rounded-xl ring-1 ring-line">
        {rows.map(([id, visit, st, cls]) => (
          <div key={id} className="flex items-center justify-between px-3 py-2">
            <div>
              <div className="font-mono text-[12px] font-semibold">{id}</div>
              <div className="text-[11px] text-slate-500">{visit}</div>
            </div>
            <span className={clsx("rounded-full px-2 py-0.5 text-[10.5px] font-medium", cls)}>{st}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Login() {
  const { login, logoutReason } = useAuth();
  const remembered = localStorage.getItem(REMEMBER_KEY) ?? "";
  const [email, setEmail] = useState(remembered);
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(!!remembered);
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [forgot, setForgot] = useState(false);
  const [demo, setDemo] = useState(false);

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setErr("");
    try {
      remember ? localStorage.setItem(REMEMBER_KEY, email) : localStorage.removeItem(REMEMBER_KEY);
      await login(email, password);
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#f4f6fa]">
      <header className="mx-auto flex w-full max-w-[1200px] items-center justify-between px-6 py-4">
        <Link to="/" aria-label="Clinova home"><Logo size="md" /></Link>
        <div className="hidden items-center gap-6 text-[13.5px] text-slate-600 sm:flex">
          <span>Need access? Contact your study administrator.</span>
          <a href="/api/docs" target="_blank" rel="noreferrer" className="font-medium text-navy-800 hover:underline">
            API documentation
          </a>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-6 py-2">
        <div className="fade grid w-full max-w-[1120px] overflow-hidden rounded-[28px] bg-white shadow-[0_30px_80px_-30px_rgba(15,27,45,0.35)] ring-1 ring-line lg:grid-cols-[1.05fr_1fr]">
          {/* Brand + product panel */}
          <section className="relative hidden flex-col justify-between overflow-hidden bg-navy-900 p-10 text-white lg:flex lg:p-9">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_100%_0%,rgba(124,58,237,0.35),transparent_60%),radial-gradient(90%_70%_at_0%_100%,rgba(37,99,235,0.35),transparent_60%)]" />
            <div className="relative">
              <div className="text-[12px] font-semibold tracking-[0.16em] text-sky-200/80 uppercase">Electronic data capture</div>
              <h1 className="mt-3 text-[34px] leading-[1.15] font-semibold tracking-tight">
                The EDC built for
                <br />
                regulated clinical trials.
              </h1>
              <ul className="mt-6 space-y-2.5 text-[14.5px] text-slate-200">
                {[
                  "eCRF data entry, queries and source data verification",
                  "IWRS randomization and kit management with blinding",
                  "Investigator e-signatures and database lock",
                ].map((t) => (
                  <li key={t} className="flex items-start gap-2.5">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-white/10 ring-1 ring-white/20">
                      <Check className="size-3" />
                    </span>
                    {t}
                  </li>
                ))}
              </ul>
            </div>
            <div className="relative mt-7">
              <ProductPreview />
            </div>
            <div className="relative mt-6 flex items-center gap-2 text-[12.5px] text-slate-300">
              <ShieldCheck className="size-4 text-emerald-300" />
              Designed for 21 CFR Part 11 and ICH E6 GCP · audit trail on every change
            </div>
          </section>

          {/* Sign-in form */}
          <section className="flex items-center justify-center px-8 py-12 sm:px-14">
            <form onSubmit={submit} className="w-full max-w-[380px]">
              <h2 className="text-[26px] font-semibold tracking-tight text-ink">Sign in to Clinova</h2>
              <p className="mt-1.5 text-[14px] text-slate-500">Enter the credentials issued by your study administrator.</p>

              {logoutReason && (
                <div className="mt-6 flex gap-2.5 rounded-xl bg-amber-50 px-4 py-3 text-[13.5px] text-amber-900 ring-1 ring-amber-200">
                  <Info className="mt-0.5 size-4 shrink-0" /> {logoutReason}
                </div>
              )}
              {err && (
                <div className="mt-6 flex gap-2.5 rounded-xl bg-rose-50 px-4 py-3 text-[13.5px] text-rose-800 ring-1 ring-rose-200" role="alert">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" /> {err}
                </div>
              )}

              <label className="mt-6 block">
                <span className="label">Email address</span>
                <input className="input h-11" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus={!remembered} />
              </label>
              <label className="mt-4 block">
                <span className="flex items-center justify-between">
                  <span className="label">Password</span>
                  <button type="button" onClick={() => setForgot(!forgot)} className="mb-1.5 text-[13px] font-medium text-navy-700 hover:underline">
                    Forgot password?
                  </button>
                </span>
                <div className="relative">
                  <input
                    className="input h-11 pr-11"
                    type={show ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyUp={(e) => setCaps(e.getModifierState("CapsLock"))}
                    required
                    autoFocus={!!remembered}
                  />
                  <button type="button" onClick={() => setShow(!show)} className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-ink" aria-label={show ? "Hide password" : "Show password"}>
                    {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                {caps && <span className="mt-1.5 block text-[12px] text-amber-700">Caps Lock is on.</span>}
              </label>
              {forgot && (
                <p className="fade mt-3 rounded-xl bg-mist px-4 py-3 text-[13px] text-slate-600">
                  For security, passwords are reset by your study or system administrator. You will receive a temporary password by e-mail and must change it at your next sign-in.
                </p>
              )}

              <label className="mt-4 flex items-center gap-2 text-[13.5px] text-slate-600">
                <input type="checkbox" className="size-4 rounded accent-navy-800" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                Remember my email on this device
              </label>

              <Button type="submit" size="lg" className="mt-6 w-full rounded-xl" loading={busy} icon={!busy ? <ArrowRight className="size-4" /> : undefined}>
                Sign in
              </Button>

              <p className="mt-5 flex gap-2 text-[12px] leading-relaxed text-slate-500">
                <Lock className="mt-0.5 size-3.5 shrink-0" />
                Your email and password are your electronic signature. Accounts lock after 5 failed attempts and sessions end after 30 minutes of inactivity.
              </p>

              <div className="mt-8 border-t border-line pt-4">
                <button type="button" onClick={() => setDemo(!demo)} className="flex items-center gap-1 text-[12.5px] text-slate-500 hover:text-ink">
                  Demo environment accounts <ChevronDown className={clsx("size-3.5 transition", demo && "rotate-180")} />
                </button>
                {demo && (
                  <div className="fade mt-3 grid grid-cols-2 gap-1.5">
                    {DEMO.map(([e, r]) => (
                      <button
                        type="button"
                        key={e}
                        onClick={() => {
                          setEmail(e);
                          setPassword("Clinova@2026");
                        }}
                        className={clsx("rounded-lg px-3 py-1.5 text-left text-[12px] ring-1 transition", email === e ? "bg-navy-900 text-white ring-navy-900" : "bg-white text-slate-700 ring-line hover:bg-mist")}
                      >
                        {r}
                      </button>
                    ))}
                    <p className="col-span-2 mt-1 text-[11.5px] text-slate-400">Password for all demo accounts: Clinova@2026</p>
                  </div>
                )}
              </div>
            </form>
          </section>
        </div>
      </main>

      <footer className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center justify-between gap-3 px-6 py-4 text-[12.5px] text-slate-500">
        <span>© {new Date().getFullYear()} Clinova · Clinical trial data management</span>
        <span className="flex items-center gap-5">
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-emerald-500" /> All systems operational
          </span>
          <span>Version 2.1</span>
        </span>
      </footer>
    </div>
  );
}
