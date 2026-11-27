import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Boxes, Dices, EyeOff, Package, Plus, Shuffle, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, CardHeader, Empty, Field, Modal, PageHeader, Spinner, StatusPill, Tabs } from "../components/ui";
import { api, errMsg } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fmtDate } from "../lib/format";

interface Arm { id: number; code: string; name: string; description: string | null; allocation_ratio: number; is_placebo: boolean; status: string }
interface KitType { id: number; name: string; description: string | null; arm_id: number | null; arm: string; units_per_kit: number }
interface Kit { id: number; kit_number: string; batch: string | null; status: string; kit_type: string; site: string | null; subject: string | null; assigned_at: string | null }
interface Rand { total: number; used: number; block_size: number; blinding: string; can_view_list: boolean; slots: { sequence: number; block: number; randomization_number: string; arm: string; used: boolean }[] }

type Tab = "arms" | "kitdef" | "kits" | "rand";

export default function Iwrs() {
  const { study } = useAuth();
  const [tab, setTab] = useState<Tab>("arms");
  return (
    <div>
      <PageHeader eyebrow={study?.code} title="IWRS & supplies" subtitle="Study arms and allocation ratio, kit definitions, kit generation and the permuted-block randomization schedule. Blinding is enforced by role." />
      <Tabs className="mb-5 w-fit" value={tab} onChange={setTab} tabs={[{ id: "arms", label: "Study arms" }, { id: "kitdef", label: "Kit definition" }, { id: "kits", label: "Kit generate & inventory" }, { id: "rand", label: "Randomization" }]} />
      {tab === "arms" ? <Arms /> : tab === "kitdef" ? <KitDefs /> : tab === "kits" ? <Kits /> : <Randomization />}
    </div>
  );
}

export function Arms() {
  const { studyId, can, study } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["arms", studyId], queryFn: () => api.get<Arm[]>(`/studies/${studyId}/arms`) });
  const [f, setF] = useState<Partial<Arm> | null>(null);
  const m = useMutation({
    mutationFn: () => {
      const body = { code: f!.code, name: f!.name, description: f!.description, allocation_ratio: Number(f!.allocation_ratio ?? 1), is_placebo: !!f!.is_placebo, status: f!.status ?? "ACTIVE" };
      return f!.id ? api.put(`/studies/${studyId}/arms/${f!.id}`, body) : api.post(`/studies/${studyId}/arms`, body);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["arms"] }); setF(null); toast.success("Arm saved"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const editable = can("study.setup") && study?.status === "DESIGN";
  const ratio = data?.filter((a) => a.status === "ACTIVE").map((a) => a.allocation_ratio).join(" : ");
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Study arms" subtitle={`Treatment allocation ratio ${ratio || "—"}`} action={editable && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setF({ allocation_ratio: 1 })}>Create</Button>} />
      {isLoading ? <Spinner /> : (
        <table className="w-full">
          <thead className="bg-mist/70"><tr><th className="th">Code</th><th className="th">Arm name</th><th className="th">Description</th><th className="th">Status</th><th className="th">Allocation ratio</th><th className="th" /></tr></thead>
          <tbody>
            {data?.map((a) => (
              <tr key={a.id} className="border-t border-line/70">
                <td className="td font-mono font-semibold">{a.code}</td>
                <td className="td font-medium">{a.name}{a.is_placebo && <span className="ml-2 rounded-full bg-slate-100 px-2 text-[11px]">placebo</span>}</td>
                <td className="td text-[13px]">{a.description}</td>
                <td className="td"><StatusPill status={a.status} /></td>
                <td className="td font-semibold">{a.allocation_ratio}</td>
                <td className="td text-right">{editable && <Button size="sm" variant="ghost" onClick={() => setF(a)}>Details</Button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {f && (
        <Modal open onClose={() => setF(null)} title={f.id ? "Edit arm" : "Create arm"} footer={<><Button variant="secondary" onClick={() => setF(null)}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()} disabled={!f.code || !f.name}>Save</Button></>}>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Code" required><input className="input font-mono" maxLength={10} value={f.code ?? ""} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} /></Field>
            <Field label="Arm name" required><input className="input" value={f.name ?? ""} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Description" className="col-span-2"><input className="input" value={f.description ?? ""} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
            <Field label="Allocation ratio" hint="e.g. 2 and 1 for a 2:1 design"><input type="number" min={1} max={10} className="input" value={f.allocation_ratio ?? 1} onChange={(e) => setF({ ...f, allocation_ratio: Number(e.target.value) })} /></Field>
            <Field label="Placebo arm"><select className="input" value={f.is_placebo ? "1" : "0"} onChange={(e) => setF({ ...f, is_placebo: e.target.value === "1" })}><option value="0">No</option><option value="1">Yes (dummy pill / injection)</option></select></Field>
          </div>
        </Modal>
      )}
    </Card>
  );
}

export function KitDefs() {
  const { studyId, can } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["kit-types", studyId], queryFn: () => api.get<KitType[]>(`/studies/${studyId}/kit-types`) });
  const { data: arms = [] } = useQuery({ queryKey: ["arms", studyId], queryFn: () => api.get<Arm[]>(`/studies/${studyId}/arms`) });
  const [f, setF] = useState<{ arm_id: number; name: string; description: string; units_per_kit: number } | null>(null);
  const m = useMutation({
    mutationFn: () => api.post(`/studies/${studyId}/kit-types`, f),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["kit-types"] }); setF(null); toast.success("Kit defined"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Kit definition" subtitle="Each kit type maps to one arm. Blinded users see kits without their arm." action={can("iwrs.manage") && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setF({ arm_id: arms[0]?.id ?? 0, name: "", description: "", units_per_kit: 1 })}>Create</Button>} />
      {isLoading ? <Spinner /> : !data?.length ? <Empty icon={<Package />} title="No kits defined" /> : (
        <table className="w-full">
          <thead className="bg-mist/70"><tr><th className="th">Kit name</th><th className="th">Description</th><th className="th">Arm</th><th className="th">Units / kit</th></tr></thead>
          <tbody>{data.map((k) => <tr key={k.id} className="border-t border-line/70"><td className="td font-medium">{k.name}</td><td className="td text-[13px]">{k.description}</td><td className="td">{k.arm === "Blinded" ? <span className="flex items-center gap-1 text-slate-500"><EyeOff className="size-3.5" /> Blinded</span> : k.arm}</td><td className="td">{k.units_per_kit}</td></tr>)}</tbody>
        </table>
      )}
      {f && (
        <Modal open onClose={() => setF(null)} title="Define kit" footer={<><Button variant="secondary" onClick={() => setF(null)}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()} disabled={!f.name || !f.arm_id}>Save</Button></>}>
          <div className="grid gap-4">
            <Field label="Arm" required><select className="input" value={f.arm_id} onChange={(e) => setF({ ...f, arm_id: Number(e.target.value) })}>{arms.map((a) => <option key={a.id} value={a.id}>{a.name} — {a.description}</option>)}</select></Field>
            <Field label="Kit name" required><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Description"><input className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
            <Field label="Units per kit"><input type="number" className="input" value={f.units_per_kit} onChange={(e) => setF({ ...f, units_per_kit: Number(e.target.value) })} /></Field>
          </div>
        </Modal>
      )}
    </Card>
  );
}

export function Kits() {
  const { studyId, can, study } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["kits", studyId], queryFn: () => api.get<Kit[]>(`/studies/${studyId}/kits`) });
  const { data: types = [] } = useQuery({ queryKey: ["kit-types", studyId], queryFn: () => api.get<KitType[]>(`/studies/${studyId}/kit-types`) });
  const [rows, setRows] = useState<{ kit_type_id: number; quantity: number; prefix: string; batch: string }[]>([]);
  const gen = useMutation({
    mutationFn: () => api.post<{ created: number }>(`/studies/${studyId}/kits/generate`, { rows }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ["kits"] }); setRows([]); toast.success(`${r.created} kits generated`); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const counts = (data ?? []).reduce<Record<string, number>>((a, k) => ({ ...a, [k.status]: (a[k.status] ?? 0) + 1 }), {});
  return (
    <div className="space-y-5">
      {can("iwrs.manage") && (
        <Card>
          <CardHeader title="Kit generate" subtitle="Kit numbers are shuffled across kit types so a number never reveals the arm." icon={<Boxes className="size-4" />} action={<div className="flex gap-2"><Button size="sm" variant="secondary" icon={<Plus className="size-3.5" />} onClick={() => setRows([...rows, { kit_type_id: types[0]?.id ?? 0, quantity: 20, prefix: study?.number ?? "KIT", batch: "" }])}>Add row</Button><Button size="sm" disabled={!rows.length} loading={gen.isPending} onClick={() => gen.mutate()}>Save</Button></div>} />
          <div className="px-6 pb-5">
            {!rows.length ? <p className="text-sm text-slate-500">Add rows to generate kits.</p> : (
              <div className="space-y-2">
                {rows.map((r, i) => (
                  <div key={i} className="grid grid-cols-[1fr_110px_140px_160px_40px] gap-2">
                    <select className="input" value={r.kit_type_id} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, kit_type_id: Number(e.target.value) } : x)))}>{types.map((t) => <option key={t.id} value={t.id}>{t.name} {t.description}</option>)}</select>
                    <input className="input" type="number" value={r.quantity} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, quantity: Number(e.target.value) } : x)))} placeholder="Qty" />
                    <input className="input font-mono" value={r.prefix} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, prefix: e.target.value } : x)))} placeholder="Kit initial" />
                    <input className="input" value={r.batch} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, batch: e.target.value } : x)))} placeholder="Batch" />
                    <button className="grid place-items-center rounded-xl text-slate-400 hover:bg-mist" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 className="size-4" /></button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      )}
      <Card className="overflow-hidden">
        <CardHeader title="Kit inventory" subtitle={Object.entries(counts).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(" · ")} />
        {isLoading ? <Spinner /> : !data?.length ? <Empty icon={<Package />} title="No kits generated" /> : (
          <div className="max-h-[520px] overflow-y-auto scroll-thin">
            <table className="w-full">
              <thead className="sticky top-0 bg-mist"><tr><th className="th">Kit number</th><th className="th">Kit</th><th className="th">Batch</th><th className="th">Site</th><th className="th">Subject</th><th className="th">Status</th><th className="th">Assigned</th></tr></thead>
              <tbody>{data.map((k) => <tr key={k.id} className="border-t border-line/70"><td className="td font-mono font-semibold">{k.kit_number}</td><td className="td text-[13px]">{k.kit_type}</td><td className="td text-[13px]">{k.batch}</td><td className="td">{k.site ?? "Depot"}</td><td className="td font-mono text-[13px]">{k.subject ?? "—"}</td><td className="td"><StatusPill status={k.status} /></td><td className="td text-[12.5px]">{fmtDate(k.assigned_at)}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export function Randomization() {
  const { studyId, can } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["rand", studyId], queryFn: () => api.get<Rand>(`/studies/${studyId}/randomization`) });
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ block_size: 4, total: 100, seed: "" });
  const m = useMutation({
    mutationFn: () => api.post(`/studies/${studyId}/randomization/generate`, { ...f, seed: f.seed || null }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["rand"] }); setOpen(false); toast.success("Randomization schedule generated"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  if (isLoading || !data) return <Spinner />;
  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-4">
        {[["Schedule size", data.total], ["Used", data.used], ["Remaining", data.total - data.used], ["Block size", data.block_size]].map(([l, v]) => (
          <Card key={l as string} className="p-5"><div className="text-[12px] text-slate-500">{l}</div><div className="mt-1 text-3xl font-semibold">{v}</div></Card>
        ))}
      </div>
      <Card className="overflow-hidden">
        <CardHeader
          title="Randomization schedule"
          subtitle="Permuted blocks. Example: a 1:1 ratio uses blocks of 2 or 4; a 2:1 ratio uses blocks of 3 or 6."
          icon={<Dices className="size-4" />}
          action={can("iwrs.manage") && <Button size="sm" icon={<Shuffle className="size-3.5" />} onClick={() => setOpen(true)} disabled={data.used > 0}>Generate</Button>}
        />
        {!data.can_view_list ? (
          <Empty icon={<EyeOff />} title="Schedule is blinded" text={`This is a ${data.blinding.toLowerCase()}-blind study. Only unblinded roles can view allocations.`} />
        ) : !data.slots.length ? <Empty title="No schedule yet" /> : (
          <div className="max-h-[520px] overflow-y-auto scroll-thin">
            <table className="w-full">
              <thead className="sticky top-0 bg-mist"><tr><th className="th">Seq</th><th className="th">Block</th><th className="th">Randomization no.</th><th className="th">Arm</th><th className="th">Used</th></tr></thead>
              <tbody>{data.slots.map((s) => <tr key={s.sequence} className="border-t border-line/70"><td className="td">{s.sequence}</td><td className="td">{s.block}</td><td className="td font-mono">{s.randomization_number}</td><td className="td">{s.arm}</td><td className="td">{s.used ? <StatusPill status="ASSIGNED" label="Used" /> : <StatusPill status="AVAILABLE" />}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title="Generate randomization schedule" subtitle="Replaces the current schedule. Only possible before the first subject is randomized." footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()}>Generate</Button></>}>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Block size" required><input type="number" className="input" value={f.block_size} onChange={(e) => setF({ ...f, block_size: Number(e.target.value) })} /></Field>
          <Field label="Total slots" required><input type="number" className="input" value={f.total} onChange={(e) => setF({ ...f, total: Number(e.target.value) })} /></Field>
          <Field label="Seed" hint="Optional, for a reproducible schedule" className="col-span-2"><input className="input font-mono" value={f.seed} onChange={(e) => setF({ ...f, seed: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}
