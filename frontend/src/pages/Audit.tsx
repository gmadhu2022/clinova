import { useQuery } from "@tanstack/react-query";
import { Download, Filter, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, Empty, PageHeader, Spinner, useDebounced } from "../components/ui";
import { api, download, errMsg } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fmtDateTime, titleCase } from "../lib/format";
import type { AuditRow } from "../lib/types";

export default function Audit() {
  const { studyId, study, me, can } = useAuth();
  const [action, setAction] = useState("");
  const [user, setUser] = useState("");
  const [page, setPage] = useState(0);
  const du = useDebounced(user);
  const { data, isLoading } = useQuery({
    queryKey: ["audit", studyId, action, du, page],
    queryFn: () => api.get<{ total: number; rows: AuditRow[]; actions: string[] }>(`/studies/${studyId}/audit?${new URLSearchParams({ ...(action ? { action } : {}), ...(du ? { user: du } : {}), limit: "100", offset: String(page * 100) })}`),
    enabled: !!studyId,
  });
  const verify = async () => {
    try {
      const r = await api.get<{ valid: boolean; checked: number; broken_at: number | null }>("/admin/audit/verify");
      r.valid ? toast.success(`Audit chain intact — ${r.checked} records verified`) : toast.error(`Audit chain broken at record #${r.broken_at}`);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  return (
    <div>
      <PageHeader
        eyebrow={study?.code}
        title="Audit trail"
        subtitle="Secure, computer-generated, time-stamped record of every create, modify and delete action, with who, when, old value, new value and reason. Records are append-only and SHA-256 hash-chained."
        actions={
          <>
            {me?.is_superuser && <Button variant="secondary" icon={<ShieldCheck className="size-4" />} onClick={verify}>Verify integrity</Button>}
            {can("report.export") && <Button variant="secondary" icon={<Download className="size-4" />} onClick={() => download(`/studies/${studyId}/exports/audit.csv`, "audit_trail.csv")}>Export CSV</Button>}
          </>
        }
      />
      <Card className="mb-4 flex flex-wrap items-center gap-3 p-3">
        <Filter className="ml-2 size-4 text-slate-400" />
        <select className="input w-64 rounded-full" value={action} onChange={(e) => (setAction(e.target.value), setPage(0))}>
          <option value="">All actions</option>
          {data?.actions.map((a) => <option key={a} value={a}>{titleCase(a)}</option>)}
        </select>
        <input className="input w-64 rounded-full" placeholder="Filter by user" value={user} onChange={(e) => (setUser(e.target.value), setPage(0))} />
        <span className="ml-auto pr-3 text-[12.5px] text-slate-500">{data?.total ?? 0} records</span>
      </Card>
      <Card className="overflow-hidden">
        {isLoading ? <Spinner /> : !data?.rows.length ? <Empty title="No records" /> : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-mist/70"><tr><th className="th">Timestamp</th><th className="th">User</th><th className="th">Action</th><th className="th">Subject</th><th className="th">Field</th><th className="th">Old → new</th><th className="th">Reason</th><th className="th">Hash</th></tr></thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className="border-t border-line/70 align-top hover:bg-mist/50">
                    <td className="td text-[12px] whitespace-nowrap text-slate-600">{fmtDateTime(r.ts)}</td>
                    <td className="td text-[12.5px]">{r.user}</td>
                    <td className="td text-[12.5px] font-medium whitespace-nowrap">{titleCase(r.action)}</td>
                    <td className="td font-mono text-[12px]">{r.subject ?? "—"}</td>
                    <td className="td font-mono text-[12px]">{r.field ?? "—"}</td>
                    <td className="td max-w-xs text-[12.5px]">
                      {r.old_value !== null && <span className="text-rose-700 line-through decoration-rose-300">{r.old_value.slice(0, 80)}</span>}
                      {r.old_value !== null && r.new_value !== null && <span className="text-slate-400"> → </span>}
                      {r.new_value !== null && <span className="text-emerald-800">{r.new_value.slice(0, 80)}</span>}
                    </td>
                    <td className="td max-w-xs text-[12.5px] text-slate-600">{r.reason ?? ""}</td>
                    <td className="td font-mono text-[10.5px] text-slate-400" title={r.hash}>{r.hash.slice(0, 10)}…</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {data && data.total > 100 && (
        <div className="mt-4 flex justify-end gap-2">
          <Button size="sm" variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
          <Button size="sm" variant="secondary" disabled={(page + 1) * 100 >= data.total} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
    </div>
  );
}
