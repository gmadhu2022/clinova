import clsx from "clsx";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Download, FileUp, FlaskConical, Mail, Pencil, Plus, Trash2, UserPlus, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button, Card, CardHeader, Empty, Field, Modal, PageHeader, Spinner, StatusPill, Tabs } from "../components/ui";
import { api, download, errMsg } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fmtDate, fmtDateTime } from "../lib/format";
import type { Site, Study } from "../lib/types";

type Tab = "info" | "docs" | "sites" | "team";

export default function StudySetup() {
  const { study, me } = useAuth();
  const [tab, setTab] = useState<Tab>("info");
  const [creating, setCreating] = useState(false);
  return (
    <div>
      <PageHeader
        eyebrow={study?.code}
        title="Study setup"
        subtitle="Study information, documents, enrolled sites and the study team with role-based access."
        actions={me?.is_superuser && <Button variant="gradient" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New study</Button>}
      />
      <Tabs className="mb-5 w-fit" value={tab} onChange={setTab} tabs={[{ id: "info", label: "Study information" }, { id: "docs", label: "Study documents" }, { id: "sites", label: "Enrolled sites" }, { id: "team", label: "Study team" }]} />
      {!study ? <Spinner /> : tab === "info" ? <Info study={study} /> : tab === "docs" ? <Docs /> : tab === "sites" ? <Sites /> : <Team />}
      {creating && <CreateStudy onClose={() => setCreating(false)} />}
    </div>
  );
}

export function Info({ study }: { study: Study }) {
  const { can, studyId } = useAuth();
  const qc = useQueryClient();
  const [f, setF] = useState(study);
  useEffect(() => setF(study), [study]);
  const m = useMutation({
    mutationFn: () => api.patch(`/studies/${studyId}`, { title: f.title, protocol_number: f.protocol_number, phase: f.phase, sponsor: f.sponsor, therapeutic_area: f.therapeutic_area, indication: f.indication, design: f.design, blinding: f.blinding, target_enrollment: f.target_enrollment, description: f.description, reason: "Study information updated" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["study"] }); toast.success("Study information saved"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const ro = !can("study.setup");
  const set = (k: keyof Study) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: k === "target_enrollment" ? Number(e.target.value) : e.target.value });
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
      <Card>
        <CardHeader title="Study information" icon={<FlaskConical className="size-4" />} />
        <div className="grid gap-4 px-6 pb-6 md:grid-cols-2">
          <Field label="Study code"><input className="input font-mono" disabled value={f.code} /></Field>
          <Field label="Study number" hint="Used as the first 4 digits of every screening number"><input className="input font-mono" disabled value={f.number} /></Field>
          <Field label="Title" className="md:col-span-2"><textarea className="input min-h-20" disabled={ro} value={f.title} onChange={set("title")} /></Field>
          <Field label="Protocol number"><input className="input" disabled={ro} value={f.protocol_number ?? ""} onChange={set("protocol_number")} /></Field>
          <Field label="Phase"><select className="input" disabled={ro} value={f.phase} onChange={set("phase")}>{["I", "II", "III", "IV", "BA/BE"].map((p) => <option key={p}>{p}</option>)}</select></Field>
          <Field label="Sponsor"><input className="input" disabled={ro} value={f.sponsor ?? ""} onChange={set("sponsor")} /></Field>
          <Field label="Therapeutic area"><input className="input" disabled={ro} value={f.therapeutic_area ?? ""} onChange={set("therapeutic_area")} /></Field>
          <Field label="Indication"><input className="input" disabled={ro} value={f.indication ?? ""} onChange={set("indication")} /></Field>
          <Field label="Design"><input className="input" disabled={ro} value={f.design} onChange={set("design")} /></Field>
          <Field label="Blinding" hint="Can only change in the design environment">
            <select className="input" disabled={ro || study.status !== "DESIGN"} value={f.blinding} onChange={set("blinding")}>
              <option value="OPEN">Open label</option><option value="SINGLE">Single-blind</option><option value="DOUBLE">Double-blind</option>
            </select>
          </Field>
          <Field label="Target enrollment"><input className="input" type="number" disabled={ro} value={f.target_enrollment} onChange={set("target_enrollment")} /></Field>
          <Field label="Description" className="md:col-span-2"><textarea className="input min-h-20" disabled={ro} value={f.description ?? ""} onChange={set("description")} /></Field>
        </div>
        {!ro && <div className="flex justify-end border-t border-line px-6 py-3"><Button loading={m.isPending} onClick={() => m.mutate()}>Save changes</Button></div>}
      </Card>
      <Card className="h-fit p-6">
        <div className="text-[12px] font-semibold tracking-wider text-slate-400 uppercase">Environment</div>
        <div className="mt-2"><StatusPill status={study.status} /></div>
        <div className="mt-5 space-y-3 text-sm">
          <div className="flex justify-between"><span className="text-slate-500">Design version</span><b>v{study.version}</b></div>
          <div className="flex justify-between"><span className="text-slate-500">Sites</span><b>{study.site_count}</b></div>
          <div className="flex justify-between"><span className="text-slate-500">Enrolled</span><b>{study.enrolled} / {study.target_enrollment}</b></div>
          <div className="flex justify-between"><span className="text-slate-500">Your roles</span><b className="text-right">{study.my_roles.join(", ") || "System admin"}</b></div>
        </div>
      </Card>
    </div>
  );
}

export function Docs() {
  const { studyId, can } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["docs", studyId], queryFn: () => api.get<{ id: number; name: string; doc_type: string; version: string; filename: string; size_bytes: number; sha256: string; created_at: string }[]>(`/studies/${studyId}/documents`) });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", doc_type: "PROTOCOL", version: "1.0" });
  const [file, setFile] = useState<File | null>(null);
  const up = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      fd.append("file", file!);
      return api.upload(`/studies/${studyId}/documents`, fd);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["docs"] }); toast.success("Document uploaded"); setOpen(false); setFile(null); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Study documents" subtitle="Protocol, ICF, CRF specification, UAT scripts and the database release form. Each file is fingerprinted with SHA-256." action={can("study.setup") && <Button size="sm" icon={<FileUp className="size-3.5" />} onClick={() => setOpen(true)}>Upload</Button>} />
      {isLoading ? <Spinner /> : !data?.length ? <Empty title="No documents yet" text="Upload the study protocol — the rule book for the trial — to get started." /> : (
        <table className="w-full">
          <thead className="bg-mist/70"><tr><th className="th">Document</th><th className="th">Type</th><th className="th">Version</th><th className="th">Size</th><th className="th">SHA-256</th><th className="th">Uploaded</th><th className="th" /></tr></thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.id} className="border-t border-line/70">
                <td className="td font-medium">{d.name}<div className="text-[11.5px] text-slate-400">{d.filename}</div></td>
                <td className="td"><StatusPill status="DRAFT" label={d.doc_type.replace("_", " ")} dot={false} /></td>
                <td className="td">{d.version}</td>
                <td className="td text-[12.5px]">{(d.size_bytes / 1024).toFixed(1)} KB</td>
                <td className="td font-mono text-[11px] text-slate-500">{d.sha256.slice(0, 16)}…</td>
                <td className="td text-[12.5px]">{fmtDate(d.created_at)}</td>
                <td className="td text-right"><Button size="sm" variant="ghost" icon={<Download className="size-3.5" />} onClick={() => download(`/studies/${studyId}/documents/${d.id}/download`, d.filename)}>Download</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Upload study document" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button loading={up.isPending} disabled={!file || !form.name} onClick={() => up.mutate()}>Upload</Button></>}>
        <div className="grid gap-4">
          <Field label="Name" required><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Type"><select className="input" value={form.doc_type} onChange={(e) => setForm({ ...form, doc_type: e.target.value })}>{["PROTOCOL", "ICF", "CRF_SPEC", "UAT", "DB_RELEASE", "OTHER"].map((t) => <option key={t}>{t}</option>)}</select></Field>
            <Field label="Version"><input className="input" value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} /></Field>
          </div>
          <Field label="File" required><input type="file" className="input" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
        </div>
      </Modal>
    </Card>
  );
}

export function Sites() {
  const { studyId, can } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["sites", studyId], queryFn: () => api.get<Site[]>(`/studies/${studyId}/sites`) });
  const [edit, setEdit] = useState<Partial<Site> | null>(null);
  const m = useMutation({
    mutationFn: () => {
      const body = { site_number: edit!.site_number, name: edit!.name, principal_investigator: edit!.principal_investigator, city: edit!.city, country: edit!.country ?? "India", target_enrollment: Number(edit!.target_enrollment ?? 20), status: edit!.status ?? "ACTIVE" };
      return edit!.id ? api.put(`/studies/${studyId}/sites/${edit!.id}`, body) : api.post(`/studies/${studyId}/sites`, body);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["sites"] }); toast.success("Site saved"); setEdit(null); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Enrolled sites" subtitle="Hospitals participating in the study. The 2-digit site number forms part of every screening number." icon={<Building2 className="size-4" />} action={can("study.setup") && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setEdit({ status: "ACTIVE", target_enrollment: 20 })}>Add site</Button>} />
      {isLoading ? <Spinner /> : (
        <table className="w-full">
          <thead className="bg-mist/70"><tr><th className="th">No.</th><th className="th">Site</th><th className="th">Principal investigator</th><th className="th">Location</th><th className="th">Enrolled</th><th className="th">Status</th><th className="th" /></tr></thead>
          <tbody>
            {data?.map((s) => (
              <tr key={s.id} className="border-t border-line/70">
                <td className="td font-mono font-semibold">{s.site_number}</td>
                <td className="td font-medium">{s.name}</td>
                <td className="td">{s.principal_investigator}</td>
                <td className="td text-[13px] text-slate-600">{[s.city, s.country].filter(Boolean).join(", ")}</td>
                <td className="td">{s.enrolled} / {s.target_enrollment}</td>
                <td className="td"><StatusPill status={s.status} /></td>
                <td className="td text-right">{can("study.setup") && <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEdit(s)}>Edit</Button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={edit.id ? "Edit site" : "Add site"} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()} disabled={!edit.site_number || !edit.name}>Save</Button></>}>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Site number" required hint="2 digits, e.g. 02"><input className="input font-mono" maxLength={2} value={edit.site_number ?? ""} onChange={(e) => setEdit({ ...edit, site_number: e.target.value.replace(/\D/g, "") })} /></Field>
            <Field label="Status"><select className="input" value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}><option>ACTIVE</option><option>ON_HOLD</option><option>CLOSED</option></select></Field>
            <Field label="Hospital name" required className="col-span-2"><input className="input" value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Principal investigator" className="col-span-2"><input className="input" value={edit.principal_investigator ?? ""} onChange={(e) => setEdit({ ...edit, principal_investigator: e.target.value })} /></Field>
            <Field label="City"><input className="input" value={edit.city ?? ""} onChange={(e) => setEdit({ ...edit, city: e.target.value })} /></Field>
            <Field label="Target enrollment"><input type="number" className="input" value={edit.target_enrollment ?? 20} onChange={(e) => setEdit({ ...edit, target_enrollment: Number(e.target.value) })} /></Field>
          </div>
        </Modal>
      )}
    </Card>
  );
}

interface Member {
  id: number; user_id: number; email: string; full_name: string; phone: string | null; role: string; role_name: string; site_id: number | null; site: string;
  is_active: boolean; last_login_at: string | null; access_basis: string | null; siv_date: string | null; revoked_at: string | null; revoke_reason: string | null; granted_at: string | null;
}
interface ImportResult { imported: number; valid?: number; dry_run?: boolean; errors: { row: number; email: string; error: string }[]; results?: { row: number; email: string; created: boolean; temporary_password: string | null }[] }

const SITE_ROLES = ["CRC", "INVESTIGATOR"];

export function Team() {
  const { studyId, can, me, study } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["team", studyId], queryFn: () => api.get<Member[]>(`/studies/${studyId}/team`) });
  const { data: sites = [] } = useQuery({ queryKey: ["sites", studyId], queryFn: () => api.get<Site[]>(`/studies/${studyId}/sites`) });
  const [open, setOpen] = useState(false);
  const blank = { email: "", full_name: "", phone: "", role: "CRC", site_id: "", siv_date: "", access_basis: "" };
  const [f, setF] = useState(blank);
  const [created, setCreated] = useState<{ temporary_password: string | null; mail_status: string | null; email: string } | null>(null);
  const [revokeFor, setRevokeFor] = useState<Member | null>(null);
  const [showRevoked, setShowRevoked] = useState(false);
  const [imp, setImp] = useState<ImportResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const add = useMutation({
    mutationFn: () => api.post<{ temporary_password: string | null; mail_status: string | null }>(`/studies/${studyId}/team`, {
      ...f, site_id: f.site_id ? Number(f.site_id) : null, phone: f.phone || null, full_name: f.full_name || null, siv_date: f.siv_date || null, access_basis: f.access_basis || null,
    }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ["team"] }); setOpen(false); setCreated({ ...r, email: f.email }); setF(blank); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const revoke = useMutation({
    mutationFn: (p: { id: number; reason: string }) => api.del(`/studies/${studyId}/team/${p.id}?reason=${encodeURIComponent(p.reason)}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["team"] }); toast.success("Access revoked — recorded with the revoke request"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const upload = useMutation({
    mutationFn: (file: File) => { const fd = new FormData(); fd.append("file", file); return api.upload<ImportResult>(`/studies/${studyId}/team/import`, fd); },
    onSuccess: (r) => { setImp(r); if (r.imported) qc.invalidateQueries({ queryKey: ["team"] }); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const rows = (data ?? []).filter((m) => showRevoked || m.is_active);
  const needsSite = SITE_ROLES.includes(f.role);
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="Study team"
        subtitle="Only people on the duty delegation log get access, after their Site Initiation Visit. The e-mail ID is the user name; a CRC works at one site only."
        icon={<Users className="size-4" />}
        action={can("team.manage") && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" icon={<Download className="size-3.5" />} onClick={() => download(`/studies/${studyId}/team/import-template`, `${study?.code ?? "study"}_user_access_form.csv`)}>Access form template</Button>
            <input ref={fileRef} type="file" accept=".csv,.xlsx" className="hidden" onChange={(e) => { const x = e.target.files?.[0]; if (x) upload.mutate(x); e.target.value = ""; }} />
            <Button size="sm" variant="secondary" loading={upload.isPending} icon={<FileUp className="size-3.5" />} onClick={() => fileRef.current?.click()}>Import User Access Form</Button>
            <Button size="sm" icon={<UserPlus className="size-3.5" />} onClick={() => setOpen(true)}>Add member</Button>
          </div>
        )}
      />
      <div className="flex items-center justify-end gap-2 px-6 pb-3 text-[12.5px] text-slate-500">
        <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-navy-800" checked={showRevoked} onChange={(e) => setShowRevoked(e.target.checked)} /> Show revoked access</label>
      </div>
      {isLoading ? <Spinner /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px]">
            <thead className="bg-mist/70"><tr><th className="th">Name</th><th className="th">Role</th><th className="th">Site access</th><th className="th">Access basis</th><th className="th">Last sign-in</th><th className="th">Access</th><th className="th" /></tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id} className={clsx("border-t border-line/70", !m.is_active && "bg-slate-50/70 text-slate-500")}>
                  <td className="td"><div className="font-medium">{m.full_name}</div><div className="text-[12px] text-slate-500">{m.email}</div></td>
                  <td className="td text-[13px]">{m.role_name}</td>
                  <td className="td text-[13px]">{m.site}</td>
                  <td className="td max-w-64 text-[12px]">
                    <div className="truncate" title={m.access_basis ?? ""}>{m.access_basis ?? "—"}</div>
                    {m.siv_date && <div className="text-slate-400">SIV {fmtDate(m.siv_date)}</div>}
                    {!m.is_active && m.revoke_reason && <div className="text-rose-700" title={m.revoke_reason}>Revoked {fmtDate(m.revoked_at)}: {m.revoke_reason}</div>}
                  </td>
                  <td className="td text-[12.5px] text-slate-500">{fmtDateTime(m.last_login_at)}</td>
                  <td className="td"><StatusPill status={m.is_active ? "ACTIVE" : "CANCELLED"} label={m.is_active ? "Active" : "Revoked"} /></td>
                  <td className="td text-right">{can("team.manage") && m.is_active && m.user_id !== me?.id && <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={() => setRevokeFor(m)}>Revoke</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Add study team member" subtitle="New users receive an invitation e-mail with a temporary password." footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button loading={add.isPending} onClick={() => add.mutate()} disabled={!f.email || (needsSite && !f.site_id)} icon={<Mail className="size-4" />}>Add & invite</Button></>}>
        <div className="grid grid-cols-2 gap-4">
          <Field label="E-mail (user name)" required className="col-span-2"><input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Full name" hint="Required for new users"><input className="input" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
          <Field label="Mobile number"><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Role" required>
            <select className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
              {Object.entries(me?.role_names ?? {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Site access" required={needsSite} hint={f.role === "CRC" ? "A CRC is assigned to exactly one site" : undefined}>
            <select className="input" value={f.site_id} onChange={(e) => setF({ ...f, site_id: e.target.value })}>
              <option value="">{needsSite ? "Select site…" : "All sites"}</option>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.site_number} - {s.name}</option>)}
            </select>
          </Field>
          <Field label="Site Initiation Visit date"><input className="input" type="date" value={f.siv_date} onChange={(e) => setF({ ...f, siv_date: e.target.value })} /></Field>
          <Field label="Access basis" hint="User Access Form / delegation log reference"><input className="input" value={f.access_basis} onChange={(e) => setF({ ...f, access_basis: e.target.value })} placeholder="UAF #14 · DDL v2" /></Field>
        </div>
      </Modal>
      <ReasonModalInline member={revokeFor} onClose={() => setRevokeFor(null)} onSubmit={(reason) => revoke.mutateAsync({ id: revokeFor!.id, reason })} />
      <Modal open={!!imp} onClose={() => setImp(null)} title={imp?.imported ? `Imported ${imp.imported} access request(s)` : "User Access Form not imported"} width="max-w-2xl" footer={<Button onClick={() => setImp(null)}>Done</Button>}>
        {imp?.errors.length ? (
          <div className="space-y-2">
            <p className="text-sm text-slate-600">Nothing was saved. Correct these rows and upload the form again ({imp.valid ?? 0} row(s) were valid):</p>
            <table className="w-full"><thead className="bg-mist/70"><tr><th className="th">Row</th><th className="th">E-mail</th><th className="th">Problem</th></tr></thead>
              <tbody>{imp.errors.map((e) => <tr key={e.row} className="border-t border-line/70"><td className="td">{e.row}</td><td className="td text-[12.5px]">{e.email}</td><td className="td text-[12.5px] text-critical">{e.error}</td></tr>)}</tbody>
            </table>
          </div>
        ) : (
          <table className="w-full"><thead className="bg-mist/70"><tr><th className="th">Row</th><th className="th">E-mail</th><th className="th">Result</th></tr></thead>
            <tbody>{imp?.results?.map((r) => <tr key={r.row} className="border-t border-line/70"><td className="td">{r.row}</td><td className="td text-[12.5px]">{r.email}</td><td className="td text-[12.5px]">{r.created ? (r.temporary_password ? <>Invited · one-time password <code className="rounded bg-mist px-1.5">{r.temporary_password}</code></> : "Invited by e-mail") : "Role granted to existing user"}</td></tr>)}</tbody>
          </table>
        )}
      </Modal>
      <Modal open={!!created} onClose={() => setCreated(null)} title="Member added" footer={<Button onClick={() => setCreated(null)}>Done</Button>}>
        {created?.temporary_password ? (
          <div className="space-y-3 text-sm">
            <p>SMTP is not configured, so the invitation is in the outbox (Administration → E-mail outbox). Share this one-time password with <b>{created.email}</b> through a secure channel:</p>
            <div className="rounded-2xl bg-mist p-4 text-center font-mono text-lg font-semibold">{created.temporary_password}</div>
            <p className="text-[12.5px] text-slate-500">The user must change it at first sign-in.</p>
          </div>
        ) : (
          <p className="text-sm">{created?.mail_status === "SENT" ? "The invitation e-mail has been sent." : "The existing user has been granted the role."}</p>
        )}
      </Modal>
    </Card>
  );
}

function ReasonModalInline({ member, onClose, onSubmit }: { member: Member | null; onClose: () => void; onSubmit: (reason: string) => Promise<unknown> }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setReason(""), [member]);
  return (
    <Modal
      open={!!member}
      onClose={onClose}
      title="User Access Revoke"
      subtitle={member ? `${member.full_name} · ${member.role_name} · ${member.site}` : undefined}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" loading={busy} disabled={reason.trim().length < 5} onClick={async () => { setBusy(true); try { await onSubmit(reason.trim()); onClose(); } finally { setBusy(false); } }}>Revoke access</Button></>}
    >
      <Field label="Reason / revoke request reference" required hint="Kept with the access record; auditors review it with the user list.">
        <textarea className="input min-h-24" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. CRC left the site — Access Revoke Form #7 received 26-Nov-2026" />
      </Field>
    </Modal>
  );
}

export function CreateStudy({ onClose }: { onClose: () => void }) {
  const { refreshMe, setStudyId } = useAuth();
  const [f, setF] = useState({ code: "", number: "", title: "", phase: "III", blinding: "DOUBLE", target_enrollment: 100, sponsor: "" });
  const m = useMutation({
    mutationFn: () => api.post<Study>("/studies", f),
    onSuccess: async (s) => { await refreshMe(); setStudyId(s.id); toast.success("Study created in the design environment"); onClose(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Modal open onClose={onClose} title="Create study" subtitle="The study starts in the database builder (design) environment." footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()} disabled={!f.code || f.number.length !== 4 || !f.title}>Create</Button></>}>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Study code" required><input className="input font-mono" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="ABC/II/XYZ/01/2026" /></Field>
        <Field label="Study number" required hint="4 digits"><input className="input font-mono" maxLength={4} value={f.number} onChange={(e) => setF({ ...f, number: e.target.value.replace(/\D/g, "") })} /></Field>
        <Field label="Title" required className="col-span-2"><textarea className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Phase"><select className="input" value={f.phase} onChange={(e) => setF({ ...f, phase: e.target.value })}>{["I", "II", "III", "IV", "BA/BE"].map((p) => <option key={p}>{p}</option>)}</select></Field>
        <Field label="Blinding"><select className="input" value={f.blinding} onChange={(e) => setF({ ...f, blinding: e.target.value })}><option value="OPEN">Open label</option><option value="SINGLE">Single-blind</option><option value="DOUBLE">Double-blind</option></select></Field>
        <Field label="Sponsor"><input className="input" value={f.sponsor} onChange={(e) => setF({ ...f, sponsor: e.target.value })} /></Field>
        <Field label="Target enrollment"><input type="number" className="input" value={f.target_enrollment} onChange={(e) => setF({ ...f, target_enrollment: Number(e.target.value) })} /></Field>
      </div>
    </Modal>
  );
}
