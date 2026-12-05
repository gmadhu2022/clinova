import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import {
  ArrowRight, BookOpen, Boxes, Check, ChevronDown, ClipboardCheck, Code2, Copy, Database, ExternalLink, FileCog, FlaskConical, KeyRound,
  ListChecks, MessageSquareWarning, Play, Rocket, Search, ShieldCheck, Shuffle, Sparkles, TriangleAlert, UserPlus, Users,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button, Empty, Spinner } from "../components/ui";
import { tokenStore } from "../lib/api";
import { useAuth } from "../lib/auth";

/* ------------------------------------------------------------------------------------------------ OpenAPI reference types */
interface Op {
  method: string; path: string; summary?: string; description?: string; tags?: string[];
  parameters?: { name: string; in: string; required?: boolean; schema?: { type?: string } }[];
  requestBody?: { content?: Record<string, { schema?: { $ref?: string } }> };
}
interface Spec { info: { title: string; version: string }; paths: Record<string, Record<string, Op>>; components?: { schemas?: Record<string, Schema> } }
interface Schema { type?: string; properties?: Record<string, Schema>; $ref?: string; enum?: string[]; items?: Schema; anyOf?: Schema[]; default?: unknown }

const METHOD_CLS: Record<string, string> = {
  get: "bg-sky-500/10 text-sky-700 ring-sky-500/30", post: "bg-emerald-500/10 text-emerald-700 ring-emerald-500/30",
  put: "bg-amber-500/10 text-amber-700 ring-amber-500/30", patch: "bg-violet-500/10 text-violet-700 ring-violet-500/30",
  delete: "bg-rose-500/10 text-rose-700 ring-rose-500/30",
};
const MODULES: Record<string, { label: string; text: string }> = {
  Authentication: { label: "Sign-in & sessions", text: "Tokens, session refresh, password change." },
  "Study setup": { label: "Study, sites, team & IWRS set-up", text: "Protocol information, enrolled sites, role-based access, arms, kits and the randomization schedule." },
  "Study setup (extended)": { label: "Database builder extras", text: "Template library, AI CRF drafting, workflow, lab ranges, delegation log, communication centre." },
  "CRF design": { label: "CRF design", text: "Forms (panels), items and their properties, value lists, edit checks, visits and the schedule of activities." },
  "Release management": { label: "Release & UAT", text: "UAT test cases and the two-signature promotion Design → UAT → Production → Lock." },
  "Data capture": { label: "Data capture", text: "Subjects, randomization, visits, eCRF entry, AI-assisted entry and the review workflow." },
  "Queries & deviations": { label: "Queries & deviations", text: "The query lifecycle and protocol deviations." },
  Reports: { label: "Reports & exports", text: "Dashboards, the audit trail and CSV exports." },
  "System administration": { label: "System administration", text: "Users, accounts and the e-mail outbox." },
};

function example(schema: Schema | undefined, spec: Spec, depth = 0): unknown {
  if (!schema || depth > 4) return null;
  if (schema.$ref) return example(spec.components?.schemas?.[schema.$ref.split("/").pop()!], spec, depth + 1);
  if (schema.anyOf) return example(schema.anyOf.find((s) => s.type !== "null"), spec, depth + 1);
  if (schema.default !== undefined) return schema.default;
  if (schema.enum) return schema.enum[0];
  switch (schema.type) {
    case "object": return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([k, v]) => [k, example(v, spec, depth + 1)]));
    case "array": return [example(schema.items, spec, depth + 1)].filter((x) => x !== null);
    case "integer": case "number": return 0;
    case "boolean": return false;
    case "string": return "";
    default: return null;
  }
}

/* ------------------------------------------------------------------------------------------------ building blocks */
function CodeBlock({ code, lang = "bash" }: { code: string; lang?: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="group relative overflow-hidden rounded-2xl bg-[#0b1530] ring-1 ring-white/10">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-1.5">
        <span className="font-mono text-[10.5px] tracking-wider text-sky-300/70 uppercase">{lang}</span>
        <button
          className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-slate-300 hover:bg-white/10"
          onClick={() => navigator.clipboard.writeText(code).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); })}
        >
          {done ? <Check className="size-3" /> : <Copy className="size-3" />} {done ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[12.5px] leading-relaxed text-slate-100 scroll-thin">{code}</pre>
    </div>
  );
}

function Section({ id, icon, eyebrow, title, children }: { id: string; icon: ReactNode; eyebrow: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-28">
      <div className="mb-4 flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-2xl bg-gradient-to-br from-navy-800 to-[#2f6fe0] text-white shadow-lift">{icon}</span>
        <div>
          <div className="text-[11px] font-semibold tracking-[0.16em] text-sky-600 uppercase">{eyebrow}</div>
          <h2 className="text-[22px] font-bold tracking-tight text-navy-950">{title}</h2>
        </div>
      </div>
      <div className="space-y-4 text-[14px] leading-relaxed text-slate-700">{children}</div>
    </section>
  );
}

function Step({ n, title, who, children }: { n: number; title: string; who?: string; children: ReactNode }) {
  return (
    <div className="relative pl-12">
      <span className="absolute top-0 left-0 grid size-8 place-items-center rounded-full bg-white text-[13px] font-bold text-navy-800 shadow-soft ring-1 ring-line">{n}</span>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
        {who && <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800 ring-1 ring-sky-200">{who}</span>}
      </div>
      <div className="space-y-3">{children}</div>
    </div>
  );
}

function Callout({ tone = "info", children }: { tone?: "info" | "warn" | "rule"; children: ReactNode }) {
  const cls = { info: "from-sky-50 to-white ring-sky-200 text-sky-950", warn: "from-amber-50 to-white ring-amber-200 text-amber-950", rule: "from-violet-50 to-white ring-violet-200 text-violet-950" }[tone];
  const Icon = tone === "warn" ? TriangleAlert : tone === "rule" ? ShieldCheck : BookOpen;
  return <div className={clsx("flex gap-3 rounded-2xl bg-gradient-to-r px-4 py-3 text-[13px] ring-1", cls)}><Icon className="mt-0.5 size-4 shrink-0" /><div>{children}</div></div>;
}

const Tbl = ({ head, rows }: { head: string[]; rows: ReactNode[][] }) => (
  <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-line">
    <table className="w-full text-[13px]">
      <thead className="bg-mist/70"><tr>{head.map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-line/70 align-top">{r.map((c, j) => <td key={j} className="td">{c}</td>)}</tr>)}</tbody>
    </table>
  </div>
);
const C = ({ children }: { children: ReactNode }) => <code className="rounded-md bg-navy-900/5 px-1.5 py-0.5 font-mono text-[12px] text-navy-900">{children}</code>;

/* ------------------------------------------------------------------------------------------------ endpoint reference */
function OpCard({ op, spec, studyId }: { op: Op; spec: Spec; studyId: number | null }) {
  const [open, setOpen] = useState(false);
  const pathParams = (op.parameters ?? []).filter((p) => p.in === "path");
  const queryParams = (op.parameters ?? []).filter((p) => p.in === "query");
  const [params, setParams] = useState<Record<string, string>>(() => (studyId ? { study_id: String(studyId) } : ({} as Record<string, string>)));
  const jsonSchema = op.requestBody?.content?.["application/json"]?.schema;
  const isForm = !!op.requestBody?.content?.["multipart/form-data"] || !!op.requestBody?.content?.["application/x-www-form-urlencoded"];
  const [body, setBody] = useState(() => (jsonSchema ? JSON.stringify(example(jsonSchema, spec), null, 2) : ""));
  const [resp, setResp] = useState<{ status: number; ms: number; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const url = () => {
    let p = op.path;
    pathParams.forEach((x) => (p = p.replace(`{${x.name}}`, encodeURIComponent(params[x.name] ?? ""))));
    const qs = new URLSearchParams(Object.fromEntries(queryParams.filter((x) => params[x.name]).map((x) => [x.name, params[x.name]])));
    return p + (qs.toString() ? `?${qs}` : "");
  };
  const run = async () => {
    setBusy(true);
    const t0 = performance.now();
    try {
      const r = await fetch(url(), { method: op.method.toUpperCase(), headers: { Authorization: `Bearer ${tokenStore.get()}`, ...(jsonSchema ? { "Content-Type": "application/json" } : {}) }, body: jsonSchema && op.method !== "get" ? body : undefined });
      const text = await r.text();
      let pretty = text;
      try { pretty = JSON.stringify(JSON.parse(text), null, 2); } catch { /* not JSON */ }
      setResp({ status: r.status, ms: Math.round(performance.now() - t0), text: pretty.slice(0, 20000) });
    } catch (e) {
      setResp({ status: 0, ms: 0, text: String(e) });
    } finally {
      setBusy(false);
    }
  };
  const curl = `curl -X ${op.method.toUpperCase()} "${location.origin}${url()}" \\\n  -H "Authorization: Bearer $TOKEN"${jsonSchema && op.method !== "get" ? ` \\\n  -H "Content-Type: application/json" \\\n  -d '${body.replace(/\s+/g, " ")}'` : ""}`;
  return (
    <div className={clsx("rounded-2xl bg-white ring-1 transition", open ? "shadow-lift ring-navy-600/30" : "ring-line hover:ring-navy-600/20")}>
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left">
        <span className={clsx("w-16 shrink-0 rounded-md py-0.5 text-center font-mono text-[11px] font-bold uppercase ring-1", METHOD_CLS[op.method])}>{op.method}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-navy-900">{op.path.replace("/api/v1", "")}</span>
        <span className="hidden truncate text-[12.5px] text-slate-500 md:block">{op.summary}</span>
        <ChevronDown className={clsx("size-4 shrink-0 text-slate-400 transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="fade space-y-3 border-t border-line px-4 py-4">
          {op.description && <p className="text-[13px] whitespace-pre-line text-slate-600">{op.description}</p>}
          {[...pathParams, ...queryParams].length > 0 && (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {[...pathParams, ...queryParams].map((p) => (
                <label key={p.name} className="block">
                  <span className="label font-mono text-[12px]">{p.name} <span className="font-sans text-slate-400">({p.in}{p.required ? ", required" : ""})</span></span>
                  <input className="input h-9 py-1 font-mono text-[12.5px]" value={params[p.name] ?? ""} onChange={(e) => setParams({ ...params, [p.name]: e.target.value })} />
                </label>
              ))}
            </div>
          )}
          {jsonSchema && <label className="block"><span className="label">Request body (JSON)</span><textarea className="input min-h-36 font-mono text-[12px]" value={body} onChange={(e) => setBody(e.target.value)} spellCheck={false} /></label>}
          {isForm && <p className="text-[12.5px] text-slate-500">This endpoint takes form data (file upload or sign-in form) — use the cURL example.</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" icon={<Play className="size-3.5" />} loading={busy} disabled={isForm} onClick={run}>Try it with my session</Button>
            <Button size="sm" variant="secondary" icon={<Copy className="size-3.5" />} onClick={() => navigator.clipboard.writeText(curl).then(() => toast.success("cURL copied"))}>Copy cURL</Button>
          </div>
          {resp && (
            <div>
              <div className="mb-1 text-[12px] text-slate-500">Response <b className={resp.status >= 400 || resp.status === 0 ? "text-critical" : "text-emerald-700"}>{resp.status}</b> · {resp.ms} ms</div>
              <pre className="max-h-80 overflow-auto rounded-xl bg-[#0b1530] p-4 font-mono text-[12px] text-slate-100 scroll-thin">{resp.text}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Reference({ studyId }: { studyId: number | null }) {
  const [q, setQ] = useState("");
  const { data: spec, isLoading, isError } = useQuery({
    queryKey: ["openapi"],
    queryFn: async () => { const r = await fetch("/api/openapi.json"); if (!r.ok) throw new Error(String(r.status)); return (await r.json()) as Spec; },
    retry: false,
  });
  const groups = useMemo(() => {
    if (!spec) return [];
    const g: Record<string, Op[]> = {};
    for (const [path, ops] of Object.entries(spec.paths))
      for (const [method, op] of Object.entries(ops)) {
        if (q && !`${path} ${op.summary ?? ""} ${(op.tags ?? []).join(" ")}`.toLowerCase().includes(q.toLowerCase())) continue;
        (g[op.tags?.[0] ?? "System"] ??= []).push({ ...op, method, path });
      }
    const order = Object.keys(MODULES);
    return Object.entries(g).sort((a, b) => (order.indexOf(a[0]) + 99) % 100 - (order.indexOf(b[0]) + 99) % 100);
  }, [spec, q]);
  if (isLoading) return <Spinner label="Loading endpoint reference…" />;
  if (isError || !spec) return <Empty title="Endpoint reference not available" text="The Clinova backend is not reachable. Start it with start-backend.cmd (port 8100) and reload this page." />;
  return (
    <div className="space-y-6">
      <div className="relative max-w-md">
        <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
        <input className="input h-10 rounded-full pl-9" placeholder="Filter endpoints — e.g. subjects, queries, uat" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {groups.map(([tag, ops]) => (
        <div key={tag}>
          <div className="mb-2 flex items-baseline gap-3">
            <h3 className="text-[15px] font-semibold text-navy-950">{MODULES[tag]?.label ?? tag}</h3>
            <span className="text-[12.5px] text-slate-500">{MODULES[tag]?.text} · {ops.length} endpoint{ops.length > 1 ? "s" : ""}</span>
          </div>
          <div className="space-y-2">{ops.map((o) => <OpCard key={o.method + o.path} op={o} spec={spec} studyId={studyId} />)}</div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------ page */
const NAV = [
  ["overview", "Overview", BookOpen], ["auth", "Authentication", KeyRound], ["concepts", "Core concepts", Boxes],
  ["build", "1 · Build the CRF book", FileCog], ["release", "2 · UAT & go-live", Rocket], ["access", "3 · Study team access", UserPlus],
  ["enroll", "4 · Enroll & randomize", Shuffle], ["entry", "5 · eCRF data entry", ClipboardCheck], ["queries", "6 · Query workflow", MessageSquareWarning],
  ["review", "7 · Review, sign & lock", ShieldCheck], ["exports", "8 · Audit & exports", Database], ["fields", "Item properties", ListChecks],
  ["errors", "Errors", TriangleAlert], ["reference", "Endpoint reference", Code2],
] as const;

export default function Developers() {
  const { studyId, study } = useAuth();
  const [lang, setLang] = useState<"curl" | "python" | "js">("curl");
  const [active, setActive] = useState("overview");
  const base = `${location.origin}/api/v1`;
  const S = `${base}/studies/${studyId ?? "{study_id}"}`;
  useEffect(() => {
    const obs = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setActive(e.target.id)), { rootMargin: "-30% 0px -60% 0px" });
    NAV.forEach(([id]) => { const el = document.getElementById(id); if (el) obs.observe(el); });
    return () => obs.disconnect();
  }, []);
  const quick = {
    curl: `# 1. Sign in (OAuth2 password flow) — tokens last 30 minutes
TOKEN=$(curl -s -X POST ${base}/auth/token \\
  -d "username=dm@clinova.com" -d "password=$CLINOVA_PASSWORD" | jq -r .access_token)

# 2. List the subjects of study ${study?.code ?? ""}
curl ${S}/subjects -H "Authorization: Bearer $TOKEN"`,
    python: `import os, requests

BASE = "${base}"
tok = requests.post(f"{BASE}/auth/token", data={"username": "dm@clinova.com",
                    "password": os.environ["CLINOVA_PASSWORD"]}).json()["access_token"]
H = {"Authorization": f"Bearer {tok}"}

for s in requests.get(f"{BASE}/studies/${studyId}/subjects", headers=H).json():
    print(s["screening_number"], s["status"], s["progress"])`,
    js: `const BASE = "${base}";
const form = new URLSearchParams({ username: "dm@clinova.com", password: process.env.CLINOVA_PASSWORD });
const { access_token } = await (await fetch(\`\${BASE}/auth/token\`, { method: "POST", body: form })).json();

const subjects = await (await fetch(\`\${BASE}/studies/${studyId}/subjects\`, {
  headers: { Authorization: \`Bearer \${access_token}\` },
})).json();
console.table(subjects.map((s) => [s.screening_number, s.status]));`,
  };

  return (
    <div className="-mx-6 -my-7 lg:-mx-8">
      {/* hero */}
      <div className="relative overflow-hidden bg-gradient-to-br from-[#081534] via-navy-900 to-[#1d4fb8] px-6 py-10 text-white lg:px-10">
        <div className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-sky-400/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-1/3 size-96 rounded-full bg-violet-500/20 blur-3xl" />
        <div className="relative max-w-5xl">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[12px] font-semibold ring-1 ring-white/20 backdrop-blur"><Code2 className="size-3.5" /> Clinova EDC · REST API v1</div>
          <h1 className="mt-4 text-[34px] leading-tight font-bold tracking-tight">Clinova developer guide</h1>
          <p className="mt-3 max-w-3xl text-[15px] text-white/80">
            Everything you can do on screen — build the CRF book, release it, enroll subjects, capture and clean data — is available through this API,
            with the same roles, site restrictions, blinding and 21 CFR Part 11 audit trail. This guide follows the real study workflow, step by step.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <a href="#build"><Button variant="white" icon={<ArrowRight className="size-4" />}>Start with the workflow</Button></a>
            <a href="/api/openapi.json" target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-full bg-white/10 px-5 text-sm font-semibold text-white ring-1 ring-white/30 backdrop-blur transition hover:bg-white/20"><ExternalLink className="size-4" /> OpenAPI 3 specification</a>
          </div>
        </div>
      </div>

      <div className="grid gap-8 px-6 py-8 lg:grid-cols-[230px_1fr] lg:px-10">
        <nav className="no-print hidden lg:block">
          <div className="sticky top-24 space-y-0.5">
            {NAV.map(([id, label, Icon]) => (
              <a key={id} href={`#${id}`} className={clsx("flex items-center gap-2 rounded-xl px-3 py-1.5 text-[13px] transition", active === id ? "bg-white font-semibold text-navy-900 shadow-soft ring-1 ring-line" : "text-slate-500 hover:text-ink")}>
                <Icon className="size-3.5" /> {label}
              </a>
            ))}
          </div>
        </nav>

        <div className="min-w-0 max-w-4xl space-y-14">
          <Section id="overview" icon={<BookOpen className="size-5" />} eyebrow="Start here" title="Overview">
            <p>Base URL <C>{base}</C>. All requests and responses are JSON (exports are CSV). Every write is recorded in a hash-chained, append-only audit trail with the user, time, old and new value and the reason.</p>
            <div className="grid gap-3 sm:grid-cols-4">
              {[["DESIGN", "Database builder", "Forms, visits, edit checks", FlaskConical], ["UAT", "User acceptance", "Test subjects, test cases", ListChecks], ["LIVE", "Production", "Real subject data", Rocket], ["LOCKED", "Database lock", "Read-only", ShieldCheck]].map(([k, t, d, Icon]) => {
                const I = Icon as typeof Rocket;
                return (
                  <div key={k as string} className="rounded-2xl bg-gradient-to-b from-white to-mist p-4 ring-1 ring-line">
                    <I className="size-4 text-navy-700" />
                    <div className="mt-2 font-mono text-[11px] font-bold text-sky-700">{k as string}</div>
                    <div className="text-[13.5px] font-semibold text-ink">{t as string}</div>
                    <div className="text-[12px] text-slate-500">{d as string}</div>
                  </div>
                );
              })}
            </div>
            <p>A study moves through these environments in order. Design calls are accepted only in DESIGN; data capture only in UAT and LIVE. Each promotion needs two e-signed approvals.</p>
          </Section>

          <Section id="auth" icon={<KeyRound className="size-5" />} eyebrow="Security" title="Authentication">
            <p>Use the OAuth2 password flow with the user's e-mail ID and password, then send <C>Authorization: Bearer &lt;token&gt;</C>. Sessions last 30 minutes (<C>POST /auth/refresh</C> extends an active one); five failed sign-ins lock the account for 30 minutes. Service accounts are ordinary users with a study role, so RBAC applies to integrations too.</p>
            <div className="inline-flex rounded-full bg-mist p-1 ring-1 ring-line">
              {(["curl", "python", "js"] as const).map((l) => (
                <button key={l} onClick={() => setLang(l)} className={clsx("rounded-full px-4 py-1 text-[12.5px] font-semibold", lang === l ? "bg-white text-navy-900 shadow-soft ring-1 ring-line" : "text-slate-500")}>{{ curl: "cURL", python: "Python", js: "JavaScript" }[l]}</button>
              ))}
            </div>
            <CodeBlock code={quick[lang]} lang={lang === "js" ? "javascript" : lang === "python" ? "python" : "bash"} />
            <Callout tone="rule"><b>Electronic signatures.</b> PI signature, CRF lock/unlock, release approvals and the delegation log need the signer's password in the request body (<C>"password"</C>). The server re-authenticates the user and stores the signature meaning and a manifest hash (21 CFR 11.200).</Callout>
          </Section>

          <Section id="concepts" icon={<Boxes className="size-5" />} eyebrow="Vocabulary" title="Core concepts">
            <Tbl head={["Term", "Meaning in Clinova"]} rows={[
              [<b>Study</b>, "One protocol. Holds the blinding (open, single, double), arms, kits, sites, team and the CRF book."],
              [<b>Site</b>, "A hospital or clinic, numbered 01–99. Site roles (CRC, PI) see only their own site's subjects."],
              [<b>Subject</b>, "A patient. Identified only by screening number and initials — never name or address."],
              [<b>Visit</b>, "A protocol visit (Screening, Baseline/Randomization, Day 14 …) with a day offset and a window. Missed or out-of-window visits file deviations automatically."],
              [<b>Form (CRF / panel)</b>, "A set of questions such as DOV, ICF, Demographics, Vital Signs. Linked to visits in the schedule of activities; a form can repeat at every visit."],
              [<b>Item (field)</b>, "One question with its properties: type, size, value list, mandatory, range, derivation, auto-populate, skip logic and deviation trigger."],
              [<b>Query</b>, "A data clarification on an item: raised by the system (edit checks, missing data) or by a monitor or DM."],
              [<b>Deviation</b>, "A departure from the protocol, filed by the system (missed visit, out of window, assessment not done) or manually."],
            ]} />
            <div className="rounded-2xl bg-white p-5 ring-1 ring-line">
              <div className="mb-3 text-[12px] font-semibold tracking-wider text-slate-400 uppercase">Screening number anatomy</div>
              <div className="flex flex-wrap items-end gap-1.5 font-mono text-2xl font-bold">
                {[["0302", "study number", "from-navy-800 to-navy-700"], ["02", "site", "from-sky-600 to-sky-500"], ["S", "screening", "from-violet-600 to-violet-500"], ["012", "running number at the site", "from-emerald-600 to-emerald-500"]].map(([v, l, g]) => (
                  <div key={l} className="text-center">
                    <div className={clsx("rounded-xl bg-gradient-to-b px-3 py-1.5 text-white shadow-soft", g)}>{v}</div>
                    <div className="mt-1 font-sans text-[10.5px] font-medium text-slate-500">{l}</div>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[12.5px] text-slate-500">Generated by the server on enrollment. Clients send only the site and the initials.</p>
            </div>
          </Section>

          <Section id="build" icon={<FileCog className="size-5" />} eyebrow="Database builder" title="1 · Build the CRF book">
            <Step n={1} title="Start from templates or generate from the protocol" who="Data manager">
              <p>The template library holds the standard panels (DOV, ICF, IE, Demographics, Vital Signs, Physical Examination, X-ray, ECG, Haematology, Biochemistry, Urinalysis, AE, CM) and a standard visit schedule. Alternatively, send the protocol, synopsis or paper-CRF text to the drafter. It uses Groq AI when <C>GROQ_API_KEY</C> is set, and the built-in CRF parser otherwise.</p>
              <CodeBlock code={`# Template library
curl ${S}/design/templates -H "Authorization: Bearer $TOKEN"

# Draft forms + visits from protocol text (nothing is created yet)
curl -X POST ${S}/design/ai/draft -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{
  "text": "Visit 1 (Screening, Day -7): Date of Visit, Informed Consent, Demography\\nDEMOGRAPHY\\nGender (m)\\nDate of birth (m)\\nAge",
  "instructions": "Add an indicator question to every assessment"
}'`} />
              <Callout tone="rule">Whatever the source, the same design rules are applied: <b>Age</b> becomes <C>AGE:DMGDOB,ICDAT</C> (Informed Consent date − Date of birth), <b>BMI</b> is derived, <b>Date of visit</b> is auto-populated, and every <b>“performed?”</b> question gets <C>deviation_if: "N"</C> plus a mandatory “specify the reason” that is shown only on No.</Callout>
            </Step>
            <Step n={2} title="Review, then create forms and visits in one call" who="Data manager">
              <CodeBlock code={`curl -X POST ${S}/design/ai/apply -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{
  "forms": [ { "name": "Demographics", "short_name": "DMG", "fields": [
      { "label": "Gender", "column_name": "DMGSL", "item_type": "RADIO", "mandatory": true, "options": ["Male", "Female", "Transgender"] },
      { "label": "Date of birth", "column_name": "DMGDOB", "item_type": "DATE", "mandatory": true },
      { "label": "Age (years)", "column_name": "DMGAGE", "item_type": "NUMBER", "derived_formula": "AGE:DMGDOB,ICDAT" } ] } ],
  "visits": [ { "code": "SCR", "name": "Screening Visit", "day_offset": -7, "forms": ["DOV", "ICF", "DMG"] } ]
}'
# -> { "created": ["DMG"], "linked": ["SCR:DMG"] }`} />
            </Step>
            <Step n={3} title="Preview and mark each CRF designed" who="Data manager">
              <p>Fine-tune items with <C>PUT /design/forms/{"{form_id}"}/fields/{"{field_id}"}</C>, add edit checks with <C>POST /design/edit-checks</C>, then <C>POST /design/forms/{"{form_id}"}/approve</C>. The release readiness check requires every CRF to be approved.</p>
            </Step>
          </Section>

          <Section id="release" icon={<Rocket className="size-5" />} eyebrow="Validation" title="2 · UAT and go-live">
            <Step n={1} title="Write UAT test cases (in DESIGN or UAT)" who="Data manager">
              <CodeBlock code={`curl -X POST ${S}/releases/uat-cases -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{
  "area": "Derivation", "title": "Age is auto-calculated",
  "steps": "Enter ICF date and date of birth",
  "expected": "Age = Informed Consent date - Date of birth"
}'`} />
            </Step>
            <Step n={2} title="Promote to UAT, execute every case, then request go-live" who="Data manager · 2 approvers">
              <CodeBlock code={`curl -X POST ${S}/releases -d '{"to_status": "UAT", "notes": "Build v1 per CRF spec v1.0"}' ...
curl -X POST ${S}/releases/{release_id}/decision -d '{"decision": "APPROVE", "password": "…"}' ...   # x2

curl -X POST ${S}/releases/uat-cases/{case_id}/result -d '{"result": "PASS", "actual": "As expected"}' ...

curl -X POST ${S}/releases -d '{"to_status": "LIVE", "uat_summary": "7/7 test cases passed, 0 open defects"}' ...`} />
              <Callout tone="warn">Go-live is refused until every UAT test case has passed. When production opens, every team member is e-mailed the URL and their role.</Callout>
            </Step>
          </Section>

          <Section id="access" icon={<Users className="size-5" />} eyebrow="Access control" title="3 · Study team access">
            <p>Only people on the duty delegation log get access, after their Site Initiation Visit. The e-mail ID is the user name. A CRC works at exactly one site per study; site roles must name a site.</p>
            <CodeBlock code={`# One member
curl -X POST ${S}/team -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{
  "email": "crc.site01@hospital.org", "full_name": "Asha Rao", "role": "CRC", "site_id": 1,
  "siv_date": "2026-11-20", "access_basis": "UAF #14 · DDL v2"
}'

# The User Access Form (CSV or XLSX): validated as a whole, nothing saved if any row fails
curl ${S}/team/import-template -H "Authorization: Bearer $TOKEN" -o user_access_form.csv
curl -X POST ${S}/team/import -H "Authorization: Bearer $TOKEN" -F file=@user_access_form.csv

# User Access Revoke — the reason is mandatory and kept with the record
curl -X DELETE "${S}/team/{member_id}?reason=Access%20Revoke%20Form%20%237" -H "Authorization: Bearer $TOKEN"`} />
            <Tbl head={["Role code", "Who", "Typical rights"]} rows={[
              [<C>CRC</C>, "Clinical Research Coordinator (site)", "Enroll subjects, enter data, respond to queries"],
              [<C>INVESTIGATOR</C>, "Principal Investigator (site)", "Review, e-sign CRFs, sign the delegation log"],
              [<C>DATA_MANAGER</C>, "Data manager / database designer", "Build CRFs, raise and close queries, freeze and lock"],
              [<C>CRA</C>, "Monitor", "SDV, raise queries"],
              [<C>MEDICAL_MONITOR</C> , "Medical monitor", "Review safety data, approve releases"],
              [<C>SPONSOR</C>, "Sponsor", "Dashboards, approve releases"],
              [<C>UNBLINDED_PHARMACIST</C>, "Unblinded pharmacist", "Only role that sees treatment arms in a double-blind study"],
              [<C>AUDITOR</C>, "Auditor", "Read-only, audit trail"],
            ]} />
          </Section>

          <Section id="enroll" icon={<Shuffle className="size-5" />} eyebrow="Site workflow" title="4 · Enroll and randomize a subject">
            <CodeBlock code={`# Enroll: the screening number is generated, the first visit is opened
curl -X POST ${S}/subjects -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \\
  -d '{"site_id": 1, "initials": "NHY", "gender": "M"}'
# -> { "screening_number": "0302 01 S 013", "visits": [{ "code": "SCR", "forms": [...] }] }

# Set the visit date (window and missed-visit deviations are checked here)
curl -X PATCH ${S}/visits/{subject_visit_id} -d '{"visit_date": "2026-11-27"}' ...

# IWRS randomization at the randomization visit
curl -X POST ${S}/subjects/{subject_id}/randomize -H "Authorization: Bearer $TOKEN"
# -> randomization number + kit number. The arm is returned only to unblinded roles.`} />
          </Section>

          <Section id="entry" icon={<ClipboardCheck className="size-5" />} eyebrow="Site workflow" title="5 · eCRF data entry">
            <p>Send coded values keyed by column name. <C>submit: false</C> saves a draft (section status <i>Incomplete</i>); <C>submit: true</C> submits the form. After a form has been submitted, any change needs a <C>reason</C>.</p>
            <CodeBlock code={`curl -X PUT ${S}/forms/{form_instance_id} -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{
  "values": { "DMGSL": "M", "DMGDOB": "1961-04-12" },
  "submit": true
}'
# Age (DMGAGE) is calculated by the server from DMGDOB and the ICF date on the Informed Consent form.
# If the ICF date changes later, Age is recalculated and audited with the reason "Recalculated".`} />
            <Tbl head={["When you save…", "Clinova does this automatically"]} rows={[
              ["A mandatory item is empty", <>Raises a system query <i>“Response for &lt;item&gt; missing. Please verify and update.”</i> (yellow flag). It closes itself when the value is entered.</>],
              ["Submitting with empty mandatory items", <>Returns <C>422</C> with <C>missing: true</C>, unless each empty item's query has been responded to (e.g. “Not done as per source document”) or closed.</>],
              ["An indicator item equals its deviation_if", "Files an ASSESSMENT_NOT_DONE protocol deviation and raises a query to confirm it"],
              ["A value is outside its range or a lab normal range", "Raises a range query (site- and sex-specific lab ranges win)"],
              ["An edit check fails", "Raises the edit-check query; closes it automatically once the check passes"],
            ]} />
            <p><C>GET /forms/{"{id}"}</C> returns each item with its value, query flag and audit count, plus <C>context_values</C> (for example the ICF date) so a client can show Age live while the user types.</p>
          </Section>

          <Section id="queries" icon={<MessageSquareWarning className="size-5" />} eyebrow="Data cleaning" title="6 · Query workflow">
            <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-4 ring-1 ring-line">
              {[["OPEN", "bg-amber-400 text-amber-950", "raised"], ["RESPONDED", "bg-emerald-500 text-white", "CRC answers"], ["CLOSED", "bg-sky-500 text-white", "DM accepts"]].map(([s, c, l], i) => (
                <span key={s} className="flex items-center gap-2">
                  {i > 0 && <ArrowRight className="size-4 text-slate-300" />}
                  <span className={clsx("rounded-full px-3 py-1 text-[12px] font-bold shadow-soft", c)}>{s}</span>
                  <span className="text-[12px] text-slate-500">{l}</span>
                </span>
              ))}
              <span className="ml-2 text-[12px] text-slate-500">· not acceptable → <span className="rounded-full bg-orange-500 px-2 py-0.5 text-[11px] font-bold text-white">REOPENED</span> → responded again</span>
            </div>
            <CodeBlock code={`# Site responds
curl -X POST ${S}/queries/{query_id}/action -d '{"action": "RESPOND", "text": "As per source document, data is not available"}' ...
# Data manager closes or re-queries
curl -X POST ${S}/queries/{query_id}/action -d '{"action": "CLOSE", "text": "Response accepted"}' ...
curl -X POST ${S}/queries/{query_id}/action -d '{"action": "REQUERY", "text": "Please attach the lab report"}' ...`} />
          </Section>

          <Section id="review" icon={<ShieldCheck className="size-5" />} eyebrow="Sign-off" title="7 · Review, sign and lock">
            <p>The review steps are configurable per study (<C>PUT /workflow</C>): SDV, PI signature and freeze can each be switched on or off. Lock is always last. One call can act on many forms:</p>
            <CodeBlock code={`curl -X POST ${S}/review -d '{"form_instance_ids": [41, 42], "action": "SDV"}' ...            # CRA
curl -X POST ${S}/review -d '{"form_instance_ids": [41, 42], "action": "SIGN", "password": "…"}' ...  # PI e-signature
curl -X POST ${S}/review -d '{"form_instance_ids": [41], "action": "FREEZE"}' ...                 # DM
curl -X POST ${S}/review -d '{"form_instance_ids": [41], "action": "LOCK", "password": "…"}' ...      # DM e-signature`} />
            <Callout>Changing data after SDV or signature resets the form to Submitted. The change is audited, and SDV and signature must be repeated.</Callout>
          </Section>

          <Section id="exports" icon={<Database className="size-5" />} eyebrow="Inspection readiness" title="8 · Audit trail and exports">
            <CodeBlock code={`curl "${S}/audit?entity_type=form_instance&entity_id=41" ...   # who changed what, when and why
curl ${S}/exports/audit.csv  -o audit_trail.csv ...
curl ${S}/exports/data.csv   -o clinical_data.csv ...           # long format, one row per item value
curl ${S}/exports/queries.csv -o queries.csv ...`} />
          </Section>

          <Section id="fields" icon={<ListChecks className="size-5" />} eyebrow="Reference" title="Item properties">
            <Tbl head={["Property", "Values", "Effect"]} rows={[
              [<C>item_type</C>, "TEXT, TEXTAREA, NUMBER, DATE, PARTIAL_DATE, TIME, SELECT, RADIO, CHECKBOX, YESNO, HEADER", "Input control: calendar for DATE, 24-hour picker for TIME, value list for choices"],
              [<><C>size</C> / <C>decimals</C></>, "integers", "Maximum characters or digits / digits after the decimal point"],
              [<C>mandatory</C>, "true / false", "Missing-data query on save; blocks submit until answered"],
              [<C>derived_formula</C>, <><C>AGE_TODAY:&lt;DOB&gt;</C> · <C>AGE:&lt;DOB&gt;,&lt;ICF date&gt;</C> · <C>AGE_FROM:&lt;DOB&gt;</C> · <C>BMI:&lt;wt&gt;,&lt;ht&gt;</C></>, "Read-only, calculated by the server; columns may be on other forms of the subject"],
              [<C>autofill</C>, "VISIT_DATE, TODAY, SCREENING_NUMBER, SUBJECT_INITIALS, KIT_NUMBER, GENDER", "Default value proposed on an empty form, stored when the user saves"],
              [<C>visible_if</C>, <C>{'{"field": "VSPERF", "equals": "N"}'}</C>, "Skip logic: hidden items are cleared and never mandatory"],
              [<C>deviation_if</C>, "an option code, e.g. N", "Files a protocol deviation and raises a query when answered"],
              [<><C>min_value</C> / <C>max_value</C></>, "numbers", "Soft range: raises a query, never blocks entry"],
            ]} />
          </Section>

          <Section id="errors" icon={<TriangleAlert className="size-5" />} eyebrow="Reference" title="Errors">
            <Tbl head={["Status", "Meaning", "Example"]} rows={[
              [<C>400</C>, "Business rule not met", "Reason for change missing; a CRC without a site"],
              [<C>401</C>, "Not signed in or session expired", "Sign in again"],
              [<C>403</C>, "Your role or site does not allow this", "CRC opening another site's subject"],
              [<C>404</C>, "Not found in this study", "Wrong study_id for a form"],
              [<C>409</C>, "Conflicts with the current state", "Form locked; CRC already at another site; study not in DESIGN"],
              [<C>422</C>, "Validation failed — field-level details", <C>{'{"detail": {"message": "…", "errors": {"DMGDOB": "…"}}}'}</C>],
            ]} />
          </Section>

          <Section id="reference" icon={<Code2 className="size-5" />} eyebrow="All endpoints" title="Endpoint reference">
            <p>Every endpoint, grouped by module. <b>Try it</b> sends the request with your current session and permissions, so be careful in production studies.</p>
            <Reference studyId={studyId} />
          </Section>

          <div className="flex items-center gap-2 rounded-2xl bg-gradient-to-r from-violet-50 to-sky-50 px-5 py-4 text-[13px] text-slate-700 ring-1 ring-violet-100">
            <Sparkles className="size-4 text-violet-600" /> AI features (CRF drafting, AI-assisted entry) use Groq when <C>GROQ_API_KEY</C> is set in <C>backend/.env</C>, and fall back to the built-in rule engines otherwise. AI proposals are never saved without a person reviewing them.
          </div>
        </div>
      </div>
    </div>
  );
}
