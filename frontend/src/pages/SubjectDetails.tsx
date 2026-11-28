import { useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { ArrowLeft, ChevronRight, Dices, FileCheck2, Flag, Footprints, SquarePen } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Button, Drawer, Empty, Spinner, StatusPill } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fmtDate, fmtDateTime } from "../lib/format";
import type { QueryCounts, SubjectDetail, VisitSummary } from "../lib/types";
import { LEGEND, RandomizeModal, StatusModal } from "./Subjects";

const SECTION_STATUS: Record<string, string> = {
  NOT_STARTED: "Not started", INCOMPLETE: "Incomplete", SUBMITTED: "Submitted", SDV: "SDV done", SIGNED: "PI signed", FROZEN: "Frozen", LOCKED: "Locked",
};
const DONE = ["SUBMITTED", "SDV", "SIGNED", "FROZEN", "LOCKED"];

/** Visit-level icon in the subject header, using the Legend (ECRF) meanings. */
function visitLegend(v: VisitSummary) {
  if (v.status === "NOT_DONE") return LEGEND.NOT_DONE;
  const st = v.forms.map((f) => f.status);
  if (st.length && st.every((s) => s === "LOCKED")) return LEGEND.LOCKED;
  if (st.length && st.every((s) => ["SIGNED", "FROZEN", "LOCKED"].includes(s))) return LEGEND.PI_REVIEWED;
  if (st.length && st.every((s) => ["SDV", "SIGNED", "FROZEN", "LOCKED"].includes(s))) return LEGEND.SDV;
  if (st.length && st.every((s) => DONE.includes(s))) return LEGEND.SUBMITTED;
  return LEGEND.INCOMPLETE;
}

const pair = (a = 0, b = 0) => `${a} - ${b}`;
const sysUser = (q: QueryCounts, k: "open" | "answered") => pair(q[`system_${k}`], q[`user_${k}`]);

/** Octalsoft "Subject Details": header, visits on the left, panels and the CRF Section table on the right. */
export default function SubjectDetails() {
  const { subjectId } = useParams();
  const id = Number(subjectId);
  const nav = useNavigate();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const { studyId, study, can } = useAuth();
  const [auditOpen, setAuditOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [randOpen, setRandOpen] = useState(false);
  const { data: s, isLoading } = useQuery({
    queryKey: ["subject", studyId, id],
    queryFn: () => api.get<SubjectDetail>(`/studies/${studyId}/subjects/${id}`),
    enabled: !!studyId && !!id,
  });
  if (isLoading || !s) return <Spinner />;
  const visit = s.visits.find((v) => String(v.id) === params.get("visit")) ?? s.visits.find((v) => v.status === "ACTIVE") ?? s.visits[0];
  const lg = visit ? visitLegend(visit) : null;
  const captureOpen = study?.status === "UAT" || study?.status === "LIVE";
  const rows: VisitSummary["forms"][] = [];
  if (visit) for (let i = 0; i < visit.forms.length; i += 2) rows.push(visit.forms.slice(i, i + 2));

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-1.5 text-[14px] text-slate-500">
        <button className="font-medium text-navy-800 hover:underline" onClick={() => nav("/subjects")}>{study?.code}: Subject Matrix</button>
        <ChevronRight className="size-4" />
        <span className="text-ink">Subject Details</span>
        {visit && (
          <>
            <ChevronRight className="size-4" />
            <span className="text-ink uppercase">{visit.name}</span>
          </>
        )}
      </div>

      {/* Subject header with the query-flag legend */}
      <div className="mb-5 grid gap-3">
        <div className="panel overflow-x-auto">
          <table className="w-full">
            <thead className="bg-mist/60">
              <tr>
                {["Study Code", "Status", "Subject Initial", "Screening Number", "Visit Name", "Site & Doctor", "Status"].map((h, i) => (
                  <th key={i} className="th">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="td font-medium">{study?.code}</td>
                <td className="td whitespace-nowrap">{lg && <span className="flex items-center gap-1.5">{lg.icon} - {lg.label}</span>}</td>
                <td className="td font-semibold">{s.initials}</td>
                <td className="td font-mono font-semibold">{s.screening_number}</td>
                <td className="td min-w-44 text-[13px] uppercase">{visit?.name ?? "—"}</td>
                <td className="td text-[13px]">{s.site}</td>
                <td className="td"><StatusPill status={s.status} /></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="panel flex flex-wrap items-center gap-x-6 gap-y-1.5 px-5 py-2.5 text-[12.5px]">
          {[["fill-amber-400 text-amber-500", "Open Query"], ["fill-emerald-500 text-emerald-600", "Responded Query"], ["fill-sky-400 text-sky-500", "Closed Query"], ["fill-orange-400 text-orange-500", "Reopened Query"]].map(([c, l]) => (
            <span key={l} className="flex items-center gap-1.5"><Flag className={clsx("size-3.5", c)} /> - {l}</span>
          ))}
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[230px_1fr]">
        {/* Visits */}
        <div className="panel space-y-2 p-3">
          {s.visits.map((v) => (
            <button
              key={v.id}
              onClick={() => setParams({ visit: String(v.id) })}
              className={clsx(
                "w-full rounded-2xl px-3 py-3 text-center text-[13px] font-semibold tracking-wide uppercase ring-1 transition",
                v.id === visit?.id ? "bg-gradient-to-b from-sky-100 to-sky-200/70 text-navy-900 ring-sky-300 shadow-soft" : "bg-white text-navy-700 ring-line hover:bg-mist",
              )}
            >
              {v.name}
              {v.occurrence > 1 && ` #${v.occurrence}`}
              <div className="mt-1 text-[11px] font-normal tracking-normal normal-case text-slate-500">
                {v.status === "NOT_DONE" ? "Not done" : v.visit_date ? fmtDate(v.visit_date) : "Date not entered"} · {v.progress}%
              </div>
            </button>
          ))}
          <Button variant="secondary" size="sm" className="w-full" icon={<FileCheck2 className="size-3.5" />} onClick={() => nav(`/ecrf?subject=${s.id}`)}>
            eCRF data entry
          </Button>
        </div>

        {/* Selected visit */}
        {!visit ? (
          <div className="panel"><Empty title="No visit activated yet" /></div>
        ) : (
          <div className="panel">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-mist/60 px-5 py-3">
              <div className="text-[14px] font-semibold tracking-wide uppercase">{visit.name}</div>
              <div className="flex gap-2">
                {can("data.entry") && <Button size="sm" variant="secondary" icon={<SquarePen className="size-3.5" />} onClick={() => setStatusOpen(true)}>Change status</Button>}
                <Button size="sm" variant="secondary" icon={<ArrowLeft className="size-3.5" />} onClick={() => nav("/subjects")}>Back</Button>
              </div>
            </div>
            <div className="space-y-5 p-5">
              <button className="flex items-center gap-2 text-[13.5px] font-medium text-navy-800 hover:underline" onClick={() => setAuditOpen(true)}>
                Visit Status Audit <span className="grid size-7 place-items-center rounded-lg bg-white ring-1 ring-line"><Footprints className="size-4 text-rose-500" /></span>
              </button>

              {/* Panels: IWRS first, then the CRF pages linked to this visit */}
              <div className="flex flex-wrap gap-0 overflow-hidden rounded-2xl ring-1 ring-line">
                <button
                  onClick={() => (visit.is_randomization_visit && !s.randomization_number && can("subject.randomize") && captureOpen ? setRandOpen(true) : undefined)}
                  title={s.randomization_number ? `Randomized ${s.randomization_number} · kit ${s.kit_number ?? "—"}` : visit.is_randomization_visit ? "Randomize this subject (IWRS)" : "IWRS: randomization happens at the randomization visit"}
                  className="flex items-center gap-2 border-r border-line bg-gradient-to-b from-sky-50 to-sky-100 px-4 py-2.5 text-[13px] font-semibold text-navy-900"
                >
                  IWRS <span className={clsx("size-4 rounded-full ring-2", s.randomization_number ? "bg-navy-900 ring-navy-900" : "bg-white ring-slate-400")} />
                </button>
                {visit.forms.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => nav(`/ecrf/form/${f.id}`)}
                    title={`${f.name}: ${SECTION_STATUS[f.status] ?? f.status}`}
                    className="flex items-center gap-2 border-r border-b border-line bg-white px-4 py-2.5 text-[13px] font-semibold text-navy-900 hover:bg-mist"
                  >
                    {f.short_name}
                    <span className={clsx("size-4 rounded-full ring-2", DONE.includes(f.status) ? "bg-good ring-good" : f.status === "INCOMPLETE" ? "bg-amber-400 ring-amber-400" : "bg-white ring-slate-400")} />
                    {f.queries.open > 0 && <Flag className="size-3.5 fill-amber-400 text-amber-500" />}
                  </button>
                ))}
              </div>

              {/* CRF Section */}
              <div className="overflow-hidden rounded-2xl ring-1 ring-line">
                <div className="border-b border-line bg-mist/60 px-4 py-2.5 text-[13.5px] font-semibold">CRF Section</div>
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-mist/40">
                      <tr>
                        {[0, 1].map((k) => (
                          <th key={k} colSpan={4} className="p-0">
                            <div className="grid grid-cols-[1.3fr_1fr_1fr_1fr] text-left">
                              {["Section", "Status", "System - User Open Queries", "System - User Responded Queries"].map((h) => (
                                <span key={h} className={clsx("th border-line", k === 1 && h === "Section" && "border-l")}>{h}</span>
                              ))}
                            </div>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, i) => (
                        <tr key={i} className="border-t border-line/70">
                          {[0, 1].map((k) => {
                            const f = r[k];
                            return (
                              <td key={k} colSpan={4} className="p-0">
                                {f ? (
                                  <button onClick={() => nav(`/ecrf/form/${f.id}`)} className={clsx("grid w-full grid-cols-[1.3fr_1fr_1fr_1fr] items-center text-left text-[13px] hover:bg-mist/60", k === 1 && "border-l border-line")}>
                                    <span className="px-4 py-2.5 font-medium text-navy-800">{f.name}</span>
                                    <span className="px-4 py-2.5"><StatusPill status={f.status} label={SECTION_STATUS[f.status]} /></span>
                                    <span className={clsx("px-4 py-2.5 font-mono", f.queries.open ? "font-semibold text-amber-700" : "text-slate-500")}>{sysUser(f.queries, "open")}</span>
                                    <span className={clsx("px-4 py-2.5 font-mono", f.queries.answered ? "font-semibold text-emerald-700" : "text-slate-500")}>{sysUser(f.queries, "answered")}</span>
                                  </button>
                                ) : null}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              {visit.is_randomization_visit && s.randomization_number && (
                <p className="flex items-center gap-2 text-[13px] text-slate-600">
                  <Dices className="size-4 text-navy-700" /> Randomized <b className="font-mono">{s.randomization_number}</b> · kit <b className="font-mono">{s.kit_number ?? "—"}</b> · arm {s.arm}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {visit && (
        <Drawer open={auditOpen} onClose={() => setAuditOpen(false)} title="Visit Status Audit" subtitle={`${s.screening_number} · ${visit.name}`}>
          <VisitAudit svId={visit.id} />
        </Drawer>
      )}
      {statusOpen && <StatusModal subject={s} onClose={() => { setStatusOpen(false); qc.invalidateQueries({ queryKey: ["subject"] }); }} />}
      {randOpen && <RandomizeModal subject={s} onClose={() => { setRandOpen(false); qc.invalidateQueries({ queryKey: ["subject"] }); }} />}
    </div>
  );
}

type AuditRow = { id: number; ts: string; user: string; action: string; field: string | null; old_value: string | null; new_value: string | null; reason: string | null };

function VisitAudit({ svId }: { svId: number }) {
  const { studyId } = useAuth();
  const { data, isLoading } = useQuery({ queryKey: ["visit-audit", svId], queryFn: () => api.get<AuditRow[]>(`/studies/${studyId}/visits/${svId}/audit`) });
  if (isLoading) return <Spinner />;
  if (!data?.length) return <Empty title="No status changes recorded yet" />;
  return (
    <ol className="space-y-3 p-5">
      {data.map((r) => (
        <li key={r.id} className="rounded-xl bg-mist/60 px-4 py-3 ring-1 ring-line">
          <div className="flex items-center justify-between gap-3 text-[13px]">
            <b>{r.action.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}</b>
            <span className="text-[11.5px] text-slate-500">{fmtDateTime(r.ts)}</span>
          </div>
          <div className="mt-1 text-[12.5px] text-slate-600">
            {r.old_value || r.new_value ? <>{r.old_value ?? "—"} → <b>{r.new_value ?? "—"}</b></> : null}
            {r.reason && <span className="block text-slate-500">Reason: {r.reason}</span>}
          </div>
          <div className="mt-1 text-[11.5px] text-slate-400">{r.user}</div>
        </li>
      ))}
    </ol>
  );
}
