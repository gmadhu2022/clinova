import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { CheckCircle2, ClipboardCheck, ExternalLink, FileSignature, Lock, Snowflake } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ESignModal } from "../components/ESign";
import { Button, Card, Empty, PageHeader, Spinner, StatusPill, Tabs } from "../components/ui";
import { api, errMsg } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fmtDateTime } from "../lib/format";

interface Row { id: number; status: string; subject_id: number; screening_number: string; visit: string; form: string; short_name: string; open_queries: number; submitted_at: string | null; updated_at: string }
type Stage = "SUBMITTED" | "SDV" | "SIGNED" | "FROZEN" | "LOCKED";

const STAGE_INFO: Record<Stage, { label: string; action?: string; perm?: string; sign?: boolean; icon: React.ReactNode; next: string }> = {
  SUBMITTED: { label: "Awaiting SDV", action: "SDV", perm: "review.sdv", icon: <CheckCircle2 className="size-4" />, next: "Mark SDV complete" },
  SDV: { label: "Awaiting PI signature", action: "SIGN", perm: "review.sign", sign: true, icon: <FileSignature className="size-4" />, next: "Sign as investigator" },
  SIGNED: { label: "Ready to freeze", action: "FREEZE", perm: "review.freeze", icon: <Snowflake className="size-4" />, next: "Freeze" },
  FROZEN: { label: "Ready to lock", action: "LOCK", perm: "review.lock", sign: true, icon: <Lock className="size-4" />, next: "Lock" },
  LOCKED: { label: "Locked", icon: <Lock className="size-4" />, next: "" },
};

export default function Review() {
  const { studyId, siteId, study, can } = useAuth();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [stage, setStage] = useState<Stage>("SUBMITTED");
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [signOpen, setSignOpen] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ["review", studyId, siteId],
    queryFn: () => api.get<Row[]>(`/studies/${studyId}/review/queue${siteId ? `?site_id=${siteId}` : ""}`),
    enabled: !!studyId,
  });
  const rows = useMemo(() => (data ?? []).filter((r) => r.status === stage), [data, stage]);
  const info = STAGE_INFO[stage];
  const allowed = !!info.perm && can(info.perm);
  const run = useMutation({
    mutationFn: (password?: string) => api.post<{ results: { id: number; ok: boolean; error?: string }[]; done: number }>(`/studies/${studyId}/review`, { form_instance_ids: [...sel], action: info.action, password }),
    onSuccess: (r) => {
      const failed = r.results.filter((x) => !x.ok);
      toast.success(`${r.done} form${r.done === 1 ? "" : "s"} updated`, { description: failed.length ? `${failed.length} skipped: ${failed[0].error}` : undefined });
      setSel(new Set());
      qc.invalidateQueries({ queryKey: ["review"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const count = (s: Stage) => (data ?? []).filter((r) => r.status === s).length;
  const toggleAll = () => setSel(sel.size === rows.length ? new Set() : new Set(rows.filter((r) => !r.open_queries || stage === "SUBMITTED").map((r) => r.id)));

  return (
    <div>
      <PageHeader eyebrow={study?.code} title="Review & sign-off" subtitle="Source data verification by the monitor, investigator e-signature, then freeze and lock by data management. Any data change after review resets SDV and signature automatically." />
      <Tabs
        className="mb-5 w-fit"
        value={stage}
        onChange={(s) => (setStage(s), setSel(new Set()))}
        tabs={(Object.keys(STAGE_INFO) as Stage[]).map((s) => ({ id: s, label: STAGE_INFO[s].label, count: count(s) }))}
      />
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
          <div className="flex items-center gap-2 text-sm">
            <ClipboardCheck className="size-4 text-navy-700" />
            {sel.size} selected
            {!allowed && info.action && <span className="text-[12.5px] text-slate-500">· your role cannot perform this step</span>}
          </div>
          {info.action && (
            <Button
              variant={info.sign ? "gradient" : "primary"}
              icon={info.icon}
              disabled={!allowed || !sel.size}
              loading={run.isPending}
              onClick={() => (info.sign ? setSignOpen(true) : run.mutate(undefined))}
            >
              {info.next} ({sel.size})
            </Button>
          )}
        </div>
        {isLoading ? (
          <Spinner />
        ) : !rows.length ? (
          <Empty icon={<ClipboardCheck />} title="Nothing in this stage" />
        ) : (
          <table className="w-full">
            <thead className="bg-mist/70">
              <tr>
                <th className="th w-10">
                  <input type="checkbox" className="size-4 accent-navy-800" checked={sel.size > 0 && sel.size === rows.length} onChange={toggleAll} disabled={!allowed} />
                </th>
                <th className="th">Subject</th>
                <th className="th">Visit</th>
                <th className="th">Form</th>
                <th className="th">Status</th>
                <th className="th">Queries</th>
                <th className="th">Last updated</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={clsx("border-t border-line/70", sel.has(r.id) && "bg-navy-900/[0.03]")}>
                  <td className="td">
                    <input
                      type="checkbox"
                      className="size-4 accent-navy-800"
                      disabled={!allowed}
                      checked={sel.has(r.id)}
                      onChange={(e) => {
                        const n = new Set(sel);
                        e.target.checked ? n.add(r.id) : n.delete(r.id);
                        setSel(n);
                      }}
                    />
                  </td>
                  <td className="td font-mono text-[13px] font-semibold">{r.screening_number}</td>
                  <td className="td text-[13px]">{r.visit}</td>
                  <td className="td text-[13px] font-medium">{r.form}</td>
                  <td className="td"><StatusPill status={r.status} /></td>
                  <td className="td">{r.open_queries ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[12px] text-amber-800">{r.open_queries} unresolved</span> : <span className="text-[12px] text-slate-400">none</span>}</td>
                  <td className="td text-[12.5px] text-slate-500">{fmtDateTime(r.updated_at)}</td>
                  <td className="td text-right">
                    <Button size="sm" variant="ghost" icon={<ExternalLink className="size-3.5" />} onClick={() => nav(`/ecrf/form/${r.id}`)}>View</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <ESignModal
        open={signOpen}
        onClose={() => setSignOpen(false)}
        title={stage === "SDV" ? "Investigator signature" : "Lock CRFs"}
        meaning={stage === "SDV" ? `I have reviewed the data in ${sel.size} CRF(s) and confirm it is accurate and complete` : `${sel.size} CRF(s) are final and locked for analysis`}
        onSign={async (pw) => {
          await run.mutateAsync(pw);
        }}
      />
    </div>
  );
}
