import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import {
  CalendarDays, CheckCircle2, ChevronDown, Circle, Clock, Dices, Eye, FileSignature, FileText, Lock, MessageSquareWarning,
  Plus, RefreshCcw, Search, Snowflake, XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { QueryThread } from "../components/QueryThread";
import { Button, Card, Empty, Field, Modal, Spinner, StatusPill, Tabs, useDebounced } from "../components/ui";
import { api, errMsg } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fmtDate } from "../lib/format";
import { StatusModal } from "./Subjects";
import type { QueryRow, Stage, SubjectDetail, SubjectSummary, VisitSummary } from "../lib/types";

export function SubjectList({ selected, onSelect }: { selected: number | null; onSelect: (id: number) => void }) {
  const { studyId, siteId, can } = useAuth();
  const [q, setQ] = useState("");
  const [statusFor, setStatusFor] = useState<SubjectSummary | null>(null);
  const dq = useDebounced(q);
  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ["subjects", studyId, siteId, dq, ""],
    queryFn: () => api.get<SubjectSummary[]>(`/studies/${studyId}/subjects?${new URLSearchParams({ ...(siteId ? { site_id: String(siteId) } : {}), ...(dq ? { q: dq } : {}) })}`),
    enabled: !!studyId,
  });
  const icon = (s: SubjectSummary) =>
    s.status === "COMPLETED" ? <CheckCircle2 className="size-4 text-good" /> : ["SCREEN_FAILED", "WITHDRAWN"].includes(s.status) ? <XCircle className="size-4 text-critical" /> : <Clock className="size-4 text-amber-500" />;
  return (
    <Card className="flex h-[calc(100vh-170px)] flex-col overflow-hidden">
      <div className="flex gap-2 border-b border-line p-3">
        <div className="relative flex-1">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <input className="input rounded-full pl-9" placeholder="Search patient" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <button onClick={() => refetch()} className="grid size-10 place-items-center rounded-full ring-1 ring-line hover:bg-mist" aria-label="Refresh">
          <RefreshCcw className={clsx("size-4 text-slate-500", isFetching && "animate-spin")} />
        </button>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto p-3 scroll-thin">
        {isLoading ? (
          <Spinner />
        ) : !data?.length ? (
          <Empty title="No patients" />
        ) : (
          data.map((s) => (
            <div
              key={s.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelect(s.id)}
              onKeyDown={(e) => e.key === "Enter" && onSelect(s.id)}
              className={clsx("w-full cursor-pointer rounded-2xl p-3.5 text-left ring-1 transition", selected === s.id ? "bg-navy-900/[0.04] ring-2 ring-navy-700" : "bg-white ring-line hover:bg-mist")}
            >
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-mono text-[13.5px] font-semibold">{s.screening_number}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-slate-500">
                    <span className={clsx("size-1.5 rounded-full", s.queries.open ? "bg-critical" : "bg-good")} />({s.initials})
                  </div>
                </div>
                {icon(s)}
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="flex flex-wrap items-center gap-1.5">
                  <StatusPill status={s.status} />
                  {can("data.entry") && !["COMPLETED", "WITHDRAWN", "SCREEN_FAILED"].includes(s.status) && (
                    <button
                      onClick={(e) => { e.stopPropagation(); setStatusFor(s); }}
                      className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-navy-700 ring-1 ring-line hover:bg-sky-50"
                    >
                      Change status
                    </button>
                  )}
                </span>
                <span className="text-[11px] text-slate-400">{s.progress}%</span>
              </div>
            </div>
          ))
        )}
      </div>
      {statusFor && <StatusModal subject={statusFor} onClose={() => setStatusFor(null)} />}
    </Card>
  );
}

const STAGES: { key: keyof VisitSummary["stages"]; label: string; icon: React.ReactNode }[] = [
  { key: "sdv", label: "SDV", icon: <Clock className="size-3.5" /> },
  { key: "signed", label: "PI sign off", icon: <FileSignature className="size-3.5" /> },
  { key: "frozen", label: "Freeze", icon: <Snowflake className="size-3.5" /> },
  { key: "locked", label: "Locked", icon: <Lock className="size-3.5" /> },
];
const stageText = (s: Stage, k: string) => (s === "DONE" ? "Done" : s === "PARTIAL" ? "In progress" : k === "sdv" ? "Pending" : k === "signed" ? "Waiting" : "Not yet");

function VisitCard({ v, subject }: { v: VisitSummary; subject: SubjectDetail }) {
  const nav = useNavigate();
  const { studyId, can, study } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(v.status === "ACTIVE");
  const [dateOpen, setDateOpen] = useState(false);
  const statusLabel = v.status === "NOT_DONE" ? "Not done" : v.progress === 100 ? "Completed" : v.progress > 0 ? "In process" : "Pending";
  const rand = useMutation({
    mutationFn: () => api.post(`/studies/${studyId}/subjects/${subject.id}/randomize`),
    onSuccess: () => {
      toast.success("Subject randomized");
      qc.invalidateQueries({ queryKey: ["subject"] });
      qc.invalidateQueries({ queryKey: ["subjects"] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Card className="rise overflow-hidden">
      <div className="flex flex-wrap items-center gap-4 px-5 py-4">
        <div className={clsx("grid size-11 place-items-center rounded-2xl", v.progress === 100 ? "bg-emerald-50 text-good" : v.status === "NOT_DONE" ? "bg-rose-50 text-critical" : "bg-navy-900/5 text-navy-700")}>
          <CalendarDays className="size-5" />
        </div>
        <div className="min-w-52 flex-1">
          <div className="font-semibold">
            {v.name}
            {v.occurrence > 1 && ` #${v.occurrence}`}
          </div>
          <div className="text-[12.5px] text-slate-500">
            {statusLabel} · {v.visit_date ? fmtDate(v.visit_date) : v.not_done_reason ? `Reason: ${v.not_done_reason}` : "Visit date not entered"}
          </div>
        </div>
        <div className="flex items-center gap-3 text-[12px] text-slate-500">
          <span className="font-semibold tracking-wider uppercase">Queries</span>
          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800">{v.queries.open} open</span>
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">{v.queries.answered} responded</span>
          <span className="rounded-full bg-sky-50 px-2 py-0.5 text-sky-800">{v.queries.closed} closed</span>
        </div>
        <button onClick={() => setOpen(!open)} className="rounded-full p-1.5 hover:bg-mist" aria-label="Toggle forms">
          <ChevronDown className={clsx("size-4 transition", open && "rotate-180")} />
        </button>
      </div>
      <div className="grid grid-cols-[110px_repeat(4,1fr)_70px] items-center gap-2 border-t border-line/70 px-5 py-3">
        <div className="text-[12px] font-medium text-slate-500">Progress</div>
        {STAGES.map((s) => (
          <div key={s.key} className="text-center">
            <div className={clsx("mx-auto mb-1 grid size-6 place-items-center rounded-full", v.stages[s.key] === "DONE" ? "bg-emerald-100 text-emerald-700" : v.stages[s.key] === "PARTIAL" ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-400")}>{s.icon}</div>
            <div className="text-[11.5px] font-semibold">{s.label}</div>
            <div className="text-[10.5px] text-slate-400">{stageText(v.stages[s.key], s.key)}</div>
          </div>
        ))}
        <div className="text-right text-sm font-semibold">{v.progress}%</div>
        <div className="col-span-6 h-1 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full bg-gradient-to-r from-orange-400 to-rose-500 transition-all duration-700" style={{ width: `${v.progress}%` }} />
        </div>
      </div>
      {open && (
        <div className="fade border-t border-line/70 bg-mist/40 px-5 py-4">
          {v.is_randomization_visit && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 ring-1 ring-line">
              <div className="flex items-center gap-3">
                <span className="rounded-full bg-navy-900 px-2.5 py-0.5 text-[11px] font-semibold text-white">IWRS</span>
                {subject.randomization_number ? (
                  <span className="text-[13px]">
                    Randomized <b className="font-mono">{subject.randomization_number}</b> · kit <b className="font-mono">{subject.kit_number}</b> · arm {subject.arm}
                  </span>
                ) : (
                  <span className="text-[13px] text-slate-500">Subject not yet randomized</span>
                )}
              </div>
              {!subject.randomization_number && can("subject.randomize") && (
                <Button size="sm" variant="gradient" icon={<Dices className="size-3.5" />} loading={rand.isPending} onClick={() => rand.mutate()}>
                  Randomize now
                </Button>
              )}
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {v.forms.map((f) => (
              <button key={f.id} onClick={() => nav(`/ecrf/form/${f.id}`)} className="group flex items-center gap-3 rounded-2xl bg-white px-4 py-3 text-left ring-1 ring-line transition hover:-translate-y-0.5 hover:shadow-lift">
                <FileText className="size-4 text-navy-600" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-medium">{f.name}</div>
                  <div className="mt-1 flex items-center gap-2">
                    <StatusPill status={f.status} />
                    {f.queries.open + f.queries.answered > 0 && (
                      <span className="flex items-center gap-1 text-[11px] text-amber-700">
                        <MessageSquareWarning className="size-3" />
                        {f.queries.open + f.queries.answered}
                      </span>
                    )}
                  </div>
                </div>
                <span className="font-mono text-[10.5px] text-slate-400">{f.short_name}</span>
              </button>
            ))}
          </div>
          {can("data.entry") && study && ["UAT", "LIVE"].includes(study.status) && (
            <div className="mt-3 flex justify-end">
              <Button size="sm" variant="ghost" onClick={() => setDateOpen(true)} icon={<CalendarDays className="size-3.5" />}>
                Visit date / not done
              </Button>
            </div>
          )}
        </div>
      )}
      {dateOpen && <VisitDateModal v={v} onClose={() => setDateOpen(false)} />}
    </Card>
  );
}

function VisitDateModal({ v, onClose }: { v: VisitSummary; onClose: () => void }) {
  const { studyId } = useAuth();
  const qc = useQueryClient();
  const [date, setDate] = useState(v.visit_date ?? "");
  const [nd, setNd] = useState(v.status === "NOT_DONE");
  const [ndReason, setNdReason] = useState(v.not_done_reason ?? "");
  const [reason, setReason] = useState("");
  const m = useMutation({
    mutationFn: () => api.patch(`/studies/${studyId}/visits/${v.id}`, { visit_date: nd ? null : date || null, not_done: nd, not_done_reason: nd ? ndReason : null, reason: reason || null }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["subject"] });
      toast.success("Visit updated");
      onClose();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Modal open onClose={onClose} title={v.name} subtitle="Visit dates outside the protocol window raise a protocol deviation automatically." footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => m.mutate()} loading={m.isPending}>Save</Button></>}>
      <div className="space-y-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-navy-800" checked={nd} onChange={(e) => setNd(e.target.checked)} /> Visit not done
        </label>
        {nd ? (
          <Field label="If not done, specify the reason" required>
            <input className="input" value={ndReason} onChange={(e) => setNdReason(e.target.value)} />
          </Field>
        ) : (
          <Field label="Date of visit">
            <input type="date" className="input" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} />
          </Field>
        )}
        {v.visit_date && (
          <Field label="Reason for change" required>
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

export default function DataEntry() {
  const [params, setParams] = useSearchParams();
  const selected = Number(params.get("subject")) || null;
  const { studyId, can } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"visits" | "queries">("visits");
  const [addOpen, setAddOpen] = useState(false);
  const { data: s, isLoading } = useQuery({
    queryKey: ["subject", studyId, selected],
    queryFn: () => api.get<SubjectDetail>(`/studies/${studyId}/subjects/${selected}`),
    enabled: !!studyId && !!selected,
  });
  const { data: queries } = useQuery({
    queryKey: ["queries", studyId, "subject", selected],
    queryFn: () => api.get<QueryRow[]>(`/studies/${studyId}/queries?subject_id=${selected}`),
    enabled: !!selected && tab === "queries",
  });
  useEffect(() => setTab("visits"), [selected]);
  const activate = useMutation({
    mutationFn: (visit_def_id: number) => api.post(`/studies/${studyId}/subjects/${selected}/visits`, { visit_def_id }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["subject"] });
      setAddOpen(false);
      toast.success("Visit activated");
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  return (
    <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
      <SubjectList selected={selected} onSelect={(id) => setParams({ subject: String(id) })} />
      <div className="min-w-0">
        {!selected ? (
          <Card className="grid h-[calc(100vh-170px)] place-items-center">
            <Empty icon={<Eye />} title="Select a patient" text="Choose a patient from the list to view and fill CRF data." />
          </Card>
        ) : isLoading || !s ? (
          <Spinner />
        ) : (
          <div className="space-y-4">
            <Card className="rise p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-3">
                    <h2 className="font-mono text-2xl font-semibold">{s.screening_number}</h2>
                    <span className="text-[13px] text-slate-500">Site {s.site}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <StatusPill status={s.status} />
                    {s.randomization_number && <span className="rounded-full bg-navy-900/5 px-2.5 py-0.5 font-mono text-[11.5px]">{s.randomization_number} · {s.arm}</span>}
                    {s.deviations > 0 && <StatusPill status="MAJOR" label={`${s.deviations} open deviation${s.deviations > 1 ? "s" : ""}`} />}
                  </div>
                  <p className="mt-2 text-[13px] text-slate-500">Select a visit to fill CRF data</p>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <div className="flex items-center gap-2 text-[12px]">
                    <span className="font-semibold tracking-wider text-slate-400 uppercase">Status</span>
                    {[["Pending", "bg-critical"], ["In process", "bg-amber-500"], ["Completed", "bg-good"]].map(([l, c]) => (
                      <span key={l} className="flex items-center gap-1.5 rounded-full px-2.5 py-1 ring-1 ring-line">
                        <Circle className={clsx("size-2 rounded-full", c)} /> {l}
                      </span>
                    ))}
                  </div>
                  <div className="text-[12px] text-slate-500">
                    {s.forms_done}/{s.forms_total} forms complete · {s.forms_locked} locked
                  </div>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <Tabs
                  value={tab}
                  onChange={setTab}
                  tabs={[
                    { id: "visits", label: "Visits", count: s.visits.length },
                    { id: "queries", label: "Query management", count: s.queries.open + s.queries.answered },
                  ]}
                />
                {can("data.entry") && s.available_visits.length > 0 && (
                  <div className="relative">
                    <Button variant="secondary" size="sm" icon={<Plus className="size-3.5" />} onClick={() => setAddOpen(!addOpen)}>
                      Add visit type
                    </Button>
                    {addOpen && (
                      <div className="rise absolute right-0 z-20 mt-2 w-72 rounded-2xl bg-white p-1.5 shadow-2xl ring-1 ring-line">
                        {s.available_visits.map((v) => (
                          <button key={v.id} onClick={() => activate.mutate(v.id)} className="w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-mist">
                            {v.name}
                            {v.visit_type === "UNSCHEDULED" && <span className="ml-1 text-[11px] text-slate-400">(unscheduled)</span>}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </Card>
            {tab === "visits" ? (
              <>
                <h3 className="px-1 pt-1 text-[15px] font-semibold">Available visits</h3>
                {s.visits.map((v) => (
                  <VisitCard key={v.id} v={v} subject={s} />
                ))}
              </>
            ) : (
              <div className="space-y-3">
                {!queries?.length ? (
                  <Card>
                    <Empty icon={<MessageSquareWarning />} title="No queries for this subject" />
                  </Card>
                ) : (
                  queries.map((q) => (
                    <div key={q.id}>
                      <div className="mb-1 px-1 text-[12px] text-slate-500">
                        {q.visit} · {q.form}
                      </div>
                      <QueryThread q={q} />
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
