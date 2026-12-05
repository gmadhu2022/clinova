import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { ArrowDown, ArrowLeft, ArrowUp, BadgeCheck, CalendarRange, Check, Copy, Eye, ListChecks, ListTree, Pencil, Plus, Save, ShieldQuestion, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { FieldInput, isVisible } from "../components/FieldInput";
import { Button, Card, CardHeader, Drawer, Empty, Field, Modal, PageHeader, Spinner, StatusPill, Tabs, Toggle } from "../components/ui";
import { api, errMsg } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { CodeList, FieldDef, FormDefRow, VisitDef } from "../lib/types";

type Tab = "crf" | "lov" | "schedule" | "checks";
const TYPES = ["TEXT", "TEXTAREA", "NUMBER", "DATE", "PARTIAL_DATE", "TIME", "SELECT", "RADIO", "CHECKBOX", "YESNO", "HEADER"];

export default function Designer() {
  const { study, can } = useAuth();
  const [tab, setTab] = useState<Tab>("crf");
  const editable = can("design.edit") && study?.status === "DESIGN";
  return (
    <div>
      <PageHeader
        eyebrow={study?.code}
        title="CRF designer"
        subtitle="Build eCRFs from the protocol: declare fields, link value lists, set edit checks and map forms to visits. Changes are only possible in the design (database builder) environment."
        actions={study && <StatusPill status={study.status} label={editable ? "Design — editable" : `${study.status} — read only`} />}
      />
      <Tabs className="mb-5 w-fit" value={tab} onChange={setTab} tabs={[{ id: "crf", label: "CRF setup" }, { id: "lov", label: "Value lists (LOV)" }, { id: "schedule", label: "Visit schedule" }, { id: "checks", label: "Edit checks" }]} />
      {tab === "crf" ? <Forms editable={editable} /> : tab === "lov" ? <Lovs editable={editable} /> : tab === "schedule" ? <Schedule editable={editable} /> : <Checks editable={editable} />}
    </div>
  );
}

// ------------------------------------------------------------------ forms
function Forms({ editable }: { editable: boolean }) {
  const { studyId } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState<number | null>(null);
  const [create, setCreate] = useState(false);
  const { data, isLoading } = useQuery({ queryKey: ["forms", studyId], queryFn: () => api.get<FormDefRow[]>(`/studies/${studyId}/design/forms`) });
  const copy = useMutation({
    mutationFn: (id: number) => api.post<FormDefRow>(`/studies/${studyId}/design/forms/${id}/copy`),
    onSuccess: (f) => { qc.invalidateQueries({ queryKey: ["forms"] }); setOpen(f.id); toast.success("Form copied"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  if (open) return <FormBuilder id={open} editable={editable} onBack={() => setOpen(null)} />;
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Dynamic pages CRF setup" subtitle={`${data?.length ?? 0} CRFs`} icon={<ListTree className="size-4" />} action={editable && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setCreate(true)}>New CRF</Button>} />
      {isLoading ? <Spinner /> : (
        <table className="w-full">
          <thead className="bg-mist/70"><tr><th className="th">CRF name</th><th className="th">Short name</th><th className="th">CRF type</th><th className="th">Visits</th><th className="th">Fields</th><th className="th">Designed</th><th className="th" /></tr></thead>
          <tbody>
            {data?.map((f) => (
              <tr key={f.id} className="cursor-pointer border-t border-line/70 hover:bg-mist/60" onClick={() => setOpen(f.id)}>
                <td className="td font-medium uppercase">{f.name}</td>
                <td className="td font-mono text-[13px]">{f.short_name}</td>
                <td className="td text-[13px]">{{ SIMPLE: "Simple CRF", PARENT: "Visit parent page", CHILD: "Visit child page", LOG: "Log form" }[f.form_type]}</td>
                <td className="td text-[12px] text-slate-500">{f.visits?.join(", ") || "—"}</td>
                <td className="td">{f.field_count}</td>
                <td className="td"><StatusPill status={f.design_status} label={f.design_status === "APPROVED" ? "Yes" : "Draft"} /></td>
                <td className="td text-right" onClick={(e) => e.stopPropagation()}>
                  {editable && <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => copy.mutate(f.id)}>Copy</Button>}
                  <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setOpen(f.id)}>Open</Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {create && <CreateForm onClose={() => setCreate(false)} onDone={(id) => setOpen(id)} />}
    </Card>
  );
}

export function CreateForm({ onClose, onDone }: { onClose: () => void; onDone: (id: number) => void }) {
  const { studyId } = useAuth();
  const qc = useQueryClient();
  const [f, setF] = useState({ name: "", short_name: "", form_type: "SIMPLE", description: "", sequence: 100 });
  const m = useMutation({
    mutationFn: () => api.post<FormDefRow>(`/studies/${studyId}/design/forms`, f),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ["forms"] }); onClose(); onDone(r.id); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Modal open onClose={onClose} title="New CRF" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={!f.name || f.short_name.length < 2} onClick={() => m.mutate()}>Create</Button></>}>
      <div className="grid grid-cols-2 gap-4">
        <Field label="CRF name" required className="col-span-2"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Demographics" /></Field>
        <Field label="CRF short name" required hint="2–12 capitals, e.g. DMG"><input className="input font-mono" maxLength={12} value={f.short_name} onChange={(e) => setF({ ...f, short_name: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "") })} /></Field>
        <Field label="CRF type"><select className="input" value={f.form_type} onChange={(e) => setF({ ...f, form_type: e.target.value })}><option value="SIMPLE">Simple CRF</option><option value="PARENT">Visit parent page</option><option value="CHILD">Visit child page</option><option value="LOG">Log form (AE / CM)</option></select></Field>
        <Field label="Description" className="col-span-2"><textarea className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function FormBuilder({ id, editable, onBack }: { id: number; editable: boolean; onBack: () => void }) {
  const { studyId } = useAuth();
  const qc = useQueryClient();
  const { data: form, isLoading } = useQuery({ queryKey: ["form-def", studyId, id], queryFn: () => api.get<FormDefRow>(`/studies/${studyId}/design/forms/${id}`) });
  const { data: lovs = [] } = useQuery({ queryKey: ["lovs", studyId], queryFn: () => api.get<CodeList[]>(`/studies/${studyId}/design/code-lists`) });
  const [edit, setEdit] = useState<Partial<FieldDef> | null>(null);
  const [preview, setPreview] = useState<Record<string, string | null>>({});
  const inv = () => { qc.invalidateQueries({ queryKey: ["form-def"] }); qc.invalidateQueries({ queryKey: ["forms"] }); };
  const reorder = useMutation({ mutationFn: (order: number[]) => api.post(`/studies/${studyId}/design/forms/${id}/reorder`, order), onSuccess: inv });
  const del = useMutation({ mutationFn: (fid: number) => api.del(`/studies/${studyId}/design/forms/${id}/fields/${fid}`), onSuccess: () => { inv(); toast.success("Field deleted"); }, onError: (e) => toast.error(errMsg(e)) });
  const approve = useMutation({ mutationFn: () => api.post(`/studies/${studyId}/design/forms/${id}/approve`), onSuccess: () => { inv(); toast.success("CRF approved for release"); }, onError: (e) => toast.error(errMsg(e)) });
  if (isLoading || !form) return <Spinner />;
  const fields = form.fields ?? [];
  const move = (i: number, d: number) => {
    const ids = fields.map((f) => f.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    reorder.mutate(ids);
  };
  return (
    <div className="space-y-5">
      <Card className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" icon={<ArrowLeft className="size-4" />} onClick={onBack}>Back</Button>
          <div>
            <div className="font-semibold uppercase">{form.name} <span className="font-mono text-[12px] text-slate-400">· {form.short_name} · v{form.version}</span></div>
            <div className="text-[12px] text-slate-500">CRF setup › Field declaration</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <StatusPill status={form.design_status} />
          {editable && <Button size="sm" variant="secondary" icon={<Plus className="size-3.5" />} onClick={() => setEdit({ item_type: "TEXT", mandatory: false, sdv_required: true, sequence: (fields.length + 1) * 10 })}>Add field</Button>}
          {editable && form.design_status !== "APPROVED" && <Button size="sm" variant="gradient" icon={<BadgeCheck className="size-3.5" />} loading={approve.isPending} onClick={() => approve.mutate()}>Approve CRF</Button>}
        </div>
      </Card>
      <div className="grid gap-5 2xl:grid-cols-[1.25fr_1fr]">
        <Card className="overflow-hidden">
          <CardHeader title="Field declaration" subtitle={`${fields.length} items`} />
          {!fields.length ? <Empty title="No fields yet" text="Add the first question of this CRF." /> : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-mist/70"><tr><th className="th">Seq</th><th className="th">Column</th><th className="th">Item type</th><th className="th">Item label</th><th className="th">Size</th><th className="th">LOV</th><th className="th">Mand</th><th className="th" /></tr></thead>
                <tbody>
                  {fields.map((f, i) => (
                    <tr key={f.id} className="border-t border-line/70 hover:bg-mist/50">
                      <td className="td text-[12px] text-slate-500">{f.sequence}</td>
                      <td className="td font-mono text-[12.5px] font-semibold">{f.column_name}</td>
                      <td className="td text-[12px]">{f.item_type.replace("_", " ")}{f.derived_formula && <span className="ml-1 rounded bg-violet-50 px-1 text-violet-700">derived</span>}</td>
                      <td className="td text-[13px]">{f.label}{f.visible_if && <div className="text-[11px] text-slate-400">shown if {f.visible_if.field} = {f.visible_if.equals}</div>}</td>
                      <td className="td text-[12px]">{f.size ?? "—"}{f.decimals ? `.${f.decimals}` : ""}</td>
                      <td className="td font-mono text-[11.5px]">{f.code_list ?? "—"}</td>
                      <td className="td">{f.mandatory ? <Check className="size-4 text-good" /> : <span className="text-slate-300">—</span>}</td>
                      <td className="td whitespace-nowrap text-right">
                        {editable && (
                          <>
                            <button disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1 text-slate-400 hover:bg-white disabled:opacity-20" aria-label="Move up"><ArrowUp className="size-3.5" /></button>
                            <button disabled={i === fields.length - 1} onClick={() => move(i, 1)} className="rounded p-1 text-slate-400 hover:bg-white disabled:opacity-20" aria-label="Move down"><ArrowDown className="size-3.5" /></button>
                            <button onClick={() => setEdit(f)} className="rounded p-1 text-slate-500 hover:bg-white" aria-label="Edit"><Pencil className="size-3.5" /></button>
                            <button onClick={() => del.mutate(f.id)} className="rounded p-1 text-slate-400 hover:bg-white hover:text-critical" aria-label="Delete"><Trash2 className="size-3.5" /></button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card className="overflow-hidden">
          <CardHeader title="Design CRF preview" subtitle="Live preview — try the skip logic" icon={<Eye className="size-4" />} />
          <div className="border-t border-line bg-mist/50 px-5 py-2 text-[12px] font-semibold tracking-[0.12em] uppercase">{form.name}</div>
          <div className="space-y-4 p-5">
            {fields.filter((f) => isVisible(f, preview)).map((f) => f.item_type === "HEADER" ? (
              <div key={f.id} className="border-b border-line pb-1 text-[12px] font-semibold tracking-wider uppercase text-navy-700">{f.label}</div>
            ) : (
              <div key={f.id}>
                <div className="mb-1.5 text-[13px] font-medium">{f.label}{f.mandatory && <span className="text-critical"> *</span>}</div>
                <FieldInput field={f} value={preview[f.column_name] ?? null} onChange={(v) => setPreview((p) => ({ ...p, [f.column_name]: v }))} />
              </div>
            ))}
          </div>
        </Card>
      </div>
      {edit && <FieldEditor formId={id} field={edit} lovs={lovs} fields={fields} onClose={() => setEdit(null)} onSaved={inv} />}
    </div>
  );
}

export function FieldEditor({ formId, field, lovs, fields, onClose, onSaved }: { formId: number; field: Partial<FieldDef>; lovs: CodeList[]; fields: FieldDef[]; onClose: () => void; onSaved: () => void }) {
  const { studyId } = useAuth();
  const [f, setF] = useState<Partial<FieldDef>>(field);
  const set = <K extends keyof FieldDef>(k: K, v: FieldDef[K] | null) => setF((p) => ({ ...p, [k]: v }));
  const m = useMutation({
    mutationFn: () => {
      const body = {
        sequence: Number(f.sequence ?? 10), column_name: f.column_name, label: f.label, item_type: f.item_type, size: f.size ? Number(f.size) : null,
        decimals: f.decimals ? Number(f.decimals) : null, code_list_id: f.code_list_id || null, mandatory: !!f.mandatory,
        min_value: f.min_value === null || f.min_value === undefined || (f.min_value as unknown) === "" ? null : Number(f.min_value),
        max_value: f.max_value === null || f.max_value === undefined || (f.max_value as unknown) === "" ? null : Number(f.max_value),
        unit: f.unit || null, help_text: f.help_text || null, sdv_required: f.sdv_required ?? true, derived_formula: f.derived_formula || null,
        visible_if: f.visible_if?.field ? f.visible_if : null,
      };
      return f.id ? api.put(`/studies/${studyId}/design/forms/${formId}/fields/${f.id}`, body) : api.post(`/studies/${studyId}/design/forms/${formId}/fields`, body);
    },
    onSuccess: () => { onSaved(); toast.success("Field saved"); onClose(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const needsLov = ["SELECT", "RADIO", "CHECKBOX"].includes(f.item_type ?? "");
  const lov = lovs.find((l) => l.id === f.code_list_id);
  return (
    <Drawer open onClose={onClose} title={f.id ? `Edit ${f.column_name}` : "New field"} subtitle="Field properties">
      <div className="grid grid-cols-2 gap-4 p-6">
        <Field label="Column name" required hint="Capitals, e.g. DMGSL"><input className="input font-mono" value={f.column_name ?? ""} onChange={(e) => set("column_name", e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ""))} /></Field>
        <Field label="Item sequence"><input type="number" className="input" value={f.sequence ?? 10} onChange={(e) => set("sequence", Number(e.target.value))} /></Field>
        <Field label="Item label" required className="col-span-2"><input className="input" value={f.label ?? ""} onChange={(e) => set("label", e.target.value)} /></Field>
        <Field label="Item type" required><select className="input" value={f.item_type} onChange={(e) => set("item_type", e.target.value)}>{TYPES.map((t) => <option key={t} value={t}>{t.replace("_", " ")}</option>)}</select></Field>
        <Field label="Item LOV" required={needsLov}>
          <select className="input" disabled={!needsLov} value={f.code_list_id ?? ""} onChange={(e) => set("code_list_id", Number(e.target.value) || null)}>
            <option value="">—</option>
            {lovs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </Field>
        {lov && <div className="col-span-2 -mt-2 flex flex-wrap gap-1">{lov.items.map((i) => <span key={i.code} className="rounded-full bg-mist px-2 py-0.5 text-[11.5px]">{i.code} · {i.label}</span>)}</div>}
        <Field label="Item size"><input type="number" className="input" value={f.size ?? ""} onChange={(e) => set("size", e.target.value ? Number(e.target.value) : null)} /></Field>
        <Field label="Digits after decimal point"><input type="number" className="input" value={f.decimals ?? ""} onChange={(e) => set("decimals", e.target.value ? Number(e.target.value) : null)} /></Field>
        <Field label="Expected minimum" hint="Out-of-range raises a system query"><input type="number" className="input" value={f.min_value ?? ""} onChange={(e) => set("min_value", e.target.value === "" ? null : Number(e.target.value))} /></Field>
        <Field label="Expected maximum"><input type="number" className="input" value={f.max_value ?? ""} onChange={(e) => set("max_value", e.target.value === "" ? null : Number(e.target.value))} /></Field>
        <Field label="Unit"><input className="input" value={f.unit ?? ""} onChange={(e) => set("unit", e.target.value)} /></Field>
        <Field label="Derivation" hint="AGE_TODAY:DMGDOB, AGE_FROM:DMGDOB or BMI:WEIGHT,HEIGHT"><input className="input font-mono" value={f.derived_formula ?? ""} onChange={(e) => set("derived_formula", e.target.value)} /></Field>
        <Field label="Help text" className="col-span-2"><input className="input" value={f.help_text ?? ""} onChange={(e) => set("help_text", e.target.value)} /></Field>
        <div className="col-span-2 rounded-2xl bg-mist p-4">
          <div className="mb-2 text-[13px] font-medium">Skip logic — show this field only if</div>
          <div className="grid grid-cols-2 gap-2">
            <select className="input" value={f.visible_if?.field ?? ""} onChange={(e) => set("visible_if", e.target.value ? { field: e.target.value, equals: f.visible_if?.equals ?? "" } : null)}>
              <option value="">Always shown</option>
              {fields.filter((x) => x.id !== f.id).map((x) => <option key={x.id} value={x.column_name}>{x.column_name} — {x.label.slice(0, 30)}</option>)}
            </select>
            <input className="input font-mono" placeholder="equals code (e.g. Y)" disabled={!f.visible_if?.field} value={f.visible_if?.equals ?? ""} onChange={(e) => set("visible_if", { field: f.visible_if!.field, equals: e.target.value })} />
          </div>
        </div>
        <div className="col-span-2 flex gap-6">
          <Toggle checked={!!f.mandatory} onChange={(v) => set("mandatory", v)} label="Mandatory" />
          <Toggle checked={f.sdv_required ?? true} onChange={(v) => set("sdv_required", v)} label="SDV required" />
        </div>
      </div>
      <div className="sticky bottom-0 flex justify-end gap-2 border-t border-line bg-white px-6 py-3">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button icon={<Save className="size-4" />} loading={m.isPending} disabled={!f.column_name || !f.label} onClick={() => m.mutate()}>Apply changes</Button>
      </div>
    </Drawer>
  );
}

// ------------------------------------------------------------------ LOVs
export function Lovs({ editable }: { editable: boolean }) {
  const { studyId } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["lovs", studyId], queryFn: () => api.get<CodeList[]>(`/studies/${studyId}/design/code-lists`) });
  const [edit, setEdit] = useState<Partial<CodeList> | null>(null);
  const m = useMutation({
    mutationFn: () => {
      const body = { name: edit!.name, description: edit!.description, items: edit!.items };
      return edit!.id ? api.put(`/studies/${studyId}/design/code-lists/${edit!.id}`, body) : api.post(`/studies/${studyId}/design/code-lists`, body);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["lovs"] }); setEdit(null); toast.success("Value list saved"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <>
      <div className="mb-4 flex justify-end">{editable && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setEdit({ name: "", items: [{ code: "", label: "" }] })}>New value list</Button>}</div>
      {isLoading ? <Spinner /> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data?.map((l) => (
            <Card key={l.id} className="p-5 transition hover:shadow-lift">
              <div className="flex items-start justify-between">
                <div><div className="font-mono font-semibold">{l.name}</div><div className="text-[12px] text-slate-500">{l.items.length} options</div></div>
                {editable && <Button size="sm" variant="ghost" onClick={() => setEdit(l)}>Edit</Button>}
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">{l.items.map((i) => <span key={i.code} className="rounded-full bg-mist px-2.5 py-0.5 text-[12px]"><b className="font-mono">{i.code}</b> {i.label}</span>)}</div>
            </Card>
          ))}
        </div>
      )}
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={edit.id ? `Edit ${edit.name}` : "New value list"} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()} disabled={!edit.name}>Save</Button></>}>
          <Field label="Name" required className="mb-4"><input className="input font-mono" value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "") })} /></Field>
          <div className="space-y-2">
            {edit.items?.map((it, i) => (
              <div key={i} className="grid grid-cols-[120px_1fr_36px] gap-2">
                <input className="input font-mono" placeholder="Code" value={it.code} onChange={(e) => setEdit({ ...edit, items: edit.items!.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)) })} />
                <input className="input" placeholder="Label" value={it.label} onChange={(e) => setEdit({ ...edit, items: edit.items!.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
                <button className="rounded-xl text-slate-400 hover:bg-mist" onClick={() => setEdit({ ...edit, items: edit.items!.filter((_, j) => j !== i) })} aria-label="Remove"><Trash2 className="mx-auto size-4" /></button>
              </div>
            ))}
            <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setEdit({ ...edit, items: [...(edit.items ?? []), { code: "", label: "" }] })}>Add option</Button>
          </div>
        </Modal>
      )}
    </>
  );
}

// ------------------------------------------------------------------ schedule
export function Schedule({ editable }: { editable: boolean }) {
  const { studyId } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["schedule", studyId], queryFn: () => api.get<{ visits: VisitDef[]; forms: FormDefRow[]; matrix: Record<string, number[]> }>(`/studies/${studyId}/design/schedule`) });
  const [matrix, setMatrix] = useState<Record<string, number[]>>({});
  const [visit, setVisit] = useState<Partial<VisitDef> | null>(null);
  useEffect(() => data && setMatrix(data.matrix), [data]);
  const dirty = useMemo(() => JSON.stringify(matrix) !== JSON.stringify(data?.matrix ?? {}), [matrix, data]);
  const save = useMutation({
    mutationFn: () => api.put(`/studies/${studyId}/design/schedule`, { matrix }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["schedule"] }); qc.invalidateQueries({ queryKey: ["forms"] }); toast.success("Schedule of activities saved"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const saveVisit = useMutation({
    mutationFn: () => {
      const b = { code: visit!.code, name: visit!.name, sequence: Number(visit!.sequence ?? 10), day_offset: Number(visit!.day_offset ?? 0), window_before: Number(visit!.window_before ?? 0), window_after: Number(visit!.window_after ?? 0), visit_type: visit!.visit_type ?? "SCHEDULED", is_randomization_visit: !!visit!.is_randomization_visit };
      return visit!.id ? api.put(`/studies/${studyId}/design/visits/${visit!.id}`, b) : api.post(`/studies/${studyId}/design/visits`, b);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["schedule"] }); setVisit(null); toast.success("Visit saved"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  if (isLoading || !data) return <Spinner />;
  const toggle = (vid: number, fid: number) => {
    const cur = matrix[vid] ?? [];
    setMatrix({ ...matrix, [vid]: cur.includes(fid) ? cur.filter((x) => x !== fid) : [...cur, fid].sort((a, b) => data.forms.findIndex((f) => f.id === a) - data.forms.findIndex((f) => f.id === b)) });
  };
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="Schedule of activities"
        subtitle="Visits in rows over time, forms in columns — tick where each form is collected."
        icon={<CalendarRange className="size-4" />}
        action={editable && <div className="flex gap-2"><Button size="sm" variant="secondary" icon={<Plus className="size-3.5" />} onClick={() => setVisit({ visit_type: "SCHEDULED", sequence: (data.visits.length + 1) * 10 })}>Add visit</Button><Button size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>Save matrix</Button></div>}
      />
      <div className="overflow-x-auto pb-2 scroll-thin">
        <table className="w-full">
          <thead className="bg-mist/70">
            <tr>
              <th className="th sticky left-0 z-10 min-w-72 bg-mist">Visit</th>
              <th className="th">Day / window</th>
              {data.forms.map((f) => <th key={f.id} className="th text-center font-mono" title={f.name}>{f.short_name}</th>)}
            </tr>
          </thead>
          <tbody>
            {data.visits.map((v) => (
              <tr key={v.id} className="border-t border-line/70 hover:bg-mist/40">
                <td className="td sticky left-0 z-10 bg-white">
                  <button className="text-left disabled:cursor-default" disabled={!editable} onClick={() => setVisit(v)}>
                    <div className="font-medium">{v.name}</div>
                    <div className="text-[11.5px] text-slate-500">{v.code}{v.is_randomization_visit && " · randomization"}{v.visit_type !== "SCHEDULED" && ` · ${v.visit_type.toLowerCase()}`}</div>
                  </button>
                </td>
                <td className="td text-[12px] whitespace-nowrap text-slate-500">{v.visit_type === "SCHEDULED" ? `Day ${v.day_offset} (−${v.window_before}/+${v.window_after})` : "—"}</td>
                {data.forms.map((f) => {
                  const on = (matrix[v.id] ?? []).includes(f.id);
                  return (
                    <td key={f.id} className="td text-center">
                      <button disabled={!editable} onClick={() => toggle(v.id, f.id)} className={clsx("mx-auto grid size-7 place-items-center rounded-lg transition", on ? "bg-navy-900 text-white" : "bg-slate-100 text-transparent hover:bg-slate-200", !editable && "cursor-default")} aria-label={`${f.short_name} at ${v.code}`}>
                        <Check className="size-4" />
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {visit && (
        <Modal open onClose={() => setVisit(null)} title={visit.id ? "Edit visit" : "Add visit"} footer={<><Button variant="secondary" onClick={() => setVisit(null)}>Cancel</Button><Button loading={saveVisit.isPending} disabled={!visit.code || !visit.name} onClick={() => saveVisit.mutate()}>Save</Button></>}>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Code" required><input className="input font-mono" value={visit.code ?? ""} onChange={(e) => setVisit({ ...visit, code: e.target.value.toUpperCase() })} /></Field>
            <Field label="Type"><select className="input" value={visit.visit_type} onChange={(e) => setVisit({ ...visit, visit_type: e.target.value })}><option value="SCHEDULED">Scheduled</option><option value="UNSCHEDULED">Unscheduled</option><option value="COMMON">Common (logs)</option></select></Field>
            <Field label="Visit name" required className="col-span-2"><input className="input" value={visit.name ?? ""} onChange={(e) => setVisit({ ...visit, name: e.target.value })} /></Field>
            <Field label="Sequence"><input type="number" className="input" value={visit.sequence ?? 10} onChange={(e) => setVisit({ ...visit, sequence: Number(e.target.value) })} /></Field>
            <Field label="Target day"><input type="number" className="input" value={visit.day_offset ?? 0} onChange={(e) => setVisit({ ...visit, day_offset: Number(e.target.value) })} /></Field>
            <Field label="Window before (days)"><input type="number" className="input" value={visit.window_before ?? 0} onChange={(e) => setVisit({ ...visit, window_before: Number(e.target.value) })} /></Field>
            <Field label="Window after (days)"><input type="number" className="input" value={visit.window_after ?? 0} onChange={(e) => setVisit({ ...visit, window_after: Number(e.target.value) })} /></Field>
            <div className="col-span-2"><Toggle checked={!!visit.is_randomization_visit} onChange={(v) => setVisit({ ...visit, is_randomization_visit: v })} label="Randomization visit (shows the IWRS panel; visit windows are measured from this visit)" /></div>
          </div>
        </Modal>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ edit checks
interface Check { id: number; form_id: number; form: string; field_id: number; field: string; name: string; check_type: string; params: Record<string, unknown>; message: string; is_active: boolean }
const CHECK_HELP: Record<string, string> = {
  RANGE: "Value outside min–max", NOT_FUTURE: "Date is after today", COMPARE: "Compare with another field (op, other)",
  REQUIRED_IF: "Required when another field equals a code", REGEX: "Must match a pattern", EITHER_OR: "This field or another must be answered",
};

export function Checks({ editable }: { editable: boolean }) {
  const { studyId } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["checks", studyId], queryFn: () => api.get<Check[]>(`/studies/${studyId}/design/edit-checks`) });
  const { data: forms = [] } = useQuery({ queryKey: ["forms", studyId], queryFn: () => api.get<FormDefRow[]>(`/studies/${studyId}/design/forms`) });
  const [f, setF] = useState<{ form_id: number; field_id: number; name: string; check_type: string; message: string; p1: string; p2: string } | null>(null);
  const { data: formDef } = useQuery({ queryKey: ["form-def", studyId, f?.form_id], queryFn: () => api.get<FormDefRow>(`/studies/${studyId}/design/forms/${f!.form_id}`), enabled: !!f?.form_id });
  const params = () => {
    if (!f) return {};
    switch (f.check_type) {
      case "RANGE": return { min: f.p1 === "" ? null : Number(f.p1), max: f.p2 === "" ? null : Number(f.p2) };
      case "COMPARE": return { op: f.p1 || "<=", other: f.p2 };
      case "REQUIRED_IF": return { other: f.p1, equals: f.p2 };
      case "REGEX": return { pattern: f.p1 };
      case "EITHER_OR": return { other: f.p1 };
      default: return {};
    }
  };
  const m = useMutation({
    mutationFn: () => api.post(`/studies/${studyId}/design/edit-checks`, { form_id: f!.form_id, field_id: f!.field_id, name: f!.name, check_type: f!.check_type, message: f!.message, params: params() }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["checks"] }); setF(null); toast.success("Edit check created"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const del = useMutation({ mutationFn: (id: number) => api.del(`/studies/${studyId}/design/edit-checks/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ["checks"] }) });
  const others = formDef?.fields ?? [];
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Edit checks" subtitle="Run on submit. A failing check raises a system query on the field and closes it automatically once the data is corrected." icon={<ShieldQuestion className="size-4" />} action={editable && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setF({ form_id: forms[0]?.id ?? 0, field_id: 0, name: "", check_type: "RANGE", message: "", p1: "", p2: "" })}>New check</Button>} />
      {isLoading ? <Spinner /> : !data?.length ? <Empty icon={<ListChecks />} title="No edit checks" /> : (
        <table className="w-full">
          <thead className="bg-mist/70"><tr><th className="th">Form</th><th className="th">Field</th><th className="th">Check</th><th className="th">Logic</th><th className="th">Query message</th><th className="th" /></tr></thead>
          <tbody>
            {data.map((c) => (
              <tr key={c.id} className="border-t border-line/70">
                <td className="td font-mono text-[12.5px]">{c.form}</td>
                <td className="td font-mono text-[12.5px] font-semibold">{c.field}</td>
                <td className="td text-[13px]">{c.name}<div className="text-[11px] text-slate-400">{c.check_type}</div></td>
                <td className="td font-mono text-[11.5px] text-slate-500">{JSON.stringify(c.params)}</td>
                <td className="td text-[13px]">{c.message}</td>
                <td className="td text-right">{editable && <button className="rounded p-1 text-slate-400 hover:text-critical" onClick={() => del.mutate(c.id)} aria-label="Delete"><Trash2 className="size-4" /></button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {f && (
        <Modal open onClose={() => setF(null)} title="New edit check" width="max-w-2xl" footer={<><Button variant="secondary" onClick={() => setF(null)}>Cancel</Button><Button loading={m.isPending} disabled={!f.field_id || !f.name || !f.message} onClick={() => m.mutate()}>Create</Button></>}>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Form" required><select className="input" value={f.form_id} onChange={(e) => setF({ ...f, form_id: Number(e.target.value), field_id: 0 })}>{forms.map((x) => <option key={x.id} value={x.id}>{x.short_name} — {x.name}</option>)}</select></Field>
            <Field label="Field" required><select className="input" value={f.field_id} onChange={(e) => setF({ ...f, field_id: Number(e.target.value) })}><option value={0}>Select</option>{others.map((x) => <option key={x.id} value={x.id}>{x.column_name} — {x.label.slice(0, 30)}</option>)}</select></Field>
            <Field label="Check name" required><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Type" required hint={CHECK_HELP[f.check_type]}><select className="input" value={f.check_type} onChange={(e) => setF({ ...f, check_type: e.target.value, p1: "", p2: "" })}>{Object.keys(CHECK_HELP).map((t) => <option key={t}>{t}</option>)}</select></Field>
            {f.check_type === "RANGE" && <><Field label="Minimum"><input type="number" className="input" value={f.p1} onChange={(e) => setF({ ...f, p1: e.target.value })} /></Field><Field label="Maximum"><input type="number" className="input" value={f.p2} onChange={(e) => setF({ ...f, p2: e.target.value })} /></Field></>}
            {f.check_type === "COMPARE" && <><Field label="Operator"><select className="input" value={f.p1} onChange={(e) => setF({ ...f, p1: e.target.value })}>{["<", "<=", ">", ">=", "==", "!="].map((o) => <option key={o}>{o}</option>)}</select></Field><Field label="Other field"><select className="input" value={f.p2} onChange={(e) => setF({ ...f, p2: e.target.value })}><option value="">Select</option>{others.map((x) => <option key={x.id} value={x.column_name}>{x.column_name}</option>)}</select></Field></>}
            {f.check_type === "REQUIRED_IF" && <><Field label="When field"><select className="input" value={f.p1} onChange={(e) => setF({ ...f, p1: e.target.value })}><option value="">Select</option>{others.map((x) => <option key={x.id} value={x.column_name}>{x.column_name}</option>)}</select></Field><Field label="Equals code"><input className="input font-mono" value={f.p2} onChange={(e) => setF({ ...f, p2: e.target.value })} /></Field></>}
            {f.check_type === "REGEX" && <Field label="Pattern" className="col-span-2"><input className="input font-mono" value={f.p1} onChange={(e) => setF({ ...f, p1: e.target.value })} /></Field>}
            {f.check_type === "EITHER_OR" && <Field label="Other field" className="col-span-2"><select className="input" value={f.p1} onChange={(e) => setF({ ...f, p1: e.target.value })}><option value="">Select</option>{others.map((x) => <option key={x.id} value={x.column_name}>{x.column_name}</option>)}</select></Field>}
            <Field label="Query message" required className="col-span-2"><textarea className="input" value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} placeholder='e.g. Response for "Date of Visit" is missing. Kindly verify and update.' /></Field>
          </div>
        </Modal>
      )}
    </Card>
  );
}
