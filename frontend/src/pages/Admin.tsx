import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Mail, Plus, ShieldCheck, Unlock, UserCog } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, CardHeader, Drawer, Field, Modal, PageHeader, Spinner, StatusPill, Tabs, Toggle } from "../components/ui";
import { api, errMsg } from "../lib/api";
import { fmtDateTime } from "../lib/format";

interface U { id: number; email: string; full_name: string; phone: string | null; organization: string | null; is_active: boolean; is_superuser: boolean; must_change_password: boolean; locked: boolean; last_login_at: string | null; memberships: { study_id: number; role: string }[] }
interface Mail { id: number; to: string; subject: string; body: string; status: string; error: string | null; created_at: string }

export default function Admin() {
  const [tab, setTab] = useState<"users" | "mail" | "compliance">("users");
  return (
    <div>
      <PageHeader eyebrow="System" title="Administration" subtitle="User accounts, outgoing e-mail and Part 11 controls." />
      <Tabs className="mb-5 w-fit" value={tab} onChange={setTab} tabs={[{ id: "users", label: "Users" }, { id: "mail", label: "E-mail outbox" }, { id: "compliance", label: "21 CFR Part 11 controls" }]} />
      {tab === "users" ? <Users /> : tab === "mail" ? <Outbox /> : <Compliance />}
    </div>
  );
}

function Users() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["users"], queryFn: () => api.get<U[]>("/admin/users") });
  const [create, setCreate] = useState(false);
  const [f, setF] = useState({ email: "", full_name: "", phone: "", organization: "", is_superuser: false });
  const [temp, setTemp] = useState<string | null>(null);
  const [deact, setDeact] = useState<U | null>(null);
  const [reason, setReason] = useState("");
  const inv = () => qc.invalidateQueries({ queryKey: ["users"] });
  const add = useMutation({
    mutationFn: () => api.post<{ temporary_password: string | null }>("/admin/users", { ...f, phone: f.phone || null, organization: f.organization || null, send_invite: true }),
    onSuccess: (r) => { inv(); setCreate(false); setTemp(r.temporary_password); toast.success("User created"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const unlock = useMutation({ mutationFn: (id: number) => api.post(`/admin/users/${id}/unlock`), onSuccess: () => { inv(); toast.success("Account unlocked"); } });
  const reset = useMutation({ mutationFn: (id: number) => api.post<{ temporary_password: string | null }>(`/admin/users/${id}/reset-password`), onSuccess: (r) => { inv(); setTemp(r.temporary_password); toast.success("Password reset"); } });
  const toggle = useMutation({
    mutationFn: () => api.patch(`/admin/users/${deact!.id}`, { is_active: !deact!.is_active, reason }),
    onSuccess: () => { inv(); setDeact(null); setReason(""); toast.success("User updated"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Card className="overflow-hidden">
      <CardHeader title="User accounts" subtitle="User names are unique e-mail addresses and are never reused or reassigned." icon={<UserCog className="size-4" />} action={<Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setCreate(true)}>New user</Button>} />
      {isLoading ? <Spinner /> : (
        <table className="w-full">
          <thead className="bg-mist/70"><tr><th className="th">User</th><th className="th">Organization</th><th className="th">Studies</th><th className="th">Last sign-in</th><th className="th">Status</th><th className="th" /></tr></thead>
          <tbody>
            {data?.map((u) => (
              <tr key={u.id} className="border-t border-line/70">
                <td className="td"><div className="font-medium">{u.full_name}{u.is_superuser && <span className="ml-2 rounded-full bg-violet-50 px-2 text-[11px] text-violet-800">sysadmin</span>}</div><div className="text-[12px] text-slate-500">{u.email}</div></td>
                <td className="td text-[13px]">{u.organization ?? "—"}</td>
                <td className="td text-[12px] text-slate-500">{[...new Set(u.memberships.map((m) => m.role))].join(", ") || "—"}</td>
                <td className="td text-[12.5px]">{fmtDateTime(u.last_login_at)}</td>
                <td className="td">{u.locked ? <StatusPill status="CRITICAL" label="Locked" /> : !u.is_active ? <StatusPill status="CANCELLED" label="Deactivated" /> : u.must_change_password ? <StatusPill status="PENDING" label="Password change due" /> : <StatusPill status="ACTIVE" />}</td>
                <td className="td whitespace-nowrap text-right">
                  {u.locked && <Button size="sm" variant="ghost" icon={<Unlock className="size-3.5" />} onClick={() => unlock.mutate(u.id)}>Unlock</Button>}
                  <Button size="sm" variant="ghost" icon={<KeyRound className="size-3.5" />} onClick={() => reset.mutate(u.id)}>Reset</Button>
                  <Button size="sm" variant="ghost" onClick={() => setDeact(u)}>{u.is_active ? "Deactivate" : "Activate"}</Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Modal open={create} onClose={() => setCreate(false)} title="New user" footer={<><Button variant="secondary" onClick={() => setCreate(false)}>Cancel</Button><Button loading={add.isPending} disabled={!f.email || !f.full_name} onClick={() => add.mutate()}>Create & invite</Button></>}>
        <div className="grid grid-cols-2 gap-4">
          <Field label="E-mail" required className="col-span-2"><input className="input" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Full name" required><input className="input" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
          <Field label="Mobile"><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Organization" className="col-span-2"><input className="input" value={f.organization} onChange={(e) => setF({ ...f, organization: e.target.value })} /></Field>
          <div className="col-span-2"><Toggle checked={f.is_superuser} onChange={(v) => setF({ ...f, is_superuser: v })} label="System administrator" /></div>
        </div>
      </Modal>
      <Modal open={!!temp} onClose={() => setTemp(null)} title="Temporary password" footer={<Button onClick={() => setTemp(null)}>Done</Button>}>
        <p className="text-sm">SMTP is not configured. Share this one-time password through a secure channel; it must be changed at first sign-in.</p>
        <div className="mt-3 rounded-2xl bg-mist p-4 text-center font-mono text-lg font-semibold">{temp}</div>
      </Modal>
      <Modal open={!!deact} onClose={() => setDeact(null)} title={`${deact?.is_active ? "Deactivate" : "Activate"} ${deact?.full_name}`} footer={<><Button variant="secondary" onClick={() => setDeact(null)}>Cancel</Button><Button variant={deact?.is_active ? "danger" : "primary"} disabled={reason.length < 3} loading={toggle.isPending} onClick={() => toggle.mutate()}>Confirm</Button></>}>
        <Field label="Reason" required><textarea className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </Modal>
    </Card>
  );
}

function Outbox() {
  const { data, isLoading } = useQuery({ queryKey: ["outbox"], queryFn: () => api.get<Mail[]>("/admin/outbox") });
  const [open, setOpen] = useState<Mail | null>(null);
  return (
    <Card className="overflow-hidden">
      <CardHeader title="E-mail outbox" subtitle="Invitations, release approvals and go-live notices. Set SMTP_HOST to deliver; otherwise messages are kept here." icon={<Mail className="size-4" />} />
      {isLoading ? <Spinner /> : (
        <table className="w-full">
          <thead className="bg-mist/70"><tr><th className="th">To</th><th className="th">Subject</th><th className="th">Status</th><th className="th">Created</th></tr></thead>
          <tbody>
            {data?.map((m) => (
              <tr key={m.id} onClick={() => setOpen(m)} className="cursor-pointer border-t border-line/70 hover:bg-mist/60">
                <td className="td text-[13px]">{m.to}</td>
                <td className="td text-[13px] font-medium">{m.subject}</td>
                <td className="td"><StatusPill status={m.status === "SENT" ? "ACTIVE" : m.status === "FAILED" ? "CRITICAL" : "DRAFT"} label={m.status.toLowerCase()} /></td>
                <td className="td text-[12.5px]">{fmtDateTime(m.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Drawer open={!!open} onClose={() => setOpen(null)} title={open?.subject} subtitle={`To ${open?.to}`}>
        <pre className="p-6 font-sans text-[13.5px] whitespace-pre-wrap">{open?.body}</pre>
      </Drawer>
    </Card>
  );
}

function Compliance() {
  const items = [
    ["11.10(a) Validation", "Workflow rules enforced server-side; release readiness checks; UAT environment separated from production."],
    ["11.10(b) Accurate copies", "CSV exports of data, queries and audit trail; printable CRF PDF per form."],
    ["11.10(c) Record protection", "PostgreSQL storage; frozen and locked forms are read-only; design changes blocked outside the design environment."],
    ["11.10(d) Limited access", "Unique user names, bcrypt password hashing, role-based access per study and site, account lockout after 5 failures."],
    ["11.10(e) Audit trail", "Append-only, SHA-256 hash-chained trail recording user, UTC time, old value, new value and reason; integrity verification on demand."],
    ["11.10(f) Operational checks", "Enforced sequence: submit → SDV → PI signature → freeze → lock. Data change after review resets SDV and signature."],
    ["11.10(g) Authority checks", "Every API call checks the user's study role and site assignment."],
    ["11.50 Signature manifestation", "Signer name, date/time and meaning shown and stored with every e-signature, with a manifest hash."],
    ["11.70 Signature linking", "Signatures are bound to the signed record (entity id) and cannot be copied or transferred."],
    ["11.200 E-signature components", "Signing requires re-entry of the password by the authenticated user."],
    ["11.300 Password controls", "Complexity, 90-day expiry, history of 5, forced change of temporary passwords, idle sign-out."],
  ];
  return (
    <Card>
      <CardHeader title="21 CFR Part 11 control map" subtitle="How Clinova implements each requirement" icon={<ShieldCheck className="size-4" />} />
      <ul className="grid gap-3 px-6 pb-6 md:grid-cols-2">
        {items.map(([t, d]) => (
          <li key={t} className="rounded-2xl bg-mist p-4">
            <div className="flex items-center gap-2 text-[13.5px] font-semibold"><ShieldCheck className="size-4 text-good" /> {t}</div>
            <p className="mt-1 text-[13px] text-slate-600">{d}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
