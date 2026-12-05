import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { ArrowLeft, CalendarDays, CheckCircle2, Copy, Eye, History, LayoutTemplate, Pencil, Plus, RotateCcw, Save, Search, Settings2, Sparkles, Trash2, Upload, Wand2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { FieldInput, deriveValue, describeFormula, isVisible } from "../components/FieldInput";
import { Button, Drawer, Empty, Modal, Spinner, StatusPill, Toggle } from "../components/ui";
import { api, errMsg } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fmtDateTime, titleCase } from "../lib/format";
import type { AuditRow, CodeList, FieldDef, FormDefRow } from "../lib/types";
import { CreateForm, FieldEditor } from "./Designer";

const TYPES = ["TEXT", "TEXTAREA", "NUMBER", "DATE", "PARTIAL_DATE", "TIME", "SELECT", "RADIO", "CHECKBOX", "YESNO", "HEADER"];
const AUTOFILL = ["", "SCREENING_NUMBER", "SUBJECT_INITIALS", "VISIT_DATE", "TODAY", "KIT_NUMBER", "GENDER"];
const CRF_TYPE: Record<string, string> = { SIMPLE: "Simple CRF", PARENT: "Visit Parent Page", CHILD: "Visit Child Page", LOG: "Multi Column (log)" };
type Sub = "dynamic" | "static" | "multi" | "dropped";

export function CrfSetup({ editable, live = false }: { editable: boolean; live?: boolean }) {
  const { studyId } = useAuth();
  const qc = useQueryClient();
  const [sub, setSub] = useState<Sub>("dynamic");
  const [q, setQ] = useState("");
  const [params, setParams] = useSearchParams();
  const open = Number(params.get("form")) || null;
  const view = params.get("view");
  const setOpen = (id: number | null, v?: "design") => setParams(id ? { s: "crf", form: String(id), ...(v ? { view: v } : {}) } : { s: "crf" });
  const [create, setCreate] = useState(false);
  const [draft, setDraft] = useState<null | "templates" | "protocol">(null);
  const { data, isLoading } = useQuery({ queryKey: ["forms", studyId], queryFn: () => api.get<FormDefRow[]>(`/studies/${studyId}/design/forms`) });
  const byId = useMemo(() => Object.fromEntries((data ?? []).map((f) => [f.id, f])), [data]);
  const rows = (data ?? []).filter((f) => {
    if (q && !`${f.name} ${f.short_name}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (sub === "dropped") return f.is_dropped;
    if (f.is_dropped) return false;
    if (sub === "multi") return f.form_type === "LOG";
    if (sub === "static") return f.form_type !== "LOG" && !f.visits?.length;
    return f.form_type !== "LOG" && !!f.visits?.length;
  });
  const inv = () => qc.invalidateQueries({ queryKey: ["forms"] });
  const copy = useMutation({ mutationFn: (id: number) => api.post<FormDefRow>(`/studies/${studyId}/design/forms/${id}/copy`), onSuccess: (f) => { inv(); setOpen(f.id); }, onError: (e) => toast.error(errMsg(e)) });
  const drop = useMutation({ mutationFn: (id: number) => api.del(`/studies/${studyId}/design/forms/${id}`), onSuccess: () => { inv(); toast.success("CRF dropped"); }, onError: (e) => toast.error(errMsg(e)) });
  const restore = useMutation({ mutationFn: (id: number) => api.post(`/studies/${studyId}/design/forms/${id}/restore`), onSuccess: () => { inv(); toast.success("CRF restored"); } });

  if (open && view === "design") return <CrfDesign formId={open} forms={(data ?? []).filter((f) => !f.is_dropped)} onSwitch={(id) => setOpen(id, "design")} onBack={() => setOpen(open)} />;
  if (open) return <><LiveNotice live={live} /><FieldDeclaration formId={open} editable={editable} onBack={() => setOpen(null)} onDesign={() => setOpen(open, "design")} /></>;
  return (
    <>
    <LiveNotice live={live} />
    <div className="panel">
      <div className="flex flex-wrap gap-1 border-b border-line bg-mist/60 px-4 pt-3">
        {([["dynamic", "Dynamic Pages CRF Setup"], ["static", "Static Pages CRF Setup"], ["multi", "Multi Column CRF Setup"], ["dropped", "Dropped CRFs"]] as [Sub, string][]).map(([id, l]) => (
          <button key={id} onClick={() => setSub(id)} className={clsx("rounded-t-xl px-4 py-2 text-[13px] font-medium", sub === id ? "bg-white text-navy-900 ring-1 ring-line ring-b-0" : "text-slate-600 hover:text-ink")}>
            {l}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
        <div className="text-[14px] font-semibold">{{ dynamic: "Dynamic Pages CRF Setup", static: "Static Pages CRF Setup", multi: "Multi Column CRF Setup", dropped: "Dropped CRFs" }[sub]}</div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
            <input className="input h-9 w-64 py-1 pl-9" placeholder="Search: all text columns" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {editable && !live && sub !== "dropped" && (
            <>
              <Button size="sm" variant="secondary" icon={<LayoutTemplate className="size-3.5 text-navy-700" />} onClick={() => setDraft("templates")}>Template library</Button>
              <Button size="sm" variant="secondary" icon={<Sparkles className="size-3.5 text-violet-600" />} onClick={() => setDraft("protocol")}>Generate from protocol (AI)</Button>
              <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setCreate(true)}>Add CRF</Button>
            </>
          )}
        </div>
      </div>
      {isLoading ? <Spinner /> : !rows.length ? <Empty title="No CRFs in this list" /> : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-mist/70">
              <tr>
                <th className="th w-[190px]">Open</th>
                <th className="th">CRF Name</th>
                <th className="th">CRF Short Name</th>
                <th className="th">Display Short</th>
                <th className="th">Visit Names</th>
                <th className="th">Designed</th>
                <th className="th">CRF Type</th>
                <th className="th">Parent Page</th>
                <th className="th">Parent Page Condition</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => (
                <tr key={f.id} className="border-t border-line/70 hover:bg-mist/50">
                  <td className="td whitespace-nowrap">
                    {!f.is_dropped && (
                      <span className="inline-flex gap-1.5">
                        <button onClick={() => setOpen(f.id)} aria-label="Edit" title="Field Declaration: items, LOVs, derivations" className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-[12px] font-semibold text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100"><Pencil className="size-3.5" />Fields</button>
                        <button onClick={() => setOpen(f.id, "design")} title="CRF Design: preview the form as site staff see it" className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2 py-1 text-[12px] font-semibold text-navy-800 ring-1 ring-sky-200 hover:bg-sky-100"><Eye className="size-3.5" />Design</button>
                      </span>
                    )}
                  </td>
                  <td className="td text-[13px] font-medium uppercase">
                    {f.is_dropped ? f.name : <button className="text-left font-medium text-navy-800 uppercase hover:underline" onClick={() => setOpen(f.id)}>{f.name}</button>}
                  </td>
                  <td className="td font-mono text-[12.5px]">{f.short_name}</td>
                  <td className="td font-mono text-[12.5px]">{f.short_name}</td>
                  <td className="td max-w-48 truncate text-[12px] text-slate-500" title={f.visits?.join(", ")}>{f.visits?.join(", ") || "—"}</td>
                  <td className="td">{f.design_status === "APPROVED" ? "Yes" : "No"}</td>
                  <td className="td text-[13px]">{CRF_TYPE[f.form_type] ?? f.form_type}</td>
                  <td className="td text-[12px]">{f.parent_form_id ? byId[f.parent_form_id]?.name.toUpperCase() : ""}</td>
                  <td className="td text-[12px]">{f.parent_condition ?? ""}</td>
                  <td className="td text-right whitespace-nowrap">
                    {f.is_dropped ? (
                      editable && <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={() => restore.mutate(f.id)}>Restore</Button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5">
                        {editable && (
                        <>
                          <button className="rounded p-1.5 text-slate-400 hover:bg-white hover:text-ink" title="Copy CRF" onClick={() => copy.mutate(f.id)}><Copy className="size-4" /></button>
                          <button className="rounded p-1.5 text-slate-400 hover:bg-white hover:text-critical" title="Drop CRF" onClick={() => drop.mutate(f.id)}><Trash2 className="size-4" /></button>
                        </>
                        )}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="px-5 py-2 text-right text-[12px] text-slate-400">1 - {rows.length}</div>
      {create && <CreateForm onClose={() => setCreate(false)} onDone={(id) => setOpen(id)} />}
      {draft && <CrfBuilder mode={draft} onClose={() => setDraft(null)} />}
    </div>
    </>
  );
}

function LiveNotice({ live }: { live: boolean }) {
  if (!live) return null;
  return (
    <div className="mb-4 rounded-2xl bg-amber-50 px-5 py-3 text-[13px] text-amber-900 ring-1 ring-amber-200">
      <b>Post-production change.</b> This study is live: edits to items, labels, value lists, skip logic and edit checks apply to
      the production CRF immediately and are recorded in the audit trail. Items that already hold subject data cannot be deleted or
      change type, column or value list. The visit schedule (which pages belong to which visit) is fixed once the study is live.
    </div>
  );
}

// ----------------------------------------------------------------------------------------- field declaration grid
type Row = Partial<FieldDef> & { _dirty?: boolean; _key: string };

function FieldDeclaration({ formId, editable, onBack, onDesign }: { formId: number; editable: boolean; onBack: () => void; onDesign: () => void }) {
  const { studyId, study } = useAuth();
  const qc = useQueryClient();
  const { data: form, isLoading } = useQuery({ queryKey: ["form-def", studyId, formId], queryFn: () => api.get<FormDefRow>(`/studies/${studyId}/design/forms/${formId}`) });
  const { data: lovs = [] } = useQuery({ queryKey: ["lovs", studyId], queryFn: () => api.get<CodeList[]>(`/studies/${studyId}/design/code-lists`) });
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState("");
  const [deleted, setDeleted] = useState(false);
  const [auditFor, setAuditFor] = useState<Row | null>(null);
  const [adv, setAdv] = useState<Row | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (form?.fields) setRows(form.fields.map((f) => ({ ...f, _key: String(f.id) })));
  }, [form]);
  const inv = () => {
    qc.invalidateQueries({ queryKey: ["form-def"] });
    qc.invalidateQueries({ queryKey: ["forms"] });
  };
  const approve = useMutation({ mutationFn: () => api.post(`/studies/${studyId}/design/forms/${formId}/approve`), onSuccess: () => { inv(); toast.success("CRF marked as designed"); }, onError: (e) => toast.error(errMsg(e)) });
  const del = useMutation({ mutationFn: (id: number) => api.del(`/studies/${studyId}/design/forms/${formId}/fields/${id}`), onSuccess: () => { inv(); toast.success("Item deleted"); }, onError: (e) => toast.error(errMsg(e)) });
  if (isLoading || !form) return <Spinner />;
  const set = (key: string, patch: Partial<FieldDef>) => setRows((rs) => rs.map((r) => (r._key === key ? { ...r, ...patch, _dirty: true } : r)));
  const dirty = rows.filter((r) => r._dirty);
  const apply = async () => {
    setSaving(true);
    let ok = 0;
    try {
      for (const r of dirty) {
        const body = {
          sequence: Number(r.sequence ?? 10), column_name: r.column_name, label: r.label, item_type: r.item_type, size: r.size || null,
          decimals: r.decimals || null, code_list_id: r.code_list_id || null, mandatory: !!r.mandatory, min_value: r.min_value ?? null,
          max_value: r.max_value ?? null, unit: r.unit || null, help_text: r.help_text || null, sdv_required: r.sdv_required ?? true,
          derived_formula: r.derived_formula || null, visible_if: r.visible_if ?? null, autofill: r.autofill || null,
          deviation_if: r.deviation_if || null,
        };
        if (r.id) await api.put(`/studies/${studyId}/design/forms/${formId}/fields/${r.id}`, body);
        else await api.post(`/studies/${studyId}/design/forms/${formId}/fields`, body);
        ok++;
      }
      toast.success(`${ok} item${ok === 1 ? "" : "s"} saved`);
      inv();
    } catch (e) {
      toast.error(`Saved ${ok}; ${errMsg(e)}`);
      inv();
    } finally {
      setSaving(false);
    }
  };
  const shown = rows.filter((r) => !q || `${r.column_name} ${r.label} ${r.item_type}`.toLowerCase().includes(q.toLowerCase()));
  const cell = "border-0 bg-transparent px-2 py-1.5 text-[13px] outline-none focus:bg-white focus:ring-2 focus:ring-navy-600/20 rounded-lg w-full disabled:text-ink";
  return (
    <div className="panel">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-mist/60 px-5 py-3">
        <div className="text-[14px] font-semibold tracking-wide uppercase">{form.name}</div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" icon={<ArrowLeft className="size-3.5" />} onClick={onBack}>Back</Button>
          <Button size="sm" variant="secondary" icon={<History className="size-3.5" />} onClick={() => setDeleted(true)}>Deleted Audit</Button>
          {editable && <Button size="sm" icon={<Save className="size-3.5" />} loading={saving} disabled={!dirty.length} onClick={apply}>Apply Changes{dirty.length ? ` (${dirty.length})` : ""}</Button>}
          <Button size="sm" icon={<Eye className="size-3.5" />} onClick={() => (dirty.length ? toast.warning("Apply Changes first: unsaved rows are not shown in CRF Design") : onDesign())}>Open Design CRF</Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
        <div className="relative">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <input className="input h-9 w-72 py-1 pl-9" placeholder="Search: all text columns" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="flex items-center gap-2">
          <StatusPill status={form.design_status} label={form.design_status === "APPROVED" ? "Designed" : "Draft"} />
          {editable && (
            <>
              <Button size="sm" variant="secondary" icon={<Plus className="size-3.5" />} onClick={() => setRows([...rows, { _key: `new${Date.now()}`, _dirty: true, item_type: "TEXT", mandatory: false, sdv_required: true, sequence: (rows.length + 1) * 10, column_name: form.short_name, label: "" }])}>Add Row</Button>
              {form.design_status !== "APPROVED" && <Button size="sm" variant="gradient" loading={approve.isPending} disabled={!!dirty.length} onClick={() => approve.mutate()}>Mark designed</Button>}
            </>
          )}
        </div>
      </div>
      <div className="overflow-x-auto scroll-thin">
        <table className="w-full min-w-[1760px] table-fixed">
          <thead className="bg-mist/70">
            <tr>
              <th className="th w-[90px]">CRF Short Name</th>
              <th className="th w-[150px]">Item Type</th>
              <th className="th w-[130px]">Column Name</th>
              <th className="th">Item Label</th>
              <th className="th w-[80px]">Item Seq</th>
              <th className="th w-[80px]">Item Size</th>
              <th className="th w-[110px]">Digits after decimal</th>
              <th className="th w-[140px]">Item LOV</th>
              <th className="th w-[60px]">Mand</th>
              <th className="th w-[150px]">Auto-populate</th>
              <th className="th w-[170px]">Derived (formula)</th>
              <th className="th w-[80px]">PD if</th>
              <th className="th w-[80px]">Check</th>
              <th className="th w-[60px]">Audit</th>
              <th className="th w-[70px]" />
            </tr>
          </thead>
          <tbody>
            {[...shown].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0)).map((r) => (
              <tr key={r._key} className={clsx("border-t border-line/70", r._dirty && "bg-amber-50/50")}>
                <td className="px-3 py-1 font-mono text-[12.5px]">{form.short_name}</td>
                <td className="px-1 py-1">
                  <select className={cell} disabled={!editable} value={r.item_type} onChange={(e) => set(r._key, { item_type: e.target.value })}>
                    {TYPES.map((t) => <option key={t} value={t}>{t.replace("_", " ")}</option>)}
                  </select>
                </td>
                <td className="px-1 py-1"><input className={clsx(cell, "font-mono")} disabled={!editable} value={r.column_name ?? ""} onChange={(e) => set(r._key, { column_name: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "") })} /></td>
                <td className="px-1 py-1"><input className={cell} disabled={!editable} value={r.label ?? ""} onChange={(e) => set(r._key, { label: e.target.value })} /></td>
                <td className="px-1 py-1"><input className={clsx(cell, "text-right")} type="number" disabled={!editable} value={r.sequence ?? ""} onChange={(e) => set(r._key, { sequence: Number(e.target.value) })} /></td>
                <td className="px-1 py-1"><input className={clsx(cell, "text-right")} type="number" disabled={!editable} value={r.size ?? ""} onChange={(e) => set(r._key, { size: e.target.value ? Number(e.target.value) : null })} /></td>
                <td className="px-1 py-1"><input className={clsx(cell, "text-right")} type="number" disabled={!editable || r.item_type !== "NUMBER"} value={r.decimals ?? ""} onChange={(e) => set(r._key, { decimals: e.target.value ? Number(e.target.value) : null })} /></td>
                <td className="px-1 py-1">
                  <select className={cell} disabled={!editable || !["SELECT", "RADIO", "CHECKBOX"].includes(r.item_type ?? "")} value={r.code_list_id ?? ""} onChange={(e) => set(r._key, { code_list_id: Number(e.target.value) || null })}>
                    <option value="">-</option>
                    {lovs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </td>
                <td className="px-3 py-1"><input type="checkbox" className="size-4 accent-navy-800" disabled={!editable} checked={!!r.mandatory} onChange={(e) => set(r._key, { mandatory: e.target.checked })} /></td>
                <td className="px-1 py-1">
                  <select className={clsx(cell, "text-[12px]")} disabled={!editable} value={r.autofill ?? ""} onChange={(e) => set(r._key, { autofill: e.target.value || null })}>
                    {AUTOFILL.map((a) => <option key={a} value={a}>{a ? titleCase(a) : "-"}</option>)}
                  </select>
                </td>
                <td className="px-1 py-1">
                  <input className={clsx(cell, "font-mono text-[11.5px]", r.derived_formula && "bg-violet-50 text-violet-800")} disabled={!editable} placeholder="—" title={describeFormula(r.derived_formula ?? null, (c) => rows.find((x) => x.column_name === c)?.label ?? c) ?? "AGE:<DOB>,<ICF date> · BMI:<weight>,<height>"} value={r.derived_formula ?? ""} onChange={(e) => set(r._key, { derived_formula: e.target.value.toUpperCase().replace(/[^A-Z0-9_:,]/g, "") || null })} />
                </td>
                <td className="px-1 py-1">
                  <select className={clsx(cell, "text-[12px]")} disabled={!editable || !["YESNO", "SELECT", "RADIO"].includes(r.item_type ?? "")} value={r.deviation_if ?? ""} onChange={(e) => set(r._key, { deviation_if: e.target.value || null })}>
                    <option value="">-</option>
                    {(r.item_type === "YESNO" ? [{ code: "N", label: "No" }, { code: "Y", label: "Yes" }] : (r.options ?? [])).map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
                  </select>
                </td>
                <td className="px-3 py-1 text-[12.5px]">{r.checks ? `${r.checks} check${r.checks > 1 ? "s" : ""}` : ""}{r.min_value != null || r.max_value != null ? <span className="ml-1 text-slate-400">range</span> : null}</td>
                <td className="px-3 py-1">{r.id && <button className="text-[12.5px] text-navy-700 underline" onClick={() => setAuditFor(r)}>Audit</button>}</td>
                <td className="px-2 py-1 whitespace-nowrap">
                  {editable && (
                    <>
                      <button className="rounded p-1 text-slate-400 hover:bg-mist hover:text-ink" title="More properties (range, unit, skip logic, derivation)" onClick={() => setAdv(r)}><Settings2 className="size-4" /></button>
                      {r.id ? (
                        <button className="rounded p-1 text-slate-400 hover:bg-mist hover:text-critical" title="Delete item" onClick={() => del.mutate(r.id!)}><Trash2 className="size-4" /></button>
                      ) : (
                        <button className="rounded p-1 text-slate-400 hover:text-critical" title="Remove row" onClick={() => setRows(rows.filter((x) => x._key !== r._key))}><Trash2 className="size-4" /></button>
                      )}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex justify-between px-5 py-2 text-[12px] text-slate-400"><span>{dirty.length ? `${dirty.length} row(s) changed — Apply Changes to save` : ""}</span><span>1 - {shown.length}</span></div>

      {deleted && <DeletedAudit onClose={() => setDeleted(false)} />}
      {auditFor && <FieldAudit row={auditFor} onClose={() => setAuditFor(null)} />}
      {adv && adv.id && <FieldEditor formId={formId} field={adv} lovs={lovs} fields={rows.filter((x) => x.id) as FieldDef[]} onClose={() => setAdv(null)} onSaved={inv} />}
      {adv && !adv.id && (
        <Modal open onClose={() => setAdv(null)} title="Save the row first">
          <p className="text-sm">Apply changes to create this item, then open its advanced properties.</p>
        </Modal>
      )}
      {!study && null}
    </div>
  );
}

/** Study Setup > CRF Setup > Field Declaration > CRF Design: the form as site staff will see it. */
function CrfDesign({ formId, forms, onSwitch, onBack }: { formId: number; forms: FormDefRow[]; onSwitch: (id: number) => void; onBack: () => void }) {
  const { studyId } = useAuth();
  const [skip, setSkip] = useState(false);
  const { data: form, isLoading } = useQuery({ queryKey: ["form-def", studyId, formId], queryFn: () => api.get<FormDefRow>(`/studies/${studyId}/design/forms/${formId}`) });
  if (isLoading || !form) return <Spinner />;
  return (
    <div className="panel">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-mist/60 px-5 py-3">
        <div>
          <div className="text-[14px] font-semibold tracking-wide uppercase">{form.name}</div>
          <div className="text-[12px] text-slate-500">CRF Design preview · {form.short_name} · {form.fields?.length ?? 0} items · values typed here are not saved</div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <select className="input h-9 w-60 py-1 text-[13px]" value={formId} onChange={(e) => onSwitch(Number(e.target.value))} aria-label="Switch CRF">
            {forms.map((f) => <option key={f.id} value={f.id}>{f.short_name} · {f.name}</option>)}
          </select>
          <Toggle checked={skip} onChange={setSkip} label={skip ? "Skip logic applied" : "All items shown"} />
          <Button size="sm" variant="secondary" icon={<ArrowLeft className="size-3.5" />} onClick={onBack}>Back</Button>
        </div>
      </div>
      <div className="p-5">
        {form.fields?.length ? <DesignPreview fields={form.fields} name={form.name} bare showAll={!skip} /> : <Empty title="No items declared yet" />}
      </div>
    </div>
  );
}

/** Octalsoft-style design CRF: label on the left, control on the right. */
export function DesignPreview({ fields, name, bare, showAll = false }: { fields: FieldDef[]; name: string; bare?: boolean; showAll?: boolean }) {
  const [raw, setVals] = useState<Record<string, string | null>>({});
  const labelOf = (c: string) => fields.find((x) => x.column_name === c)?.label ?? c;
  const optionLabel = (c: string, code: string) => {
    const t = fields.find((x) => x.column_name === c);
    return t?.item_type === "YESNO" ? (code === "Y" ? "Yes" : code === "N" ? "No" : code) : t?.options?.find((o) => o.code === code)?.label ?? code;
  };
  const vals = useMemo(() => {
    const out = { ...raw };
    for (const f of fields) if (f.derived_formula) out[f.column_name] = deriveValue(f, out, null);
    return out;
  }, [raw, fields]);
  return (
    <div className="overflow-hidden rounded-2xl ring-1 ring-line">
      {!bare && <div className="bg-mist px-4 py-2.5 text-[13px] font-semibold tracking-wide uppercase">{name}</div>}
      <div className="divide-y divide-line/60">
        {[...fields].sort((a, b) => a.sequence - b.sequence).filter((f) => showAll || isVisible(f, vals)).map((f) =>
          f.item_type === "HEADER" ? (
            <div key={f.id ?? f.column_name} className="bg-mist/50 px-4 py-2 text-[12px] font-semibold tracking-wider uppercase">{f.label}</div>
          ) : (
            <div key={f.id ?? f.column_name} className={clsx("grid grid-cols-[1fr_1.2fr] items-center gap-4 px-4 py-2.5", showAll && f.visible_if && !isVisible(f, vals) && "bg-slate-50/70")}>
              <div>
                <div className="text-[13.5px] font-medium">{f.label}{f.mandatory && <span className="text-critical"> *</span>} :</div>
                {f.visible_if?.field && (
                  <div className="mt-0.5 text-[11px] text-sky-700">Shown when {labelOf(f.visible_if.field)} = {optionLabel(f.visible_if.field, String(f.visible_if.equals))}</div>
                )}
              </div>
              <div>
                <FieldInput field={{ ...f, options: f.options ?? [] }} value={vals[f.column_name] ?? null} onChange={(v) => setVals((p) => ({ ...p, [f.column_name]: v }))} />
                {f.derived_formula && <p className="mt-1 text-[11.5px] text-violet-600">{describeFormula(f.derived_formula, (c) => fields.find((x) => x.column_name === c)?.label ?? (c === "ICDAT" ? "Informed Consent date (ICF form)" : c))}</p>}
              </div>
            </div>
          ),
        )}
      </div>
    </div>
  );
}

function DeletedAudit({ onClose }: { onClose: () => void }) {
  const { studyId } = useAuth();
  const { data = [], isLoading } = useQuery({
    queryKey: ["deleted-audit", studyId],
    queryFn: async () => {
      const a = await api.get<{ rows: AuditRow[] }>(`/studies/${studyId}/audit?action=FIELD_DELETED&limit=200`);
      const b = await api.get<{ rows: AuditRow[] }>(`/studies/${studyId}/audit?action=FORM_DROPPED&limit=200`);
      return [...a.rows, ...b.rows].sort((x, y) => y.id - x.id);
    },
  });
  return (
    <Modal open onClose={onClose} title="Deleted audit" subtitle="Items deleted and CRFs dropped in this study" width="max-w-3xl">
      {isLoading ? <Spinner /> : !data.length ? <Empty title="Nothing has been deleted" /> : (
        <table className="w-full">
          <thead className="bg-mist/70"><tr><th className="th">When</th><th className="th">User</th><th className="th">Action</th><th className="th">Item</th><th className="th">Label</th></tr></thead>
          <tbody>{data.map((r) => <tr key={r.id} className="border-t border-line/70"><td className="td text-[12px]">{fmtDateTime(r.ts)}</td><td className="td text-[12.5px]">{r.user}</td><td className="td text-[12.5px]">{titleCase(r.action)}</td><td className="td font-mono text-[12px]">{r.field ?? "—"}</td><td className="td text-[12.5px]">{r.old_value}</td></tr>)}</tbody>
        </table>
      )}
    </Modal>
  );
}

function FieldAudit({ row, onClose }: { row: Row; onClose: () => void }) {
  const { studyId } = useAuth();
  const { data, isLoading } = useQuery({ queryKey: ["field-audit", row.id], queryFn: () => api.get<{ rows: AuditRow[] }>(`/studies/${studyId}/audit?entity_type=field_def&entity_id=${row.id}`) });
  return (
    <Drawer open onClose={onClose} title={`Audit · ${row.column_name}`} subtitle="Design changes to this item">
      {isLoading ? <Spinner /> : !data?.rows.length ? <Empty title="No changes recorded" /> : (
        <ol className="space-y-3 p-5">
          {data.rows.map((r) => (
            <li key={r.id} className="rounded-2xl bg-mist p-3 text-[13px]">
              <div className="text-[11.5px] text-slate-500">{fmtDateTime(r.ts)} · {r.user}</div>
              <div className="font-medium">{titleCase(r.action)} {r.field && <span className="font-mono text-[11.5px] text-slate-500">{r.field}</span>}</div>
              {(r.old_value || r.new_value) && <div className="mt-1 break-all text-[12px]"><span className="text-rose-700">{r.old_value ?? "∅"}</span> → <span className="text-emerald-800">{r.new_value ?? "∅"}</span></div>}
            </li>
          ))}
        </ol>
      )}
    </Drawer>
  );
}

// ----------------------------------------------------------------------------------------- CRF builder: templates + protocol (AI)
interface DField {
  label: string; column_name: string; item_type: string; mandatory: boolean; options: string[]; unit: string | null;
  size?: number | null; decimals?: number | null; derived_formula?: string | null; autofill?: string | null;
  deviation_if?: string | null; visible_if?: { field: string; equals: string } | null; help_text?: string | null;
  min_value?: number | null; max_value?: number | null; include?: boolean;
}
interface DForm { name: string; short_name: string; fields: DField[]; is_repeating?: boolean; include?: boolean; exists?: boolean; key?: string; category?: string; description?: string }
interface DVisit { code: string; name: string; day_offset: number; window_before: number; window_after: number; is_randomization_visit: boolean; forms: string[]; include?: boolean; exists?: boolean }
interface Draft { engine: string; forms: DForm[]; visits: DVisit[] }

const SAMPLE = `Protocol POLPARAPI-04 — Schedule of activities
Visit 1 (Screening, Day -7): Date of Visit, Informed Consent, Demography, Vital Signs, Chest X-ray
Visit 2 (Day 14 +2): Date of Visit, Vital Signs

DATE OF VISIT
Date of visit (m)
Time of visit (m)

INFORMED CONSENT
Has the subject signed informed consent form? (m)  ○ Yes  ○ No
Date of informed consent (m)
ICF Version (m)

DEMOGRAPHY
Gender (m)
Date of birth (m)
Age

VITAL SIGNS
Were vital signs performed? (m)
If no, specify the reason
Systolic blood pressure (mmHg) (m)
Weight (kg) (m)
Height (cm) (m)
BMI

CHEST X-RAY
Has the chest X-ray been performed? (m)
If no, specify the reason
Result (m)
[ ] Normal
[ ] Abnormal NCS
[ ] Abnormal CS`;

const engineLabel = (e: string) => (e.startsWith("groq") ? `Groq AI (${e.split(":")[1] ?? "LLM"})` : e === "template" ? "Template library" : "Built-in CRF parser (no AI key configured)");

function Chip({ tone, children, title }: { tone: "violet" | "sky" | "amber" | "slate" | "emerald"; children: React.ReactNode; title?: string }) {
  const cls = { violet: "bg-violet-50 text-violet-800 ring-violet-200", sky: "bg-sky-50 text-sky-800 ring-sky-200", amber: "bg-amber-50 text-amber-900 ring-amber-200", slate: "bg-slate-100 text-slate-600 ring-slate-200", emerald: "bg-emerald-50 text-emerald-800 ring-emerald-200" }[tone];
  return <span title={title} className={clsx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 whitespace-nowrap", cls)}>{children}</span>;
}

export function CrfBuilder({ mode, onClose }: { mode: "templates" | "protocol"; onClose: () => void }) {
  const { studyId } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState(mode);
  const [text, setText] = useState("");
  const [instructions, setInstructions] = useState("");
  const [res, setRes] = useState<Draft | null>(null);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [withSchedule, setWithSchedule] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);
  const { data: lib } = useQuery({ queryKey: ["crf-templates", studyId], queryFn: () => api.get<{ templates: DForm[]; schedule: DVisit[] }>(`/studies/${studyId}/design/templates`) });
  useEffect(() => {
    if (lib && !pick.size) setPick(new Set(lib.templates.filter((t) => !t.exists).map((t) => t.short_name)));
  }, [lib]); // eslint-disable-line react-hooks/exhaustive-deps

  const prep = (d: Draft): Draft => ({
    ...d,
    forms: d.forms.map((f) => ({ ...f, include: !f.exists, fields: f.fields.map((x) => ({ ...x, include: true })) })),
    visits: d.visits.map((v) => ({ ...v, include: true })),
  });
  const draft = useMutation({
    mutationFn: () => api.post<Draft>(`/studies/${studyId}/design/ai/draft`, { text, instructions: instructions || null }),
    onSuccess: (r) => setRes(prep(r)),
    onError: (e) => toast.error(errMsg(e)),
  });
  const useTemplates = () => {
    if (!lib) return;
    const forms = lib.templates.filter((t) => pick.has(t.short_name));
    const shorts = new Set(forms.map((f) => f.short_name));
    const visits = withSchedule ? lib.schedule.map((v) => ({ ...v, forms: v.forms.filter((s) => shorts.has(s) || lib.templates.find((t) => t.short_name === s)?.exists) })) : [];
    setRes(prep({ engine: "template", forms, visits }));
  };
  const apply = useMutation({
    mutationFn: () => api.post<{ created: string[]; linked: string[] }>(`/studies/${studyId}/design/ai/apply`, { forms: res!.forms, visits: res!.visits }),
    onSuccess: (r) => {
      ["forms", "lovs", "visits", "schedule", "crf-templates"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast.success(`Created ${r.created.length} CRF(s)${r.linked.length ? ` and linked ${r.linked.length} form(s) to visits` : ""}`, { description: "Review each CRF, open its design preview and mark it designed." });
      onClose();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const upd = (fi: number, patch: Partial<DForm>) => setRes((r) => r && { ...r, forms: r.forms.map((f, i) => (i === fi ? { ...f, ...patch } : f)) });
  const updF = (fi: number, xi: number, patch: Partial<DField>) => setRes((r) => r && { ...r, forms: r.forms.map((f, i) => (i === fi ? { ...f, fields: f.fields.map((x, j) => (j === xi ? { ...x, ...patch } : x)) } : f)) });
  const updV = (vi: number, patch: Partial<DVisit>) => setRes((r) => r && { ...r, visits: r.visits.map((v, i) => (i === vi ? { ...v, ...patch } : v)) });
  const readFile = async (f: File) => {
    if (/\.(txt|md|csv|tsv)$/i.test(f.name) || f.type.startsWith("text/")) setText(await f.text());
    else toast.error("Upload a .txt export, or copy the protocol / CRF text from Word or PDF and paste it here.");
  };

  const footer = res ? (
    <>
      <Button variant="secondary" onClick={() => setRes(null)}>Back</Button>
      <Button variant="gradient" loading={apply.isPending} disabled={!res.forms.some((f) => f.include) && !res.visits.some((v) => v.include)} onClick={() => apply.mutate()}>
        Create {res.forms.filter((f) => f.include).length} CRF(s){res.visits.some((v) => v.include) ? ` · ${res.visits.filter((v) => v.include).length} visit(s)` : ""}
      </Button>
    </>
  ) : tab === "templates" ? (
    <Button variant="gradient" icon={<LayoutTemplate className="size-4" />} disabled={!pick.size} onClick={useTemplates}>Review {pick.size} template(s)</Button>
  ) : (
    <>
      <Button variant="ghost" onClick={() => setText(SAMPLE)}>Use sample protocol</Button>
      <Button variant="gradient" icon={<Sparkles className="size-4" />} loading={draft.isPending} disabled={text.trim().length < 20} onClick={() => draft.mutate()}>{draft.isPending ? "Designing CRFs…" : "Generate CRF book"}</Button>
    </>
  );

  return (
    <Modal
      open
      onClose={onClose}
      width="max-w-6xl"
      title={<span className="flex items-center gap-2"><Wand2 className="size-4 text-violet-600" /> CRF builder</span>}
      subtitle="Build the CRF book from the standard template library or let AI design it from the protocol. Age, BMI, auto-populated values and protocol-deviation questions are configured automatically. Nothing is created until you confirm."
      footer={footer}
    >
      {!res && (
        <div className="mb-4 inline-flex rounded-full bg-mist p-1 ring-1 ring-line">
          {([["templates", "Template library", LayoutTemplate], ["protocol", "From protocol (AI)", Sparkles]] as const).map(([id, l, Icon]) => (
            <button key={id} onClick={() => setTab(id)} className={clsx("flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[13px] font-semibold transition", tab === id ? "bg-white text-navy-900 shadow-soft ring-1 ring-line" : "text-slate-500 hover:text-ink")}>
              <Icon className="size-3.5" /> {l}
            </button>
          ))}
        </div>
      )}
      {!res && tab === "templates" && (
        !lib ? <Spinner /> : (
          <div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {lib.templates.map((t) => {
                const on = pick.has(t.short_name);
                return (
                  <button
                    key={t.short_name}
                    disabled={t.exists}
                    onClick={() => setPick((p) => { const n = new Set(p); on ? n.delete(t.short_name) : n.add(t.short_name); return n; })}
                    className={clsx("group relative overflow-hidden rounded-2xl p-4 text-left ring-1 transition", t.exists ? "cursor-not-allowed bg-slate-50 opacity-60 ring-line" : on ? "bg-gradient-to-br from-white to-sky-50 shadow-lift ring-2 ring-navy-600" : "bg-white ring-line hover:-translate-y-0.5 hover:shadow-soft")}
                  >
                    <div className="flex items-center justify-between">
                      <span className="rounded-lg bg-navy-900 px-2 py-0.5 font-mono text-[11px] font-bold text-white">{t.short_name}</span>
                      <span className="text-[10.5px] font-semibold tracking-wider text-slate-400 uppercase">{t.exists ? "In study" : t.category}</span>
                    </div>
                    <div className="mt-2 text-[14px] font-semibold text-ink">{t.name}</div>
                    <div className="mt-1 line-clamp-2 text-[12px] text-slate-500">{t.description}</div>
                    <div className="mt-2.5 flex flex-wrap gap-1">
                      <Chip tone="slate">{t.fields.length} items</Chip>
                      {t.fields.some((f) => f.derived_formula) && <Chip tone="violet">derived</Chip>}
                      {t.fields.some((f) => f.autofill) && <Chip tone="sky">auto-populate</Chip>}
                      {t.fields.some((f) => f.deviation_if) && <Chip tone="amber">PD trigger</Chip>}
                      {t.is_repeating && <Chip tone="emerald">log</Chip>}
                    </div>
                    {on && !t.exists && <CheckCircle2 className="absolute top-3 right-3 size-5 text-navy-700" />}
                  </button>
                );
              })}
            </div>
            <label className="mt-4 flex items-center gap-2 rounded-2xl bg-mist px-4 py-3 text-[13px]">
              <input type="checkbox" className="size-4 accent-navy-800" checked={withSchedule} onChange={(e) => setWithSchedule(e.target.checked)} />
              Also create the standard visit schedule (Screening → Baseline/Randomization → Day 14 → End of Study) and link the forms
            </label>
          </div>
        )
      )}
      {!res && tab === "protocol" && (
        <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="label mb-0">Protocol, synopsis, schedule of activities or paper CRF</span>
              <input ref={fileRef} type="file" accept=".txt,.md,.csv,text/plain" className="hidden" onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])} />
              <Button size="sm" variant="ghost" icon={<Upload className="size-3.5" />} onClick={() => fileRef.current?.click()}>Upload .txt</Button>
            </div>
            <textarea className="input min-h-[360px] font-mono text-[12.5px]" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the protocol text here…" />
          </div>
          <div className="space-y-3">
            <label className="block">
              <span className="label">Design instructions (prompt) — optional</span>
              <textarea className="input min-h-32 text-[12.5px]" value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="e.g. Use DD-MMM-YYYY dates, split labs into Haematology / Biochemistry / Urinalysis, add an indicator question to every assessment." />
            </label>
            <div className="rounded-2xl bg-gradient-to-br from-violet-50 to-sky-50 p-4 text-[12.5px] text-slate-700 ring-1 ring-violet-100">
              <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-violet-900"><Sparkles className="size-3.5" /> Applied automatically</div>
              <ul className="list-disc space-y-1 pl-4">
                <li><b>Age</b> = Informed Consent date − Date of birth</li>
                <li><b>BMI</b> = weight ÷ height²</li>
                <li><b>Date of visit</b> auto-populated from the visit</li>
                <li><b>“Performed?” = No</b> files a protocol deviation and shows “specify the reason”</li>
                <li>Visits and the forms collected at each visit</li>
              </ul>
            </div>
          </div>
        </div>
      )}
      {res && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-slate-500">
            <Chip tone={res.engine.startsWith("groq") ? "violet" : "slate"}>{engineLabel(res.engine)}</Chip>
            {res.forms.length} form(s) · {res.visits.length} visit(s) proposed — edit anything before creating.
          </div>
          {res.forms.map((f, fi) => (
            <div key={fi} className={clsx("overflow-hidden rounded-2xl ring-1 ring-line", !f.include && "opacity-60")}>
              <div className="flex flex-wrap items-center gap-3 border-b border-line bg-gradient-to-r from-mist to-white px-4 py-2.5">
                <input type="checkbox" className="size-4 accent-navy-800" checked={!!f.include} onChange={(e) => upd(fi, { include: e.target.checked })} />
                <input className="input h-8 w-72 py-1 font-semibold" value={f.name} onChange={(e) => upd(fi, { name: e.target.value })} />
                <input className="input h-8 w-28 py-1 font-mono" value={f.short_name} onChange={(e) => upd(fi, { short_name: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "") })} />
                <label className="flex items-center gap-1.5 text-[12px]"><input type="checkbox" className="accent-navy-800" checked={!!f.is_repeating} onChange={(e) => upd(fi, { is_repeating: e.target.checked })} /> Repeating log</label>
                {f.exists && <span className="text-[12px] text-critical">short name already exists — rename to include</span>}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px]">
                  <thead className="bg-mist/50"><tr><th className="th w-8" /><th className="th">Item label</th><th className="th w-36">Column</th><th className="th w-32">Item type</th><th className="th w-16">Mand</th><th className="th w-40">Auto-populate</th><th className="th">Properties</th></tr></thead>
                  <tbody>
                    {f.fields.map((x, xi) => (
                      <tr key={xi} className={clsx("border-t border-line/60", !x.include && "opacity-50")}>
                        <td className="px-3 py-1.5"><input type="checkbox" className="size-4 accent-navy-800" checked={!!x.include} onChange={(e) => updF(fi, xi, { include: e.target.checked })} /></td>
                        <td className="px-1 py-1.5"><input className="input h-8 py-1 text-[13px]" value={x.label} onChange={(e) => updF(fi, xi, { label: e.target.value })} /></td>
                        <td className="px-1 py-1.5"><input className="input h-8 py-1 font-mono text-[12px]" value={x.column_name} onChange={(e) => updF(fi, xi, { column_name: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "") })} /></td>
                        <td className="px-1 py-1.5">
                          <select className="input h-8 py-1 text-[12px]" value={x.item_type} onChange={(e) => updF(fi, xi, { item_type: e.target.value })}>
                            {TYPES.filter((t) => t !== "HEADER").map((t) => <option key={t}>{t}</option>)}
                          </select>
                        </td>
                        <td className="px-3 py-1.5"><input type="checkbox" className="size-4 accent-navy-800" disabled={!!x.derived_formula} checked={x.mandatory && !x.derived_formula} onChange={(e) => updF(fi, xi, { mandatory: e.target.checked })} /></td>
                        <td className="px-1 py-1.5">
                          <select className="input h-8 py-1 text-[12px]" value={x.autofill ?? ""} onChange={(e) => updF(fi, xi, { autofill: e.target.value || null })}>
                            {AUTOFILL.map((a) => <option key={a} value={a}>{a ? titleCase(a) : "—"}</option>)}
                          </select>
                        </td>
                        <td className="px-2 py-1.5">
                          <div className="flex flex-wrap gap-1">
                            {x.derived_formula && <Chip tone="violet" title={x.derived_formula}>{x.derived_formula.startsWith("AGE") ? "Age = ICF date − DOB" : x.derived_formula.startsWith("BMI") ? "BMI = wt ÷ ht²" : x.derived_formula}</Chip>}
                            {x.deviation_if && <Chip tone="amber">PD if {x.deviation_if === "N" ? "No" : x.deviation_if === "Y" ? "Yes" : x.deviation_if}</Chip>}
                            {x.visible_if && <Chip tone="sky">shown if {x.visible_if.field} = {x.visible_if.equals}</Chip>}
                            {x.unit && <Chip tone="slate">{x.unit}</Chip>}
                            {(x.min_value != null || x.max_value != null) && <Chip tone="slate">{x.min_value ?? "−∞"}–{x.max_value ?? "∞"}</Chip>}
                            {x.options.length > 0 && <span className="max-w-72 truncate text-[11.5px] text-slate-500" title={x.options.join(", ")}>{x.options.join(" · ")}</span>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
          {res.visits.length > 0 && (
            <div className="overflow-hidden rounded-2xl ring-1 ring-line">
              <div className="flex items-center gap-2 border-b border-line bg-gradient-to-r from-mist to-white px-4 py-2.5 text-[13px] font-semibold"><CalendarDays className="size-4 text-navy-700" /> Visit schedule (schedule of activities)</div>
              <table className="w-full">
                <thead className="bg-mist/50"><tr><th className="th w-8" /><th className="th w-24">Code</th><th className="th">Visit name</th><th className="th w-20">Day</th><th className="th w-28">Window −/+</th><th className="th w-20">Rand.</th><th className="th">Forms</th></tr></thead>
                <tbody>
                  {res.visits.map((v, vi) => (
                    <tr key={vi} className={clsx("border-t border-line/60", !v.include && "opacity-50")}>
                      <td className="px-3 py-1.5"><input type="checkbox" className="size-4 accent-navy-800" checked={!!v.include} onChange={(e) => updV(vi, { include: e.target.checked })} /></td>
                      <td className="px-1 py-1.5"><input className="input h-8 py-1 font-mono text-[12px]" value={v.code} onChange={(e) => updV(vi, { code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "") })} /></td>
                      <td className="px-1 py-1.5"><input className="input h-8 py-1 text-[13px]" value={v.name} onChange={(e) => updV(vi, { name: e.target.value })} /></td>
                      <td className="px-1 py-1.5"><input className="input h-8 py-1 text-right" type="number" value={v.day_offset} onChange={(e) => updV(vi, { day_offset: Number(e.target.value) })} /></td>
                      <td className="px-1 py-1.5">
                        <div className="flex gap-1">
                          <input className="input h-8 py-1 text-right" type="number" min={0} value={v.window_before} onChange={(e) => updV(vi, { window_before: Number(e.target.value) })} />
                          <input className="input h-8 py-1 text-right" type="number" min={0} value={v.window_after} onChange={(e) => updV(vi, { window_after: Number(e.target.value) })} />
                        </div>
                      </td>
                      <td className="px-3 py-1.5"><input type="checkbox" className="size-4 accent-navy-800" checked={v.is_randomization_visit} onChange={(e) => updV(vi, { is_randomization_visit: e.target.checked })} /></td>
                      <td className="px-2 py-1.5"><div className="flex flex-wrap gap-1">{v.forms.map((s) => <Chip key={s} tone="slate">{s}</Chip>)}{v.exists && <Chip tone="emerald">exists — forms are added</Chip>}</div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
