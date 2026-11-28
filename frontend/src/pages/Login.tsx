import clsx from "clsx";
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Info,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useState } from "react";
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

/** Clinical-research photos (Unsplash licence) shown as a slow crossfading slideshow. */
const SLIDES = [
  {
    src: "/images/lab-drug-testing.webp",
    pos: "50% 40%",
    caption: "Investigational product preparation",
  },
  {
    src: "/images/lab-drug-screening.webp",
    pos: "45% 50%",
    caption: "High-throughput drug screening",
  },
  {
    src: "/images/lab-mouse.webp",
    pos: "50% 45%",
    caption: "Pre-clinical in-vivo studies",
  },
  {
    src: "/images/lab-setup.webp",
    pos: "50% 50%",
    caption: "Central laboratory operations",
  },
  {
    src: "/images/lab-microscope.webp",
    pos: "35% 50%",
    caption: "Biomarker and sample analysis",
  },
];

function LabSlideshow() {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setTimeout(
      () => setI((n) => (n + 1) % SLIDES.length),
      6500,
    );
    return () => window.clearTimeout(t);
  }, [i]);
  return (
    <>
      <div className="pointer-events-none absolute inset-0 overflow-hidden [contain:paint]">
        {SLIDES.map((sl, n) => (
          <img
            key={sl.src}
            src={sl.src}
            alt=""
            aria-hidden
            decoding="async"
            {...{ fetchpriority: n === 0 ? "high" : "low" }}
            style={{ objectPosition: sl.pos }}
            className={clsx(
              "pointer-events-none absolute inset-0 size-full object-cover transition-opacity duration-[1600ms] ease-in-out",
              n === i ? "kenburns opacity-100" : "opacity-0",
            )}
          />
        ))}
      </div>
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(9,18,40,0.9)_0%,rgba(9,18,40,0.5)_38%,rgba(9,18,40,0.12)_60%,rgba(9,18,40,0.88)_100%)]" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_100%_0%,rgba(124,58,237,0.28),transparent_60%),radial-gradient(90%_70%_at_0%_100%,rgba(37,99,235,0.28),transparent_60%)] mix-blend-screen" />
      <div className="absolute right-9 bottom-[88px] left-9 z-10 flex items-end justify-between gap-4">
        <span
          key={i}
          className="fade rounded-xl bg-white/12 px-3.5 py-2 text-[13px] font-medium text-white ring-1 ring-white/25 backdrop-blur-md"
        >
          {SLIDES[i].caption}
        </span>
        <div className="flex gap-1.5">
          {SLIDES.map((sl, n) => (
            <button
              key={sl.src}
              type="button"
              aria-label={`Show photo ${n + 1}`}
              onClick={() => setI(n)}
              className={clsx(
                "h-1.5 rounded-full transition-all",
                n === i
                  ? "w-6 bg-white"
                  : "w-1.5 bg-white/45 hover:bg-white/70",
              )}
            />
          ))}
        </div>
      </div>
    </>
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
      remember
        ? localStorage.setItem(REMEMBER_KEY, email)
        : localStorage.removeItem(REMEMBER_KEY);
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
        <Link to="/" aria-label="Clinova home">
          <Logo size="md" />
        </Link>
        <div className="hidden items-center gap-6 text-[13.5px] text-slate-600 sm:flex">
          <span>Need access? Contact your study administrator.</span>
          <a
            href="/api/docs"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-navy-800 hover:underline"
          >
            API documentation
          </a>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-6 py-2">
        <div className="fade grid w-full max-w-[1120px] overflow-hidden rounded-[28px] bg-white shadow-[0_30px_80px_-30px_rgba(15,27,45,0.35)] ring-1 ring-line lg:grid-cols-[1.05fr_1fr]">
          {/* Brand + product panel */}
          <section className="relative isolate hidden flex-col justify-between overflow-hidden bg-navy-900 [clip-path:inset(0)] p-10 text-white lg:flex lg:p-9">
            <LabSlideshow />
            <div className="relative">
              <div className="text-[12px] font-semibold tracking-[0.16em] text-sky-200/80 uppercase">
                Electronic data capture
              </div>
              <h1 className="mt-3 text-[34px] leading-[1.15] font-semibold tracking-tight">
                The EDC built for
                <br />
                regulated clinical trials.
              </h1>
              <ul className="mt-6 space-y-2.5 text-[14.5px] text-slate-100 [text-shadow:0_1px_8px_rgba(0,0,0,0.55)]">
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
            <div className="pointer-events-none relative mt-auto min-h-[380px]" />
            <div className="relative mt-6 flex items-center gap-2 text-[12.5px] text-slate-300">
              <ShieldCheck className="size-4 text-emerald-300" />
              Designed for 21 CFR Part 11 and ICH E6 GCP · audit trail on every
              change
            </div>
          </section>

          {/* Sign-in form */}
          <section className="flex items-center justify-center px-8 py-12 sm:px-14">
            <form onSubmit={submit} className="w-full max-w-[380px]">
              <h2 className="text-[26px] font-semibold tracking-tight text-ink">
                Sign in to Clinova
              </h2>
              <p className="mt-1.5 text-[14px] text-slate-500">
                Enter the credentials issued by your study administrator.
              </p>

              {logoutReason && (
                <div className="mt-6 flex gap-2.5 rounded-xl bg-amber-50 px-4 py-3 text-[13.5px] text-amber-900 ring-1 ring-amber-200">
                  <Info className="mt-0.5 size-4 shrink-0" /> {logoutReason}
                </div>
              )}
              {err && (
                <div
                  className="mt-6 flex gap-2.5 rounded-xl bg-rose-50 px-4 py-3 text-[13.5px] text-rose-800 ring-1 ring-rose-200"
                  role="alert"
                >
                  <AlertCircle className="mt-0.5 size-4 shrink-0" /> {err}
                </div>
              )}

              <label className="mt-6 block">
                <span className="label">Email address</span>
                <input
                  className="input h-11"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoFocus={!remembered}
                />
              </label>
              <label className="mt-4 block">
                <span className="flex items-center justify-between">
                  <span className="label">Password</span>
                  <button
                    type="button"
                    onClick={() => setForgot(!forgot)}
                    className="mb-1.5 text-[13px] font-medium text-navy-700 hover:underline"
                  >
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
                  <button
                    type="button"
                    onClick={() => setShow(!show)}
                    className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-ink"
                    aria-label={show ? "Hide password" : "Show password"}
                  >
                    {show ? (
                      <EyeOff className="size-4" />
                    ) : (
                      <Eye className="size-4" />
                    )}
                  </button>
                </div>
                {caps && (
                  <span className="mt-1.5 block text-[12px] text-amber-700">
                    Caps Lock is on.
                  </span>
                )}
              </label>
              {forgot && (
                <p className="fade mt-3 rounded-xl bg-mist px-4 py-3 text-[13px] text-slate-600">
                  For security, passwords are reset by your study or system
                  administrator. You will receive a temporary password by e-mail
                  and must change it at your next sign-in.
                </p>
              )}

              <label className="mt-4 flex items-center gap-2 text-[13.5px] text-slate-600">
                <input
                  type="checkbox"
                  className="size-4 rounded accent-navy-800"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                />
                Remember my email on this device
              </label>

              <Button
                type="submit"
                size="lg"
                className="mt-6 w-full rounded-xl"
                loading={busy}
                icon={!busy ? <ArrowRight className="size-4" /> : undefined}
              >
                Sign in
              </Button>

              <p className="mt-5 flex gap-2 text-[12px] leading-relaxed text-slate-500">
                <Lock className="mt-0.5 size-3.5 shrink-0" />
                Your email and password are your electronic signature. Accounts
                lock after 5 failed attempts and sessions end after 30 minutes
                of inactivity.
              </p>

              <div className="mt-8 border-t border-line pt-4">
                <button
                  type="button"
                  onClick={() => setDemo(!demo)}
                  className="flex items-center gap-1 text-[12.5px] text-slate-500 hover:text-ink"
                >
                  Demo environment accounts{" "}
                  <ChevronDown
                    className={clsx(
                      "size-3.5 transition",
                      demo && "rotate-180",
                    )}
                  />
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
                        className={clsx(
                          "rounded-lg px-3 py-1.5 text-left text-[12px] ring-1 transition",
                          email === e
                            ? "bg-navy-900 text-white ring-navy-900"
                            : "bg-white text-slate-700 ring-line hover:bg-mist",
                        )}
                      >
                        {r}
                      </button>
                    ))}
                    <p className="col-span-2 mt-1 text-[11.5px] text-slate-400">
                      Password for all demo accounts: Clinova@2026
                    </p>
                  </div>
                )}
              </div>
            </form>
          </section>
        </div>
      </main>

      <footer className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center justify-between gap-3 px-6 py-4 text-[12.5px] text-slate-500">
        <span>
          © {new Date().getFullYear()} Clinova · Clinical trial data management
        </span>
        <span className="flex items-center gap-5">
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-emerald-500" /> All systems
            operational
          </span>
          <span>Version 2.1</span>
        </span>
      </footer>
    </div>
  );
}
