import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { CheckCircle2, CircleDashed, ClipboardList, Database, FlaskConical, Lock, Plus, Rocket, Server, ThumbsDown, ThumbsUp, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ESignModal } from "../components/ESign";
import { Button, Card, CardHeader, Empty, Field, Modal, PageHeader, Spinner, StatusPill } from "../components/ui";
import { api, errMsg } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fmtDateTime } from "../lib/format";

interface Rel {
  id: number; from_status: string; to_status: string; study_version: number; notes: string | null; uat_summary: string | null; status: string;
  required_approvals: number; requested_by: string | null; created_at: string; completed_at: string | null;
  approvals: { user: string; role: string; decision: string; comment: string | null; created_at: string }[];
}
interface Data { status: string; version: number; readiness: { check: string; ok: boolean }[]; releases: Rel[] }

const ENVS = [
  { id: "DESIGN", label: "Database builder", sub: "Design & build", icon: <FlaskConical className="size-5" /> },
  { id: "UAT", label: "UAT", sub: "User acceptance testing", icon: <Database className="size-5" /> },
  { id: "LIVE", label: "Production", sub: "Live data capture", icon: <Server className="size-5" /> },
  { id: "LOCKED", label: "Database lock", sub: "Final, read-only", icon: <Lock className="size-5" /> },
];
const NEXT: Record<string, string[]> = { DESIGN: ["UAT"], UAT: ["LIVE", "DESIGN"], LIVE: ["LOCKED"], LOCKED: ["LIVE"] };

export default function Release() {
  const { studyId, study, can } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["releases", studyId], queryFn: () => api.get<Data>(`/studies/${studyId}/releases`), enabled: !!studyId });
  const [req, setReq] = useState<string | null>(null);
  const [decide, setDecide] = useState<{ r: Rel; d: "APPROVE" | "REJECT" } | null>(null);
  const [comment, setComment] = useState("");
  if (isLoading || !data) return <Spinner />;
  const idx = ENVS.findIndex((e) => e.id === data.status);
  const pending = data.releases.find((r) => r.status === "PENDING");
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["releases"] });
    qc.invalidateQueries({ queryKey: ["study"] });
  };
  return (
    <div>
      <PageHeader eyebrow={study?.code} title="Release management" subtitle="Promote the study build from the database builder to UAT and production. Every promotion needs electronic-signature approval from two people other than the requester; on go-live every team member is e-mailed the URL and their role." />
      <Card className="mb-6 p-6">
        <div className="grid gap-3 md:grid-cols-4">
          {ENVS.map((e, i) => (
            <div key={e.id} className={clsx("relative rounded-3xl p-5 ring-1 transition", i === idx ? "brand-gradient text-white shadow-lift ring-transparent" : i < idx ? "bg-emerald-50 ring-emerald-200" : "bg-mist ring-line")}>
              <div className="flex items-center justify-between">
                {e.icon}
                {i < idx ? <CheckCircle2 className="size-5 text-good" /> : i === idx ? <span className="rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-semibold">CURRENT · v{data.version}</span> : <CircleDashed className="size-5 text-slate-300" />}
              </div>
              <div className="mt-4 text-lg font-semibold">{e.label}</div>
              <div className={clsx("text-[12.5px]", i === idx ? "text-white/80" : "text-slate-500")}>{e.sub}</div>
            </div>
          ))}
        </div>
        {can("release.request") && !pending && (
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            {NEXT[data.status]?.map((t) => (
              <Button key={t} variant={t === "DESIGN" ? "secondary" : "gradient"} icon={<Rocket className="size-4" />} onClick={() => setReq(t)}>
                {t === "DESIGN" ? "Return to design (amendment)" : t === "LOCKED" ? "Request database lock" : `Request release to ${ENVS.find((e) => e.id === t)!.label}`}
              </Button>
            ))}
          </div>
        )}
      </Card>
      <div className="grid gap-6 xl:grid-cols-[360px_1fr]">
        <Card className="h-fit">
          <CardHeader title="Release readiness" subtitle="Checked before every promotion to UAT or production" />
          <ul className="space-y-2 px-6 pb-6">
            {data.readiness.map((c) => (
              <li key={c.check} className="flex items-center gap-2.5 text-sm">
                {c.ok ? <CheckCircle2 className="size-4 text-good" /> : <XCircle className="size-4 text-critical" />}
                <span className={c.ok ? "" : "text-critical"}>{c.check}</span>
              </li>
            ))}
          </ul>
        </Card>
        <div className="space-y-4">
          {!data.releases.length && <Card><Empty icon={<Rocket />} title="No release requests yet" /></Card>}
          {data.releases.map((r) => (
            <Card key={r.id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 font-semibold">
                    #{r.id} · <StatusPill status={r.from_status} /> → <StatusPill status={r.to_status} />
                  </div>
                  <div className="mt-1 text-[12.5px] text-slate-500">Requested by {r.requested_by} · {fmtDateTime(r.created_at)} · build v{r.study_version}</div>
                  {r.notes && <p className="mt-2 text-sm">{r.notes}</p>}
                  {r.uat_summary && <p className="mt-2 rounded-xl bg-mist px-3 py-2 text-[13px]"><b>UAT summary:</b> {r.uat_summary}</p>}
                </div>
                <StatusPill status={r.status} />
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="text-[12px] text-slate-500">Approvals {r.approvals.filter((a) => a.decision === "APPROVE").length}/{r.required_approvals}:</span>
                {r.approvals.map((a, i) => (
                  <span key={i} className={clsx("rounded-full px-3 py-1 text-[12px] ring-1", a.decision === "APPROVE" ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-rose-50 text-rose-800 ring-rose-200")} title={a.comment ?? ""}>
                    {a.decision === "APPROVE" ? "✓" : "✕"} {a.user} · {a.role} · {fmtDateTime(a.created_at)}
                  </span>
                ))}
              </div>
              {r.status === "PENDING" && can("release.approve") && (
                <div className="mt-4 flex justify-end gap-2 border-t border-line pt-4">
                  <Button variant="secondary" icon={<ThumbsDown className="size-4" />} onClick={() => setDecide({ r, d: "REJECT" })}>Reject</Button>
                  <Button icon={<ThumbsUp className="size-4" />} onClick={() => setDecide({ r, d: "APPROVE" })}>Approve & sign</Button>
                </div>
              )}
            </Card>
          ))}
        </div>
      </div>
      {["DESIGN", "UAT"].includes(data.status) || data.releases.some((r) => r.to_status === "LIVE") ? <UatCases status={data.status} /> : null}
      {req && <RequestModal to={req} onClose={() => setReq(null)} onDone={refresh} />}
      <ESignModal
        open={!!decide}
        onClose={() => setDecide(null)}
        title={decide?.d === "APPROVE" ? "Approve release" : "Reject release"}
        meaning={decide ? `${decide.d === "APPROVE" ? "Approval" : "Rejection"} of release ${decide.r.from_status} → ${decide.r.to_status}` : ""}
        extra={<Field label="Comment" className="mb-3"><textarea className="input" value={comment} onChange={(e) => setComment(e.target.value)} /></Field>}
        onSign={async (password) => {
          await api.post(`/studies/${studyId}/releases/${decide!.r.id}/decision`, { decision: decide!.d, password, comment: comment || null });
          setComment("");
          toast.success("Decision signed");
          refresh();
        }}
      />
    </div>
  );
}

function RequestModal({ to, onClose, onDone }: { to: string; onClose: () => void; onDone: () => void }) {
  const { studyId } = useAuth();
  const [notes, setNotes] = useState("");
  const [uat, setUat] = useState("");
  const m = useMutation({
    mutationFn: () => api.post(`/studies/${studyId}/releases`, { to_status: to, notes, uat_summary: uat || null }),
    onSuccess: () => { toast.success("Release requested — approvers have been e-mailed"); onDone(); onClose(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Modal open onClose={onClose} title={`Request release to ${to}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="gradient" loading={m.isPending} onClick={() => m.mutate()} disabled={to === "LIVE" && uat.length < 11}>Submit request</Button></>}>
      <div className="grid gap-4">
        <Field label="Release notes"><textarea className="input min-h-20" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What changed in this build" /></Field>
        {to === "LIVE" && <Field label="UAT summary" required hint="Scripts executed, defects found and resolved, sign-off reference"><textarea className="input min-h-24" value={uat} onChange={(e) => setUat(e.target.value)} /></Field>}
      </div>
    </Modal>
  );
}

interface UatCase { id: number; ref: string; area: string; title: string; steps: string | null; expected: string; actual: string | null; result: "NOT_RUN" | "PASS" | "FAIL"; executed_by: string | null; executed_at: string | null; study_version: number }
const AREAS = ["Subject", "eCRF", "Edit check", "Derivation", "Query", "Deviation", "IWRS", "Roles", "Report", "Other"];

function UatCases({ status }: { status: string }) {
  const { studyId, can } = useAuth();
  const qc = useQueryClient();
  const { data = [] } = useQuery({ queryKey: ["uat-cases", studyId], queryFn: () => api.get<UatCase[]>(`/studies/${studyId}/releases/uat-cases`) });
  const [add, setAdd] = useState(false);
  const [f, setF] = useState({ area: "eCRF", title: "", steps: "", expected: "" });
  const [exec, setExec] = useState<{ c: UatCase; result: "PASS" | "FAIL" } | null>(null);
  const [actual, setActual] = useState("");
  const inv = () => { qc.invalidateQueries({ queryKey: ["uat-cases"] }); qc.invalidateQueries({ queryKey: ["releases"] }); };
  const create = useMutation({
    mutationFn: () => api.post(`/studies/${studyId}/releases/uat-cases`, { ...f, steps: f.steps || null }),
    onSuccess: () => { inv(); setAdd(false); setF({ area: "eCRF", title: "", steps: "", expected: "" }); toast.success("Test case written"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const record = useMutation({
    mutationFn: () => api.post(`/studies/${studyId}/releases/uat-cases/${exec!.c.id}/result`, { result: exec!.result, actual: actual || null }),
    onSuccess: () => { inv(); setExec(null); setActual(""); toast.success("Result recorded in the UAT log"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const passed = data.filter((c) => c.result === "PASS").length;
  const failed = data.filter((c) => c.result === "FAIL").length;
  const pct = data.length ? Math.round((passed / data.length) * 100) : 0;
  const writable = can("release.request") && ["DESIGN", "UAT"].includes(status);
  return (
    <Card className="mt-6 overflow-hidden">
      <CardHeader
        title="UAT test cases"
        subtitle="Written in the database builder, executed in UAT. Go-live needs every test case passed — the log is part of the Database Release documentation."
        icon={<ClipboardList className="size-4" />}
        action={writable && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setAdd(true)}>Write test case</Button>}
      />
      <div className="mx-6 mb-4 flex flex-wrap items-center gap-4 rounded-2xl bg-gradient-to-r from-mist to-white px-5 py-3 ring-1 ring-line">
        <div className="text-2xl font-bold tabular-nums text-navy-900">{pct}%</div>
        <div className="h-2 min-w-40 flex-1 overflow-hidden rounded-full bg-slate-200">
          <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-emerald-600 transition-all" style={{ width: `${pct}%` }} />
        </div>
        <div className="flex gap-3 text-[12.5px]">
          <span className="font-semibold text-emerald-700">{passed} passed</span>
          <span className="font-semibold text-critical">{failed} failed</span>
          <span className="text-slate-500">{data.length - passed - failed} not run</span>
        </div>
      </div>
      {!data.length ? <Empty icon={<ClipboardList />} title="No test cases yet" text="Write test cases for subject creation, derivations, edit checks, the query workflow, IWRS and role access." /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px]">
            <thead className="bg-mist/70"><tr><th className="th w-20">Ref</th><th className="th w-28">Area</th><th className="th">Test case & expected result</th><th className="th w-56">Actual / executed</th><th className="th w-28">Result</th><th className="th w-44" /></tr></thead>
            <tbody>
              {data.map((c) => (
                <tr key={c.id} className="border-t border-line/70 align-top">
                  <td className="td font-mono text-[12px]">{c.ref}</td>
                  <td className="td text-[12.5px]">{c.area}</td>
                  <td className="td">
                    <div className="text-[13.5px] font-medium">{c.title}</div>
                    {c.steps && <div className="text-[12px] text-slate-500">Steps: {c.steps}</div>}
                    <div className="text-[12px] text-slate-600">Expected: {c.expected}</div>
                  </td>
                  <td className="td text-[12px] text-slate-500">{c.actual ?? "—"}{c.executed_at && <div className="text-slate-400">{c.executed_by} · {fmtDateTime(c.executed_at)} · v{c.study_version}</div>}</td>
                  <td className="td"><StatusPill status={c.result === "PASS" ? "APPROVED" : c.result === "FAIL" ? "REJECTED" : "PENDING"} label={c.result === "NOT_RUN" ? "Not run" : c.result === "PASS" ? "Pass" : "Fail"} /></td>
                  <td className="td text-right whitespace-nowrap">
                    {can("release.request") && status === "UAT" && (
                      <>
                        <Button size="sm" variant="ghost" icon={<CheckCircle2 className="size-3.5 text-good" />} onClick={() => setExec({ c, result: "PASS" })}>Pass</Button>
                        <Button size="sm" variant="ghost" icon={<XCircle className="size-3.5 text-critical" />} onClick={() => setExec({ c, result: "FAIL" })}>Fail</Button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={add} onClose={() => setAdd(false)} title="Write UAT test case" footer={<><Button variant="secondary" onClick={() => setAdd(false)}>Cancel</Button><Button loading={create.isPending} disabled={f.title.length < 3 || f.expected.length < 3} onClick={() => create.mutate()}>Save test case</Button></>}>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Area"><select className="input" value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })}>{AREAS.map((a) => <option key={a}>{a}</option>)}</select></Field>
          <Field label="Title" required><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Age is auto-calculated" /></Field>
          <Field label="Steps" className="col-span-2"><textarea className="input" value={f.steps} onChange={(e) => setF({ ...f, steps: e.target.value })} placeholder="Enter ICF date 20-Nov-2026 and date of birth 12-Apr-1961" /></Field>
          <Field label="Expected result" required className="col-span-2"><textarea className="input" value={f.expected} onChange={(e) => setF({ ...f, expected: e.target.value })} placeholder="Age shows 65 and cannot be edited" /></Field>
        </div>
      </Modal>
      <Modal open={!!exec} onClose={() => setExec(null)} title={`${exec?.result === "PASS" ? "Pass" : "Fail"} · ${exec?.c.ref}`} subtitle={exec?.c.title} footer={<><Button variant="secondary" onClick={() => setExec(null)}>Cancel</Button><Button variant={exec?.result === "FAIL" ? "danger" : "primary"} loading={record.isPending} disabled={exec?.result === "FAIL" && actual.trim().length < 3} onClick={() => record.mutate()}>Record result</Button></>}>
        <Field label="Actual result" required={exec?.result === "FAIL"} hint="Recorded in the audit trail with your name and the build version">
          <textarea className="input min-h-24" value={actual} onChange={(e) => setActual(e.target.value)} placeholder={exec?.result === "PASS" ? "As expected" : "Describe the defect"} />
        </Field>
      </Modal>
    </Card>
  );
}
