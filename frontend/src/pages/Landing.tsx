import clsx from "clsx";
import {
  Accessibility, ArrowRight, BadgeCheck, ChevronRight, ClipboardList, Dices, FileSignature, FlaskConical, Lock,
  MessageCircle, MessageSquareWarning, Rocket, ShieldCheck, Sparkles, UserPlus, X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Logo } from "../components/Logo";

const NAV = [
  ["Platform", "#platform"],
  ["Workflow", "#workflow"],
  ["Compliance", "#compliance"],
  ["Developers", "#developers"],
];

/* ------------------------------------------------------------------ hero art */
function HeroArt() {
  const chips = [
    { icon: <UserPlus className="size-4" />, t: "Subject 230401S007 screened", s: "Site 01 · consent captured", pos: "top-[18%] left-[6%]", d: "0s" },
    { icon: <Dices className="size-4" />, t: "Randomized · R23040008", s: "Kit 2304-00041 · arm blinded", pos: "top-[46%] -left-[8%]", d: "1.2s" },
    { icon: <Lock className="size-4" />, t: "Screening visit locked", s: "PI signed · audit verified", pos: "bottom-[14%] left-[16%]", d: "2.4s" },
  ];
  return (
    <div className="pointer-events-none absolute top-1/2 right-[-6%] hidden size-[min(78vh,720px)] -translate-y-1/2 xl:block">
      {/* glass rings */}
      <div className="absolute inset-0 rounded-full border-[22px] border-white/[0.13] shadow-[inset_0_0_60px_rgba(255,255,255,0.18),0_0_80px_rgba(56,189,248,0.15)] backdrop-blur-[3px]" />
      <div className="absolute inset-[9%] rounded-full border-[10px] border-white/[0.10] shadow-[inset_0_0_40px_rgba(255,255,255,0.15)] backdrop-blur-[2px]" />
      <div className="absolute inset-[22%] rounded-full bg-gradient-to-br from-white/[0.18] to-white/[0.02] shadow-[inset_0_2px_30px_rgba(255,255,255,0.35)] ring-1 ring-white/30 backdrop-blur-md" />
      {/* highlight arc */}
      <svg className="absolute inset-0 size-full" viewBox="0 0 100 100" aria-hidden>
        <defs>
          <linearGradient id="arc" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity=".9" />
            <stop offset=".5" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d="M14 30 A40 40 0 0 1 62 9" fill="none" stroke="url(#arc)" strokeWidth=".8" strokeLinecap="round" />
        <path d="M86 70 A40 40 0 0 1 40 91" fill="none" stroke="url(#arc)" strokeWidth=".5" strokeLinecap="round" opacity=".6" />
      </svg>
      {/* the heartbeat of the trial */}
      <svg className="absolute inset-[22%] size-[56%]" viewBox="0 0 200 200" aria-hidden>
        <path className="hero-ecg" d="M18 104 H62 l10 -30 16 62 14 -48 8 16 H182" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" style={{ filter: "drop-shadow(0 0 8px rgba(255,255,255,.8))" }} />
      </svg>
      <div className="absolute inset-x-0 bottom-[30%] text-center">
        <div className="text-[13px] font-semibold tracking-[0.3em] text-white/85 uppercase">Study heartbeat</div>
        <div className="mt-1 text-[12px] text-white/60">48 of 60 subjects enrolled · 12 open queries</div>
      </div>
      {/* trial events */}
      {chips.map((c) => (
        <div key={c.t} className={clsx("float absolute flex items-center gap-3 rounded-2xl bg-white/85 px-4 py-3 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.5)] ring-1 ring-white backdrop-blur-xl", c.pos)} style={{ animationDelay: c.d }}>
          <span className="grid size-9 place-items-center rounded-xl brand-gradient text-white">{c.icon}</span>
          <div>
            <div className="text-[13px] font-semibold text-ink">{c.t}</div>
            <div className="text-[11.5px] text-slate-500">{c.s}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ product mocks */
function EcrfMock() {
  return (
    <div className="rounded-2xl bg-white p-5 shadow-2xl">
      <div className="-mx-5 -mt-5 mb-4 rounded-t-2xl bg-gradient-to-r from-navy-900 to-[#2552a3] px-5 py-3 text-white">
        <div className="text-[14px] font-semibold">Visit 1 (Screening)</div>
        <div className="text-[11.5px] text-white/70">Patient 230401S001 · Female</div>
      </div>
      <div className="mb-3 flex gap-1.5">
        {["Consent", "Eligibility", "Demography", "Vitals"].map((t, i) => (
          <span key={t} className={clsx("rounded-full px-2.5 py-1 text-[10.5px] font-semibold uppercase", i === 3 ? "bg-navy-900 text-white" : "bg-mist text-navy-800")}>{t}</span>
        ))}
      </div>
      {[["Systolic blood pressure", "128", "mmHg"], ["Diastolic blood pressure", "96", "mmHg"], ["Pulse rate", "76", "bpm"]].map(([l, v, u], i) => (
        <div key={l} className="mb-2.5">
          <div className="mb-1 flex items-center justify-between text-[12px] font-medium text-slate-700">
            {l}
            {i === 1 && <span className="rounded-full bg-amber-50 px-2 text-[10px] text-amber-700">query · out of range</span>}
          </div>
          <div className={clsx("flex justify-between rounded-lg px-3 py-2 text-[13px] ring-1", i === 1 ? "ring-amber-300" : "ring-line")}>
            {v}
            <span className="text-slate-400">{u}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function IwrsMock() {
  return (
    <div className="rounded-2xl bg-white p-5 shadow-2xl">
      <div className="text-[11px] font-semibold tracking-[0.14em] text-slate-400 uppercase">IWRS randomization</div>
      <div className="mt-3 rounded-2xl brand-gradient p-5 text-white">
        <div className="text-[11px] tracking-[0.16em] uppercase opacity-80">Randomization number</div>
        <div className="mt-1 font-mono text-2xl font-semibold">R23040008</div>
        <div className="mt-4 grid grid-cols-2 gap-3 text-[12.5px]">
          <div><div className="opacity-75">Kit to dispense</div><div className="font-mono text-[15px] font-semibold">2304-00041</div></div>
          <div><div className="opacity-75">Treatment arm</div><div className="text-[15px] font-semibold">Blinded</div></div>
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between text-[12px] text-slate-600">
        <span>Block size 4 · ratio 1 : 1</span>
        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">72 kits available</span>
      </div>
    </div>
  );
}

function ReviewMock() {
  const steps = [["Submitted", "CRC"], ["SDV", "Monitor"], ["PI signed", "Investigator"], ["Locked", "Data manager"]];
  return (
    <div className="rounded-2xl bg-white p-5 shadow-2xl">
      <div className="text-[11px] font-semibold tracking-[0.14em] text-slate-400 uppercase">Review & sign-off</div>
      <ol className="mt-4 space-y-2.5">
        {steps.map(([s, w], i) => (
          <li key={s} className="flex items-center gap-3">
            <span className={clsx("grid size-7 place-items-center rounded-full text-[12px] font-semibold", i < 3 ? "bg-emerald-100 text-emerald-700" : "bg-navy-900 text-white")}>{i < 3 ? "✓" : "4"}</span>
            <div className="flex-1 text-[13px] font-medium">{s}</div>
            <span className="text-[11.5px] text-slate-500">{w}</span>
          </li>
        ))}
      </ol>
      <div className="mt-4 rounded-xl bg-mist p-3 text-[11.5px] text-slate-600">
        <div className="font-semibold text-ink">Electronic signature</div>
        Dr. Kavya Reddy · 26-NOV-2026 10:42 UTC · “I confirm the data in this CRF is accurate and complete”
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ product card (rounded gradient card) */
function ProductCard({ words, bold, title, lead, body, mock, flip }: { words: string[]; bold: number; title: string; lead: string; body: string; mock: React.ReactNode; flip?: boolean }) {
  return (
    <div className="landing-card relative overflow-hidden rounded-[32px] px-8 py-12 lg:px-14 lg:py-16">
      <div className={clsx("relative grid items-center gap-12 lg:grid-cols-2", flip && "lg:[&>*:first-child]:order-2")}>
        <div className="text-white">
          <div className="flex items-start justify-between">
            <div className="text-[15px] leading-snug">
              {words.map((w, i) => <div key={w} className={i === bold ? "font-bold" : "opacity-80"}>{w}</div>)}
            </div>
            <span className="relative mr-6 hidden sm:block">
              <span className="block size-12 rounded-full brand-gradient opacity-90" />
              <Sparkles className="absolute -top-3 -right-4 size-6 text-fuchsia-300" />
            </span>
          </div>
          <h3 className="mt-10 text-[44px] font-medium tracking-tight">{title}</h3>
          <p className="mt-5 max-w-lg text-[17px] leading-relaxed text-white/90">{lead}</p>
          <p className="mt-4 max-w-lg text-[17px] leading-relaxed text-white/90">{body}</p>
          <Link to="/login" className="mt-9 inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 text-[15px] font-medium text-navy-900 shadow-lift transition hover:gap-3">
            Open {title} <ArrowRight className="size-4" />
          </Link>
        </div>
        <div className="mx-auto w-full max-w-[460px]">{mock}</div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ page */
export default function Landing() {
  const [scrolled, setScrolled] = useState(false);
  const [large, setLarge] = useState(() => localStorage.getItem("clinova.largeText") === "1");
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const h = () => setScrolled(window.scrollY > 40);
    window.addEventListener("scroll", h, { passive: true });
    return () => window.removeEventListener("scroll", h);
  }, []);
  useEffect(() => {
    document.documentElement.style.fontSize = large ? "112.5%" : "";
    localStorage.setItem("clinova.largeText", large ? "1" : "0");
  }, [large]);

  return (
    <div className="bg-white text-ink">
      {/* ------------------------------------------------ header */}
      <header className={clsx("fixed inset-x-0 top-0 z-40 transition-all duration-300", scrolled ? "bg-navy-950/70 py-3 backdrop-blur-xl" : "py-6")}>
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-6 lg:px-10">
          <a href="#top"><Logo tone="light" size="md" /></a>
          <nav className="hidden items-center gap-1 rounded-full bg-white/15 px-3 py-2 ring-1 ring-white/25 backdrop-blur-xl lg:flex">
            {NAV.map(([l, h]) => (
              <a key={l} href={h} className="rounded-full px-4 py-2 text-[15.5px] font-medium text-white transition hover:bg-white/15">{l}</a>
            ))}
          </nav>
          <div className="flex items-center gap-1 rounded-full bg-white/15 p-1.5 ring-1 ring-white/25 backdrop-blur-xl">
            <Link to="/login" className="rounded-full px-5 py-2 text-[15.5px] font-medium text-white hover:bg-white/15">Login</Link>
            <a href="#contact" className="hidden rounded-full bg-navy-900 px-6 py-2.5 sm:inline-block text-[15.5px] font-medium text-white shadow-lift hover:bg-navy-800">Request a demo</a>
          </div>
        </div>
      </header>

      {/* ------------------------------------------------ hero */}
      <section id="top" className="landing-hero relative flex min-h-[100svh] items-center overflow-hidden">
        <div className="landing-bokeh" aria-hidden />
        <div className="absolute inset-0 bg-gradient-to-r from-[#06243a]/75 via-[#06243a]/25 to-transparent" aria-hidden />
        <HeroArt />
        <div className="relative mx-auto w-full max-w-[1440px] px-6 pt-28 pb-20 lg:px-10">
          <div className="max-w-[640px] lg:ml-[18%]">
            <h1 className="rise text-[44px] leading-[1.08] font-semibold tracking-tight text-white sm:text-[64px] lg:text-[72px]">
              Cleaner Data.
              <br />
              Faster Trials.
              <br />
              Safer Medicines.
            </h1>
            <p className="rise mt-8 max-w-[520px] text-[19px] leading-relaxed text-white/95" style={{ animationDelay: "120ms" }}>
              Clinical research needs more than spreadsheets and disconnected tools. Clinova brings study build, data capture, randomization and sign-off into one validated platform.
            </p>
            <p className="rise mt-5 max-w-[520px] text-[19px] leading-relaxed text-white/95" style={{ animationDelay: "200ms" }}>
              With AI-assisted data entry and protocol-to-CRF drafting, your team spends less time transcribing and more time on patients.
            </p>
            <div className="rise mt-10 flex flex-wrap gap-3" style={{ animationDelay: "280ms" }}>
              <Link to="/login" className="inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 text-[15.5px] font-semibold text-navy-900 shadow-lift transition hover:gap-3">
                Sign in to Clinova <ArrowRight className="size-4" />
              </Link>
              <a href="#platform" className="inline-flex items-center gap-2 rounded-full bg-white/15 px-7 py-3.5 text-[15.5px] font-medium text-white ring-1 ring-white/40 backdrop-blur-md hover:bg-white/25">
                Explore the platform
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------ trust band */}
      <section className="border-b border-line bg-white">
        <div className="mx-auto grid max-w-[1300px] grid-cols-2 gap-6 px-6 py-10 md:grid-cols-4 lg:px-10">
          {[
            ["21 CFR Part 11", "E-signatures, audit trail and access controls"],
            ["3 blinding modes", "Open label, single- and double-blind"],
            ["9 study roles", "CRC to unblinded pharmacist, site-scoped"],
            ["115 API operations", "Everything in the UI, available by API"],
          ].map(([a, b]) => (
            <div key={a}>
              <div className="text-[26px] font-semibold tracking-tight text-navy-900">{a}</div>
              <div className="mt-1 text-[14px] text-slate-500">{b}</div>
            </div>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------ platform */}
      <section id="platform" className="mx-auto max-w-[1300px] space-y-8 px-6 py-20 lg:px-10">
        <div className="max-w-3xl">
          <div className="text-[13px] font-semibold tracking-[0.18em] text-navy-600 uppercase">The platform</div>
          <h2 className="mt-3 text-[44px] leading-tight font-semibold tracking-tight">One system from first subject to database lock</h2>
        </div>
        <ProductCard
          words={["Capture", "Data", "Clean"]}
          bold={1}
          title="Clinova EDC"
          lead="Have complete confidence in consistent, compliant trial data, even as protocols change."
          body="Visit-based eCRFs with edit checks, skip logic, derived values and automatic queries keep sites and study teams moving, and give regulators results they can trust."
          mock={<EcrfMock />}
        />
        <ProductCard
          words={["Patient", "Randomize", "Supply"]}
          bold={1}
          title="Clinova IWRS"
          lead="Randomize the right subject to the right kit, every time."
          body="Permuted-block schedules, kit generation and inward tracking, with blinding enforced by role so only unblinded staff ever see the treatment arm."
          mock={<IwrsMock />}
          flip
        />
        <ProductCard
          words={["Verify", "Sign", "Lock"]}
          bold={1}
          title="Clinova Review"
          lead="Move every CRF page from entry to lock with a clear, auditable trail."
          body="Monitors verify source data, investigators sign electronically and data managers freeze and lock. Any change after review automatically resets the trail."
          mock={<ReviewMock />}
        />
      </section>

      {/* ------------------------------------------------ workflow */}
      <section id="workflow" className="bg-mist">
        <div className="mx-auto max-w-[1300px] px-6 py-20 lg:px-10">
          <div className="text-[13px] font-semibold tracking-[0.18em] text-navy-600 uppercase">How a study goes live</div>
          <h2 className="mt-3 max-w-3xl text-[40px] leading-tight font-semibold tracking-tight">Build in design, test in UAT, release to production with e-signed approvals</h2>
          <div className="mt-12 grid gap-4 md:grid-cols-5">
            {[
              [<FlaskConical key="a" className="size-5" />, "Study setup", "Arms, kits, sites and the study team with role-based access"],
              [<ClipboardList key="b" className="size-5" />, "CRF design", "Forms, value lists, edit checks and the visit schedule — or draft them from the protocol"],
              [<BadgeCheck key="c" className="size-5" />, "UAT", "Test with dummy subjects in a separate environment"],
              [<Rocket key="d" className="size-5" />, "Go-live", "Two approvers sign; every team member is e-mailed their access"],
              [<Lock key="e" className="size-5" />, "Database lock", "Clean, signed and locked data, ready for analysis"],
            ].map(([icon, t, d], i) => (
              <div key={t as string} className="relative rounded-3xl bg-white p-6 shadow-soft ring-1 ring-line/70">
                <div className="grid size-11 place-items-center rounded-2xl bg-navy-900 text-white">{icon}</div>
                <div className="mt-2 text-[12px] font-semibold text-slate-400">STEP {i + 1}</div>
                <div className="text-[17px] font-semibold">{t}</div>
                <p className="mt-1.5 text-[13.5px] leading-relaxed text-slate-600">{d}</p>
                {i < 4 && <ChevronRight className="absolute top-1/2 -right-4 z-10 hidden size-6 -translate-y-1/2 text-slate-300 md:block" />}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------ compliance */}
      <section id="compliance" className="mx-auto grid max-w-[1300px] items-center gap-12 px-6 py-20 lg:grid-cols-2 lg:px-10">
        <div>
          <div className="text-[13px] font-semibold tracking-[0.18em] text-navy-600 uppercase">Compliance by design</div>
          <h2 className="mt-3 text-[40px] leading-tight font-semibold tracking-tight">Inspection-ready from the first data point</h2>
          <p className="mt-5 text-[17px] leading-relaxed text-slate-600">
            Every create, change and signature is recorded with who, when, the old and new value and the reason, in an append-only audit trail where each record is chained to the last.
          </p>
          <Link to="/login" className="mt-8 inline-flex items-center gap-2 rounded-full bg-navy-900 px-7 py-3.5 text-[15px] font-medium text-white hover:bg-navy-800">
            Sign in <ArrowRight className="size-4" />
          </Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            [<ShieldCheck key="a" className="size-5" />, "Audit trail", "Tamper-evident SHA-256 chain with on-demand verification"],
            [<FileSignature key="b" className="size-5" />, "Electronic signatures", "Password re-entry, printed name, time and meaning on every signature"],
            [<Lock key="c" className="size-5" />, "Access control", "Unique users, lockout after 5 failures, 30-minute idle sign-out"],
            [<MessageSquareWarning key="d" className="size-5" />, "Data quality", "Automatic queries, protocol deviations and reasons for change"],
          ].map(([icon, t, d]) => (
            <div key={t as string} className="rounded-3xl bg-mist p-6 ring-1 ring-line/70">
              <div className="grid size-10 place-items-center rounded-xl bg-white text-navy-800 shadow-soft">{icon}</div>
              <div className="mt-4 font-semibold">{t}</div>
              <p className="mt-1 text-[13.5px] leading-relaxed text-slate-600">{d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------ developers + CTA */}
      <section id="developers" className="px-6 pb-20 lg:px-10">
        <div className="landing-cta mx-auto grid max-w-[1300px] items-center gap-10 overflow-hidden rounded-[32px] px-8 py-14 text-white lg:grid-cols-[1.2fr_1fr] lg:px-14">
          <div>
            <div className="text-[13px] font-semibold tracking-[0.18em] text-sky-200 uppercase">Tool and API</div>
            <h2 className="mt-3 text-[38px] leading-tight font-semibold tracking-tight">Connect Clinova to your CTMS, labs and analytics</h2>
            <p className="mt-4 max-w-xl text-[16.5px] leading-relaxed text-white/85">A documented REST API exposes every function with the same permissions as the application — subjects, eCRF data, queries, review and exports.</p>
            <div className="mt-8 flex flex-wrap gap-3" id="contact">
              <Link to="/login" className="inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 text-[15px] font-semibold text-navy-900">Sign in <ArrowRight className="size-4" /></Link>
              <a href="/api/docs" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-full px-7 py-3.5 text-[15px] font-medium ring-1 ring-white/40 hover:bg-white/10">API documentation</a>
            </div>
          </div>
          <pre className="overflow-x-auto rounded-2xl bg-black/30 p-6 font-mono text-[12.5px] leading-relaxed text-slate-100 ring-1 ring-white/15">{`POST /api/v1/auth/token
GET  /api/v1/studies/1/subjects
PUT  /api/v1/studies/1/forms/{id}
POST /api/v1/studies/1/review
  { "action": "SIGN",
    "form_instance_ids": [128, 129] }`}</pre>
        </div>
      </section>

      {/* ------------------------------------------------ footer */}
      <footer className="bg-navy-950 text-slate-400">
        <div className="mx-auto flex max-w-[1300px] flex-wrap items-center justify-between gap-6 px-6 py-10 lg:px-10">
          <Logo tone="light" size="sm" animated={false} />
          <div className="flex flex-wrap gap-6 text-[13.5px]">
            {NAV.map(([l, h]) => <a key={l} href={h} className="hover:text-white">{l}</a>)}
            <Link to="/login" className="hover:text-white">Login</Link>
          </div>
          <div className="text-[12.5px]">© {new Date().getFullYear()} Clinova · Clinical trial data management</div>
        </div>
      </footer>

      {/* ------------------------------------------------ floating accessibility + help */}
      <button
        onClick={() => setLarge(!large)}
        aria-pressed={large}
        title={large ? "Standard text size" : "Larger text"}
        className={clsx("fixed bottom-6 left-6 z-40 grid size-14 place-items-center rounded-full text-white shadow-lift ring-2 ring-white transition hover:scale-105", large ? "bg-[#2563eb]" : "bg-navy-950")}
      >
        <Accessibility className="size-7" />
      </button>
      <div className="fixed right-6 bottom-6 z-40">
        {help && (
          <div className="rise mb-3 w-80 overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-line">
            <div className="flex items-center justify-between bg-navy-900 px-5 py-3 text-white">
              <span className="text-sm font-semibold">How can we help?</span>
              <button onClick={() => setHelp(false)} aria-label="Close"><X className="size-4" /></button>
            </div>
            <div className="space-y-2 p-4 text-[13.5px]">
              {[
                ["I need an account", "Your study administrator creates accounts and e-mails your sign-in details."],
                ["I forgot my password", "Ask your administrator to reset it — you'll receive a temporary password."],
                ["My account is locked", "Accounts unlock after 30 minutes, or ask your administrator."],
              ].map(([q, a]) => (
                <details key={q} className="rounded-xl bg-mist px-4 py-2.5">
                  <summary className="cursor-pointer font-medium">{q}</summary>
                  <p className="mt-1.5 text-slate-600">{a}</p>
                </details>
              ))}
              <Link to="/login" className="mt-2 flex items-center justify-center gap-2 rounded-xl bg-navy-900 py-2.5 font-medium text-white">Go to sign in <ArrowRight className="size-4" /></Link>
            </div>
          </div>
        )}
        <button onClick={() => setHelp(!help)} className="ml-auto grid size-14 place-items-center rounded-full bg-[#2b8cff] text-white shadow-lift ring-2 ring-white transition hover:scale-105" aria-label="Help">
          <MessageCircle className="size-6" />
        </button>
      </div>
    </div>
  );
}
