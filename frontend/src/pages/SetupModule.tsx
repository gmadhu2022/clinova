import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { ChevronRight, FileSignature, Plus, Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ESignModal } from "../components/ESign";
import { Button, Empty, Field, Modal, Spinner, StatusPill, Toggle } from "../components/ui";
import { api, errMsg } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fmtDate, fmtDateTime, titleCase } from "../lib/format";
import type { FormDefRow, Site } from "../lib/types";
import { CrfSetup } from "./CrfSetup";
import { Checks, Lovs, Schedule } from "./Designer";
import { Arms, KitDefs, Kits, Randomization } from "./Iwrs";
import { CreateStudy, Docs, Info, Sites, Team } from "./StudySetup";

const SECTIONS: { id: string; label: string }[] = [
  { id: "study", label: "Study Setup" },
  { id: "docs", label: "Study Documents" },
  { id: "arm", label: "Study Arm" },
  { id: "kitdef", label: "Kit Definition" },
  { id: "kitgen", label: "Kit Generate" },
  { id: "rand", label: "Randomization" },
  { id: "sites", label: "Enrolled Sites" },
  { id: "team", label: "Study Team" },
  { id: "delegation", label: "Delegation Log" },
  { id: "schedule", label: "Study Schedule" },
  { id: "crf", label: "CRF Setup" },
  { id: "lov", label: "Value Lists (LOV)" },
  { id: "checks", label: "Edit Checks" },
  { id: "query", label: "Query Setup" },
  { id: "lab", label: "Lab Pages Declaration" },
  { id: "crfstatus", label: "CRF Status" },
  { id: "workflow", label: "Dynamic Workflow Study Wise" },
];

export default function SetupModule() {
  const { study, studyId, can, me } = useAuth();
  const [params, setParams] = useSearchParams();
  const sec = params.get("s") ?? "study";
  const [creating, setCreating] = useState(false);
  const editable = can("design.edit") && study?.status === "DESIGN";
  // Post-production change: CRF pages, items, value lists and edit checks stay editable in UAT / Production (audited);
  // the visit schedule only changes in the design environment.
  const postProd = can("design.edit") && (study?.status === "UAT" || study?.status === "LIVE");
  const label = SECTIONS.find((s) => s.id === sec)?.label ?? "Study Setup";
  const formId = sec === "crf" ? Number(params.get("form")) || null : null;
  const view = params.get("view");
  const { data: openForm } = useQuery({
    queryKey: ["form-def", studyId, formId],
    queryFn: () => api.get<FormDefRow>(`/studies/${studyId}/design/forms/${formId}`),
    enabled: !!formId && !!studyId,
  });
  const crumbs: { label: string; go?: () => void }[] = [{ label, go: () => setParams({ s: sec }) }];
  if (formId) {
    crumbs.push({ label: `Field Declaration${openForm ? ` (${openForm.name})` : ""}`, go: () => setParams({ s: "crf", form: String(formId) }) });
    if (view === "design") crumbs.push({ label: "CRF Design" });
  }
  const body: Record<string, ReactNode> = {
    study: study && <Info study={study} />,
    docs: <Docs />,
    arm: <Arms />,
    kitdef: <KitDefs />,
    kitgen: <><Inward /><div className="h-5" /><Kits /></>,
    rand: <Randomization />,
    sites: <Sites />,
    team: <Team />,
    delegation: <Delegation />,
    schedule: <Schedule editable={editable} />,
    crf: <CrfSetup editable={editable || postProd} live={postProd} />,
    lov: <Lovs editable={editable || postProd} />,
    checks: <Checks editable={editable || postProd} />,
    query: <QuerySetup />,
    lab: <LabPages />,
    crfstatus: <CrfStatus />,
    workflow: <Workflow />,
  };
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-[14px] text-slate-500">
          <button className="font-medium text-navy-800 hover:underline" onClick={() => setParams({ s: "study" })}>{study?.code}: Study Setup</button>
          {crumbs.map((c, n) => (
            <span key={c.label} className="flex items-center gap-1.5">
              <ChevronRight className="size-4" />
              {c.go && n < crumbs.length - 1 ? (
                <button className="font-medium text-navy-700 hover:underline" onClick={c.go}>{c.label}</button>
              ) : (
                <span className="text-ink">{c.label}</span>
              )}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {study && <StatusPill status={study.status} label={study.status === "DESIGN" ? "Design — editable" : `${study.status === "LIVE" ? "Production" : study.status} — ${postProd ? "post-production changes audited" : "CRF design read-only"}`} />}
          {me?.is_superuser && <Button size="sm" variant="gradient" icon={<Plus className="size-3.5" />} onClick={() => setCreating(true)}>New study</Button>}
        </div>
      </div>
      <div className="grid gap-5 lg:grid-cols-[210px_1fr]">
        <nav className="h-fit rounded-3xl bg-white p-3 shadow-soft ring-1 ring-line/70 lg:sticky lg:top-24">
          <div className="space-y-1.5">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                onClick={() => setParams({ s: s.id })}
                className={clsx(
                  "w-full rounded-xl px-3 py-2.5 text-center text-[13.5px] font-semibold transition ring-1",
                  sec === s.id ? "bg-navy-800 text-white ring-navy-800 shadow-lift" : "bg-gradient-to-b from-white to-slate-50 text-navy-700 ring-line hover:from-slate-50 hover:to-slate-100",
                )}
              >
                {s.label}
              </button>
            ))}
          </div>
        </nav>
        <div className="min-w-0 fade" key={sec}>{body[sec]}</div>
      </div>
      {creating && <CreateStudy onClose={() => setCreating(false)} />}
      {!can && null}
    </div>
  );
}

// ------------------------------------------------------------------ Inward details (Kit Generate page)
interface InwardRow { id: number; kit_type: string; batch_number: string; quantity: number; manufacturer: string | null; manufactured_on: string | null; expiry_on: string | null; received_on: string; remarks: string | null }

function Inward() {
  const { studyId, can } = useAuth();
  const qc = useQueryClient();
  const { data = [], isLoading } = useQuery({ queryKey: ["inward", studyId], queryFn: () => api.get<InwardRow[]>(`/studies/${studyId}/inward`) });
  const { data: types = [] } = useQuery({ queryKey: ["kit-types", studyId], queryFn: () => api.get<{ id: number; name: string; description: string }[]>(`/studies/${studyId}/kit-types`) });
  const [f, setF] = useState<null | { kit_type_id: number; batch_number: string; quantity: number; manufacturer: string; manufactured_on: string; expiry_on: string; received_on: string; remarks: string }>(null);
  const m = useMutation({
    mutationFn: () => api.post(`/studies/${studyId}/inward`, { ...f, manufacturer: f!.manufacturer || null, manufactured_on: f!.manufactured_on || null, expiry_on: f!.expiry_on || null, remarks: f!.remarks || null }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["inward"] }); setF(null); toast.success("Inward entry recorded"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <div className="panel">
      <div className="flex items-center justify-between border-b border-line bg-mist/60 px-5 py-3">
        <div className="text-[14px] font-semibold">Inward Details</div>
        {can("iwrs.manage") && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setF({ kit_type_id: types[0]?.id ?? 0, batch_number: "", quantity: 20, manufacturer: "", manufactured_on: "", expiry_on: "", received_on: new Date().toISOString().slice(0, 10), remarks: "" })}>Create</Button>}
      </div>
      {isLoading ? <Spinner /> : !data.length ? <Empty title="No data found." text="Record investigational product received from the manufacturer before generating kits." /> : (
        <table className="w-full">
          <thead className="bg-mist/40"><tr><th className="th">Kit</th><th className="th">Batch</th><th className="th">Qty</th><th className="th">Manufacturer</th><th className="th">Mfg.</th><th className="th">Expiry</th><th className="th">Received</th><th className="th">Remarks</th></tr></thead>
          <tbody>{data.map((r) => <tr key={r.id} className="border-t border-line/70"><td className="td">{r.kit_type}</td><td className="td font-mono text-[12.5px]">{r.batch_number}</td><td className="td">{r.quantity}</td><td className="td text-[13px]">{r.manufacturer}</td><td className="td text-[12.5px]">{fmtDate(r.manufactured_on)}</td><td className="td text-[12.5px]">{fmtDate(r.expiry_on)}</td><td className="td text-[12.5px]">{fmtDate(r.received_on)}</td><td className="td text-[12.5px] text-slate-500">{r.remarks}</td></tr>)}</tbody>
        </table>
      )}
      {f && (
        <Modal open onClose={() => setF(null)} title="Inward entry" footer={<><Button variant="secondary" onClick={() => setF(null)}>Cancel</Button><Button loading={m.isPending} disabled={!f.batch_number || !f.kit_type_id} onClick={() => m.mutate()}>Save</Button></>}>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Kit" required className="col-span-2"><select className="input" value={f.kit_type_id} onChange={(e) => setF({ ...f, kit_type_id: Number(e.target.value) })}>{types.map((t) => <option key={t.id} value={t.id}>{t.name} {t.description}</option>)}</select></Field>
            <Field label="Batch number" required><input className="input font-mono" value={f.batch_number} onChange={(e) => setF({ ...f, batch_number: e.target.value })} /></Field>
            <Field label="Quantity" required><input type="number" className="input" value={f.quantity} onChange={(e) => setF({ ...f, quantity: Number(e.target.value) })} /></Field>
            <Field label="Manufacturer" className="col-span-2"><input className="input" value={f.manufacturer} onChange={(e) => setF({ ...f, manufacturer: e.target.value })} /></Field>
            <Field label="Manufactured on"><input type="date" className="input" value={f.manufactured_on} onChange={(e) => setF({ ...f, manufactured_on: e.target.value })} /></Field>
            <Field label="Expiry"><input type="date" className="input" value={f.expiry_on} onChange={(e) => setF({ ...f, expiry_on: e.target.value })} /></Field>
            <Field label="Received on" required><input type="date" className="input" value={f.received_on} onChange={(e) => setF({ ...f, received_on: e.target.value })} /></Field>
            <Field label="Remarks"><input className="input" value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} placeholder="Temperature, CoA…" /></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Delegation log
interface DelRow { member_id: number; name: string; email: string; phone: string | null; role: string; site: string; tasks: string[]; start: string | null; signed_at: string | null; signed_by: string | null; is_active: boolean }

function Delegation() {
  const { studyId, can, study } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["delegation", studyId], queryFn: () => api.get<{ tasks: string[]; rows: DelRow[] }>(`/studies/${studyId}/delegation`) });
  const [edit, setEdit] = useState<DelRow | null>(null);
  const [sign, setSign] = useState<DelRow | null>(null);
  const isPI = study?.my_roles.includes("INVESTIGATOR");
  const canEdit = can("team.manage") || isPI;
  const save = useMutation({
    mutationFn: () => api.put(`/studies/${studyId}/delegation/${edit!.member_id}`, { delegated_tasks: edit!.tasks, delegation_start: edit!.start }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["delegation"] }); setEdit(null); toast.success("Delegation updated — PI signature required"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <div className="panel">
      <div className="border-b border-line bg-mist/60 px-5 py-3">
        <div className="text-[14px] font-semibold">Delegation of duties log</div>
        <div className="text-[12.5px] text-slate-500">Tasks the principal investigator delegates to site staff. Every change needs a fresh PI e-signature.</div>
      </div>
      {isLoading || !data ? <Spinner /> : (
        <table className="w-full">
          <thead className="bg-mist/40"><tr><th className="th">Staff</th><th className="th">Role · site</th><th className="th">Delegated tasks</th><th className="th">From</th><th className="th">PI authorisation</th><th className="th" /></tr></thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.member_id} className="border-t border-line/70 align-top">
                <td className="td"><div className="font-medium">{r.name}</div><div className="text-[12px] text-slate-500">{r.email}{r.phone ? ` · ${r.phone}` : ""}</div></td>
                <td className="td text-[12.5px]">{r.role}<div className="text-slate-500">{r.site}</div></td>
                <td className="td"><div className="flex max-w-md flex-wrap gap-1">{r.tasks.length ? r.tasks.map((t) => <span key={t} className="rounded-full bg-mist px-2 py-0.5 text-[11.5px]">{t}</span>) : <span className="text-[12px] text-slate-400">none</span>}</div></td>
                <td className="td text-[12.5px]">{fmtDate(r.start)}</td>
                <td className="td text-[12.5px]">{r.signed_at ? <span className="text-emerald-800">Signed by {r.signed_by}<div className="text-slate-500">{fmtDateTime(r.signed_at)}</div></span> : <StatusPill status="PENDING" label="Awaiting PI" />}</td>
                <td className="td whitespace-nowrap text-right">
                  {canEdit && <Button size="sm" variant="ghost" onClick={() => setEdit(r)}>Edit</Button>}
                  {isPI && !r.signed_at && r.tasks.length > 0 && <Button size="sm" variant="secondary" icon={<FileSignature className="size-3.5" />} onClick={() => setSign(r)}>Sign</Button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {edit && data && (
        <Modal open onClose={() => setEdit(null)} title={`Delegate duties · ${edit.name}`} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
          <div className="grid gap-2 sm:grid-cols-2">
            {data.tasks.map((t) => (
              <label key={t} className="flex items-center gap-2 rounded-xl bg-mist px-3 py-2 text-[13px]">
                <input type="checkbox" className="size-4 accent-navy-800" checked={edit.tasks.includes(t)} onChange={(e) => setEdit({ ...edit, tasks: e.target.checked ? [...edit.tasks, t] : edit.tasks.filter((x) => x !== t) })} />
                {t}
              </label>
            ))}
          </div>
          <Field label="Delegation start" className="mt-4"><input type="date" className="input" value={edit.start ?? ""} onChange={(e) => setEdit({ ...edit, start: e.target.value })} /></Field>
        </Modal>
      )}
      <ESignModal
        open={!!sign}
        onClose={() => setSign(null)}
        title="Authorise delegation"
        meaning={`I delegate the listed duties to ${sign?.name} and confirm they are qualified and trained`}
        onSign={async (password) => {
          await api.post(`/studies/${studyId}/delegation/${sign!.member_id}/sign`, { password });
          qc.invalidateQueries({ queryKey: ["delegation"] });
          toast.success("Delegation signed");
        }}
      />
    </div>
  );
}

// ------------------------------------------------------------------ Query setup
function QuerySetup() {
  const { studyId, can } = useAuth();
  const qc = useQueryClient();
  const { data = [], isLoading } = useQuery({ queryKey: ["query-templates", studyId], queryFn: () => api.get<{ id: number; category: string; text: string; is_active: boolean }[]>(`/studies/${studyId}/query-templates`) });
  const [f, setF] = useState<{ id?: number; category: string; text: string; is_active: boolean } | null>(null);
  const m = useMutation({
    mutationFn: () => (f!.id ? api.put(`/studies/${studyId}/query-templates/${f!.id}`, f) : api.post(`/studies/${studyId}/query-templates`, f)),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["query-templates"] }); setF(null); toast.success("Query text saved"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <div className="panel">
      <div className="flex items-center justify-between border-b border-line bg-mist/60 px-5 py-3">
        <div><div className="text-[14px] font-semibold">Query Setup</div><div className="text-[12.5px] text-slate-500">Standard query texts offered to monitors and data managers when they raise a manual query. Automatic queries come from edit checks.</div></div>
        {can("study.setup") && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setF({ category: "GENERAL", text: "", is_active: true })}>Create</Button>}
      </div>
      {isLoading ? <Spinner /> : (
        <table className="w-full">
          <thead className="bg-mist/40"><tr><th className="th">Category</th><th className="th">Query text</th><th className="th">Status</th><th className="th" /></tr></thead>
          <tbody>{data.map((t) => <tr key={t.id} className="border-t border-line/70"><td className="td text-[12.5px] font-semibold">{titleCase(t.category)}</td><td className="td text-[13.5px]">{t.text}</td><td className="td"><StatusPill status={t.is_active ? "ACTIVE" : "CANCELLED"} label={t.is_active ? "Active" : "Inactive"} /></td><td className="td text-right">{can("study.setup") && <Button size="sm" variant="ghost" onClick={() => setF(t)}>Edit</Button>}</td></tr>)}</tbody>
        </table>
      )}
      {f && (
        <Modal open onClose={() => setF(null)} title={f.id ? "Edit query text" : "New query text"} footer={<><Button variant="secondary" onClick={() => setF(null)}>Cancel</Button><Button loading={m.isPending} disabled={f.text.length < 5} onClick={() => m.mutate()}>Save</Button></>}>
          <div className="grid gap-4">
            <Field label="Category"><select className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{["MISSING", "INCONSISTENT", "SOURCE", "RANGE", "GENERAL"].map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}</select></Field>
            <Field label="Query text" required><textarea className="input min-h-24" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></Field>
            <Toggle checked={f.is_active} onChange={(v) => setF({ ...f, is_active: v })} label="Active" />
          </div>
        </Modal>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Lab pages declaration
interface LabRow { id: number; field_id: number; field: string; label: string; site: string; sex: string; low: number | null; high: number | null; unit: string | null; lab_name: string | null }

function LabPages() {
  const { studyId, can } = useAuth();
  const qc = useQueryClient();
  const { data = [], isLoading } = useQuery({ queryKey: ["lab-ranges", studyId], queryFn: () => api.get<LabRow[]>(`/studies/${studyId}/lab-ranges`) });
  const { data: forms = [] } = useQuery({ queryKey: ["forms", studyId], queryFn: () => api.get<FormDefRow[]>(`/studies/${studyId}/design/forms`) });
  const { data: sites = [] } = useQuery({ queryKey: ["sites", studyId], queryFn: () => api.get<Site[]>(`/studies/${studyId}/sites`) });
  const [formId, setFormId] = useState<number | null>(null);
  const { data: formDef } = useQuery({ queryKey: ["form-def", studyId, formId], queryFn: () => api.get<FormDefRow>(`/studies/${studyId}/design/forms/${formId}`), enabled: !!formId });
  const [f, setF] = useState<null | { field_id: number; site_id: string; sex: string; low: string; high: string; unit: string; lab_name: string }>(null);
  useEffect(() => {
    if (!formId && forms.length) setFormId((forms.find((x) => x.short_name === "LB") ?? forms[0]).id);
  }, [forms, formId]);
  const m = useMutation({
    mutationFn: () => api.post(`/studies/${studyId}/lab-ranges`, { field_id: f!.field_id, site_id: f!.site_id ? Number(f!.site_id) : null, sex: f!.sex, low: f!.low === "" ? null : Number(f!.low), high: f!.high === "" ? null : Number(f!.high), unit: f!.unit || null, lab_name: f!.lab_name || null }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["lab-ranges"] }); setF(null); toast.success("Normal range declared"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const del = useMutation({ mutationFn: (id: number) => api.del(`/studies/${studyId}/lab-ranges/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ["lab-ranges"] }) });
  const numeric = formDef?.fields?.filter((x) => x.item_type === "NUMBER") ?? [];
  return (
    <div className="panel">
      <div className="flex items-center justify-between border-b border-line bg-mist/60 px-5 py-3">
        <div><div className="text-[14px] font-semibold">Lab Pages Declaration</div><div className="text-[12.5px] text-slate-500">Site- and sex-specific laboratory normal ranges. Values outside the range raise a query automatically on submit.</div></div>
        {can("study.setup") && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setF({ field_id: numeric[0]?.id ?? 0, site_id: "", sex: "ALL", low: "", high: "", unit: numeric[0]?.unit ?? "", lab_name: "" })}>Declare range</Button>}
      </div>
      {isLoading ? <Spinner /> : !data.length ? <Empty title="No lab ranges declared" /> : (
        <table className="w-full">
          <thead className="bg-mist/40"><tr><th className="th">Test</th><th className="th">Site</th><th className="th">Sex</th><th className="th">Low</th><th className="th">High</th><th className="th">Unit</th><th className="th">Laboratory</th><th className="th" /></tr></thead>
          <tbody>{data.map((r) => <tr key={r.id} className="border-t border-line/70"><td className="td"><div className="font-medium">{r.label}</div><div className="font-mono text-[11px] text-slate-400">{r.field}</div></td><td className="td text-[13px]">{r.site}</td><td className="td">{r.sex}</td><td className="td">{r.low ?? "—"}</td><td className="td">{r.high ?? "—"}</td><td className="td text-[13px]">{r.unit}</td><td className="td text-[13px]">{r.lab_name ?? "—"}</td><td className="td text-right">{can("study.setup") && <button className="rounded p-1 text-slate-400 hover:text-critical" onClick={() => del.mutate(r.id)} aria-label="Delete"><Trash2 className="size-4" /></button>}</td></tr>)}</tbody>
        </table>
      )}
      {f && (
        <Modal open onClose={() => setF(null)} title="Declare normal range" footer={<><Button variant="secondary" onClick={() => setF(null)}>Cancel</Button><Button loading={m.isPending} disabled={!f.field_id} onClick={() => m.mutate()}>Save</Button></>}>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Lab page (CRF)"><select className="input" value={formId ?? ""} onChange={(e) => setFormId(Number(e.target.value))}>{forms.map((x) => <option key={x.id} value={x.id}>{x.short_name} — {x.name}</option>)}</select></Field>
            <Field label="Test" required><select className="input" value={f.field_id} onChange={(e) => setF({ ...f, field_id: Number(e.target.value), unit: numeric.find((x) => x.id === Number(e.target.value))?.unit ?? f.unit })}><option value={0}>Select</option>{numeric.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></Field>
            <Field label="Site"><select className="input" value={f.site_id} onChange={(e) => setF({ ...f, site_id: e.target.value })}><option value="">All sites</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.site_number} - {s.name}</option>)}</select></Field>
            <Field label="Sex"><select className="input" value={f.sex} onChange={(e) => setF({ ...f, sex: e.target.value })}><option value="ALL">All</option><option value="M">Male</option><option value="F">Female</option></select></Field>
            <Field label="Low"><input type="number" className="input" value={f.low} onChange={(e) => setF({ ...f, low: e.target.value })} /></Field>
            <Field label="High"><input type="number" className="input" value={f.high} onChange={(e) => setF({ ...f, high: e.target.value })} /></Field>
            <Field label="Unit"><input className="input" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} /></Field>
            <Field label="Laboratory"><input className="input" value={f.lab_name} onChange={(e) => setF({ ...f, lab_name: e.target.value })} /></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ CRF status
function CrfStatus() {
  const { studyId } = useAuth();
  const { data = [], isLoading } = useQuery({ queryKey: ["crf-status", studyId], queryFn: () => api.get<{ id: number; name: string; short_name: string; design_status: string; version: number; fields: number; mandatory: number; visits: string[]; instances: Record<string, number>; total: number }[]>(`/studies/${studyId}/design/crf-status`) });
  const cols = ["NOT_STARTED", "INCOMPLETE", "SUBMITTED", "SDV", "SIGNED", "FROZEN", "LOCKED"];
  return (
    <div className="panel">
      <div className="border-b border-line bg-mist/60 px-5 py-3"><div className="text-[14px] font-semibold">CRF Status</div><div className="text-[12.5px] text-slate-500">Design status of every CRF and how many subject pages sit in each workflow state.</div></div>
      {isLoading ? <Spinner /> : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-mist/40"><tr><th className="th">CRF</th><th className="th">Designed</th><th className="th">Items</th><th className="th">Visits</th>{cols.map((c) => <th key={c} className="th text-center">{titleCase(c)}</th>)}<th className="th text-center">Total</th></tr></thead>
            <tbody>{data.map((r) => (
              <tr key={r.id} className="border-t border-line/70">
                <td className="td"><div className="font-medium">{r.name}</div><div className="font-mono text-[11px] text-slate-400">{r.short_name} · v{r.version}</div></td>
                <td className="td"><StatusPill status={r.design_status} label={r.design_status === "APPROVED" ? "Yes" : "No"} /></td>
                <td className="td text-[12.5px]">{r.fields} ({r.mandatory} mand.)</td>
                <td className="td text-[12px] text-slate-500">{r.visits.join(", ") || "—"}</td>
                {cols.map((c) => <td key={c} className={clsx("td text-center tabular-nums", r.instances[c] ? "font-semibold" : "text-slate-300")}>{r.instances[c] ?? 0}</td>)}
                <td className="td text-center font-semibold">{r.total}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Dynamic workflow
function Workflow() {
  const { studyId, can } = useAuth();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["workflow", studyId], queryFn: () => api.get<{ sdv: boolean; pi_sign: boolean; freeze: boolean }>(`/studies/${studyId}/workflow`) });
  const [wf, setWf] = useState({ sdv: true, pi_sign: true, freeze: true });
  const [reason, setReason] = useState("");
  useEffect(() => data && setWf(data), [data]);
  const m = useMutation({
    mutationFn: () => api.put(`/studies/${studyId}/workflow`, { ...wf, reason }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["workflow"] }); qc.invalidateQueries({ queryKey: ["form"] }); setReason(""); toast.success("Workflow updated"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const steps: { k: "" | "sdv" | "pi_sign" | "freeze"; label: string; sub: string; fixed?: boolean }[] = [
    { k: "", label: "Data submitted", sub: "Site (CRC) submits the CRF", fixed: true },
    { k: "sdv", label: "Source data verification", sub: "Monitor (CRA) verifies against source" },
    { k: "pi_sign", label: "PI sign-off", sub: "Investigator e-signature" },
    { k: "freeze", label: "Freeze", sub: "Data manager freezes the page" },
    { k: "", label: "Lock", sub: "Data manager e-signs the lock", fixed: true },
  ];
  const editable = can("study.setup");
  return (
    <div className="panel">
      <div className="border-b border-line bg-mist/60 px-5 py-3"><div className="text-[14px] font-semibold">Dynamic Workflow Study Wise</div><div className="text-[12.5px] text-slate-500">Choose which review steps this study requires between submission and lock. The change applies to all pages not yet locked and is audited.</div></div>
      <div className="flex flex-wrap items-stretch gap-2 p-6">
        {steps.map((s, i) => {
          const on = s.fixed || wf[s.k as keyof typeof wf];
          return (
            <div key={i} className="flex items-center gap-2">
              <div className={clsx("w-48 rounded-2xl p-4 ring-1 transition", on ? "bg-white ring-navy-700 shadow-soft" : "bg-mist ring-line opacity-60")}>
                <div className="text-[13.5px] font-semibold">{s.label}</div>
                <div className="mt-0.5 text-[12px] text-slate-500">{s.sub}</div>
                {!s.fixed && <div className="mt-3"><Toggle checked={!!on} onChange={(v) => editable && setWf({ ...wf, [s.k]: v })} label={on ? "Required" : "Skipped"} /></div>}
              </div>
              {i < steps.length - 1 && <ChevronRight className="size-5 text-slate-300" />}
            </div>
          );
        })}
      </div>
      {editable && (
        <div className="flex flex-wrap items-end gap-3 border-t border-line px-6 py-4">
          <Field label="Reason for change" required className="min-w-80 flex-1"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Sponsor decision recorded in the data management plan v2" /></Field>
          <Button loading={m.isPending} disabled={reason.length < 3 || JSON.stringify(wf) === JSON.stringify(data)} onClick={() => m.mutate()}>Save workflow</Button>
        </div>
      )}
    </div>
  );
}
