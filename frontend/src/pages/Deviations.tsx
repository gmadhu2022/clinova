import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Plus, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, Empty, Field, Modal, PageHeader, Spinner, StatusPill, Tabs } from "../components/ui";
import { api, errMsg } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fmtDate, titleCase } from "../lib/format";
import type { SubjectSummary } from "../lib/types";

interface Dev {
  id: number; subject_id: number; screening_number: string; visit: string | null; category: string; severity: string; description: string;
  status: string; is_auto: boolean; site_response: string | null; corrective_action: string | null; created_at: string; closed_at: string | null;
}
const CATS = ["VISIT_MISSED", "OUT_OF_WINDOW", "ELIGIBILITY", "IP", "CONSENT", "PROCEDURE", "OTHER"];

export default function Deviations() {
  const { studyId, study, can } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"" | "OPEN" | "RESPONDED" | "CLOSED">("");
  const [raise, setRaise] = useState(false);
  const [act, setAct] = useState<{ d: Dev; action: "RESPOND" | "CLOSE" | "REOPEN" } | null>(null);
  const { data, isLoading } = useQuery({ queryKey: ["deviations", studyId], queryFn: () => api.get<Dev[]>(`/studies/${studyId}/deviations`), enabled: !!studyId });
  const rows = (data ?? []).filter((d) => !tab || d.status === tab);
  const n = (s: string) => (data ?? []).filter((d) => d.status === s).length;
  return (
    <div>
      <PageHeader
        eyebrow={study?.code}
        title="Protocol deviations"
        subtitle="Missed visits and out-of-window visits are raised automatically. The site responds with the corrective action and the data manager or monitor closes the deviation."
        actions={can("deviation.raise") && <Button icon={<Plus className="size-4" />} onClick={() => setRaise(true)}>Report deviation</Button>}
      />
      <Tabs className="mb-4 w-fit" value={tab} onChange={setTab} tabs={[{ id: "", label: "All", count: data?.length ?? 0 }, { id: "OPEN", label: "Open", count: n("OPEN") }, { id: "RESPONDED", label: "Responded", count: n("RESPONDED") }, { id: "CLOSED", label: "Closed", count: n("CLOSED") }]} />
      {isLoading ? (
        <Spinner />
      ) : !rows.length ? (
        <Card><Empty icon={<ShieldAlert />} title="No deviations" /></Card>
      ) : (
        <div className="grid gap-3">
          {rows.map((d) => (
            <Card key={d.id} className="rise p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="grid size-10 place-items-center rounded-xl bg-rose-50 text-critical">{d.is_auto ? <Bot className="size-5" /> : <ShieldAlert className="size-5" />}</div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[13px] font-semibold">{d.screening_number}</span>
                      <StatusPill status={d.severity} />
                      <span className="text-[12px] text-slate-500">{titleCase(d.category)}{d.visit ? ` · ${d.visit}` : ""}</span>
                      {d.is_auto && <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] text-violet-800">auto-detected</span>}
                    </div>
                    <p className="mt-1.5 text-[14px]">{d.description}</p>
                    {d.site_response && (
                      <p className="mt-2 rounded-xl bg-mist px-3 py-2 text-[13px]">
                        <b>Site response:</b> {d.site_response}
                        {d.corrective_action && <><br /><b>CAPA:</b> {d.corrective_action}</>}
                      </p>
                    )}
                    <div className="mt-2 text-[11.5px] text-slate-400">Reported {fmtDate(d.created_at)}{d.closed_at && ` · closed ${fmtDate(d.closed_at)}`}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill status={d.status} />
                  {can("deviation.respond") && d.status === "OPEN" && <Button size="sm" onClick={() => setAct({ d, action: "RESPOND" })}>Respond</Button>}
                  {can("deviation.close") && d.status !== "CLOSED" && <Button size="sm" variant="secondary" onClick={() => setAct({ d, action: "CLOSE" })}>Close</Button>}
                  {can("deviation.close") && d.status === "CLOSED" && <Button size="sm" variant="ghost" onClick={() => setAct({ d, action: "REOPEN" })}>Reopen</Button>}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      {raise && <RaiseDeviation onClose={() => setRaise(false)} />}
      {act && <ActDeviation {...act} onClose={() => { setAct(null); qc.invalidateQueries({ queryKey: ["deviations"] }); }} />}
    </div>
  );
}

function RaiseDeviation({ onClose }: { onClose: () => void }) {
  const { studyId } = useAuth();
  const qc = useQueryClient();
  const { data: subjects = [] } = useQuery({ queryKey: ["subjects", studyId, "dev"], queryFn: () => api.get<SubjectSummary[]>(`/studies/${studyId}/subjects`) });
  const [f, setF] = useState({ subject_id: 0, category: "PROCEDURE", severity: "MINOR", description: "" });
  const m = useMutation({
    mutationFn: () => api.post(`/studies/${studyId}/deviations`, f),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["deviations"] }); toast.success("Deviation reported"); onClose(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Modal open onClose={onClose} title="Report protocol deviation" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={!f.subject_id || f.description.length < 5} onClick={() => m.mutate()}>Report</Button></>}>
      <div className="grid gap-4">
        <Field label="Subject" required>
          <select className="input" value={f.subject_id} onChange={(e) => setF({ ...f, subject_id: Number(e.target.value) })}>
            <option value={0}>Select subject</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.screening_number} ({s.initials})</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Category" required>
            <select className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
              {CATS.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}
            </select>
          </Field>
          <Field label="Severity" required>
            <select className="input" value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })}>
              {["MINOR", "MAJOR", "CRITICAL"].map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Description" required>
          <textarea className="input min-h-28" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

function ActDeviation({ d, action, onClose }: { d: Dev; action: "RESPOND" | "CLOSE" | "REOPEN"; onClose: () => void }) {
  const { studyId } = useAuth();
  const [text, setText] = useState("");
  const [capa, setCapa] = useState("");
  const m = useMutation({
    mutationFn: () => api.post(`/studies/${studyId}/deviations/${d.id}/action`, { action, text, corrective_action: capa || null }),
    onSuccess: () => { toast.success("Deviation updated"); onClose(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Modal open onClose={onClose} title={`${titleCase(action)} deviation`} subtitle={d.description} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={text.length < 2} onClick={() => m.mutate()}>{titleCase(action)}</Button></>}>
      <div className="grid gap-4">
        <Field label={action === "RESPOND" ? "Site response / root cause" : "Comment"} required>
          <textarea className="input min-h-24" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        {action === "RESPOND" && (
          <Field label="Corrective and preventive action (CAPA)">
            <textarea className="input min-h-20" value={capa} onChange={(e) => setCapa(e.target.value)} />
          </Field>
        )}
      </div>
    </Modal>
  );
}
