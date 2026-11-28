import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import {
  AlertTriangle, ArrowLeft, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, Download, FileDown, Flag, History, Lock,
  MessageSquarePlus, MessageSquareWarning, Paperclip, Pencil, Save, Send, Snowflake, Sparkles, Trash2, Unlock, Upload, User, Wand2, X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { AuditDrawer } from "../components/AuditDrawer";
import { ESignModal, ReasonModal } from "../components/ESign";
import { FieldInput, deriveValue, describeFormula, isVisible } from "../components/FieldInput";
import { QueryThread } from "../components/QueryThread";
import { Button, Drawer, Empty, Field, Modal, Spinner, StatusPill } from "../components/ui";
import { ApiError, api, download, errMsg } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fmtDate, fmtDateTime } from "../lib/format";
import type { EcrfField, FormInstanceDetail, SubjectDetail } from "../lib/types";

const FLAG: Record<string, string> = { OPEN: "text-amber-500", REOPENED: "text-orange-500", RESPONDED: "text-emerald-600", CLOSED: "text-sky-500" };

export default function FormEntry() {
  const { fiId } = useParams();
  const id = Number(fiId);
  const nav = useNavigate();
  const qc = useQueryClient();
  const { studyId, can, me } = useAuth();
  const { data: fi, isLoading } = useQuery({ queryKey: ["form", studyId, id], queryFn: () => api.get<FormInstanceDetail>(`/studies/${studyId}/forms/${id}`), enabled: !!studyId && !!id });
  const [values, setValues] = useState<Record<string, string | null>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [reasonFor, setReasonFor] = useState<null | { submit: boolean }>(null);
  const [auditField, setAuditField] = useState<string | null | undefined>(undefined);
  const [queriesOpen, setQueriesOpen] = useState(false);
  const [raiseFor, setRaiseFor] = useState<EcrfField | null | undefined>(undefined);
  const [sign, setSign] = useState<null | "SIGN" | "LOCK" | "UNLOCK">(null);
  const [reasonAction, setReasonAction] = useState<null | "UNSDV" | "UNFREEZE">(null);
  const [missing, setMissing] = useState<Record<string, string> | null>(null);
  const [queryReport, setQueryReport] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { data: subj } = useQuery({
    queryKey: ["subject", studyId, fi?.subject.id],
    queryFn: () => api.get<SubjectDetail>(`/studies/${studyId}/subjects/${fi!.subject.id}`),
    enabled: !!fi,
  });

  useEffect(() => {
    if (!fi) return;
    setValues(Object.fromEntries(fi.fields.map((f) => [f.column_name, f.value])));
    setErrors({});
    setDirty(false);
  }, [fi]);

  const save = useMutation({
    mutationFn: (p: { submit: boolean; reason?: string }) => api.put<FormInstanceDetail>(`/studies/${studyId}/forms/${id}`, { values, submit: p.submit, reason: p.reason ?? null }),
    onSuccess: (d, p) => {
      qc.setQueryData(["form", studyId, id], d);
      qc.invalidateQueries({ queryKey: ["subject"] });
      qc.invalidateQueries({ queryKey: ["subjects"] });
      qc.invalidateQueries({ queryKey: ["form-audit", id] });
      const opened = d.queries.filter((q) => q.origin === "SYSTEM" && ["OPEN", "REOPENED"].includes(q.status)).length;
      const devs = d.queries.filter((q) => q.origin === "SYSTEM" && q.status === "OPEN" && q.text.includes("protocol deviation")).length;
      toast.success(p.submit ? "Form saved and submitted" : d.status === "INCOMPLETE" ? "Saved — section status: Incomplete" : "Saved", {
        description: [opened ? `${opened} system quer${opened > 1 ? "ies" : "y"} raised (yellow flags)` : "", devs ? "Protocol deviation filed" : ""].filter(Boolean).join(" · ") || undefined,
      });
    },
    onError: (e, p) => {
      if (e instanceof ApiError && (e.data as { reason_required?: boolean })?.reason_required) {
        setReasonFor({ submit: p.submit });
        return;
      }
      if (e instanceof ApiError) {
        setErrors(e.errors);
        if (p.submit && e.status === 422 && Object.keys(e.errors).length) {
          setMissing(e.errors);
          return;
        }
      }
      toast.error(errMsg(e));
    },
  });
  const review = useMutation({
    mutationFn: (p: { action: string; password?: string; reason?: string }) => api.post<{ results: { ok: boolean; error?: string }[] }>(`/studies/${studyId}/review`, { form_instance_ids: [id], ...p }),
    onSuccess: (r) => {
      const res = r.results[0];
      res.ok ? toast.success("Review status updated") : toast.error(res.error ?? "Not allowed");
      qc.invalidateQueries({ queryKey: ["form"] });
      qc.invalidateQueries({ queryKey: ["subject"] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  // derived fields (Age, BMI) are calculated live from this form and the subject's other forms (ICF date)
  const live = useMemo(() => {
    if (!fi) return values;
    const all = { ...(fi.context_values ?? {}), ...values };
    const out = { ...values };
    for (const f of fi.fields) if (f.derived_formula) out[f.column_name] = deriveValue(f, all, fi.visit.visit_date);
    return out;
  }, [fi, values]);
  const visibleFields = useMemo(() => (fi ? fi.fields.filter((f) => isVisible(f, live)) : []), [fi, live]);
  const labelOf = (col: string) => fi?.fields.find((x) => x.column_name === col)?.label ?? (col === "ICDAT" ? "Informed Consent date" : col);
  if (isLoading || !fi) return <Spinner />;
  const idx = fi.siblings.findIndex((s) => s.id === fi.id);
  const go = (i: number) => fi.siblings[i] && nav(`/ecrf/form/${fi.siblings[i].id}`, { replace: true });
  const activeQ = fi.queries.filter((q) => ["OPEN", "REOPENED", "RESPONDED"].includes(q.status));
  const doSave = (submit: boolean) => save.mutate({ submit });
  const wf = fi.workflow ?? { sdv: true, pi_sign: true, freeze: true };
  const steps = ["SUBMITTED", ...(wf.sdv ? ["SDV"] : []), ...(wf.pi_sign ? ["SIGNED"] : []), ...(wf.freeze ? ["FROZEN"] : []), "LOCKED"];
  const prevOf = (st: string) => steps[steps.indexOf(st) - 1];

  return (
    <div className="-mx-6 -my-7 lg:-mx-8">
      <div className="no-print sticky top-[72px] z-20 bg-gradient-to-r from-navy-900 via-navy-800 to-[#2552a3] px-6 py-4 text-white shadow-lift lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <button onClick={() => nav(`/ecrf?subject=${fi.subject.id}`)} className="rounded-full p-2 hover:bg-white/10" aria-label="Back">
              <ArrowLeft className="size-5" />
            </button>
            <div>
              <div className="text-xl font-semibold">{fi.visit.name}</div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] text-white/80">
                Patient: <span className="font-mono font-semibold text-white">{fi.subject.screening_number}</span> ({fi.subject.initials})
                <span className="opacity-50">•</span>
                <User className="size-3.5" /> Gender: {({ F: "Female", M: "Male", T: "Transgender", O: "Other" } as Record<string, string>)[fi.subject.gender ?? ""] ?? "—"}
                {fi.visit.visit_date && (
                  <>
                    <span className="opacity-50">•</span> Visit {fmtDate(fi.visit.visit_date)}
                  </>
                )}
              </div>
              <div className="mt-1.5 flex gap-2">
                <StatusPill status={fi.status} />
                {fi.status === "SUBMITTED" && <span className="rounded-full bg-amber-400/90 px-2.5 py-0.5 text-[11px] font-semibold text-amber-950">SDV pending</span>}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => setQueriesOpen(true)} className="flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm ring-1 ring-white/20 hover:bg-white/20">
              <MessageSquareWarning className="size-4" /> Queries {activeQ.length > 0 && <span className="rounded-full bg-amber-400 px-1.5 text-[11px] font-bold text-amber-950">{activeQ.length}</span>}
            </button>
            <VisitAttachments svId={fi.visit.id} editable={can("data.entry")} />
            <HeaderMenu
              icon={<FileDown className="size-4" />}
              label="Export CRF PDF"
              items={[
                ["This form", () => window.print()],
                ["Entire visit (all forms)", () => window.open(`/print/visit/${fi.visit.id}`, "_blank")],
                ["Blank annotated CRF (aCRF)", () => window.open("/print/acrf", "_blank")],
              ]}
            />
            <button onClick={() => setAuditField(null)} className="flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm ring-1 ring-white/20 hover:bg-white/20">
              <History className="size-4" /> Audit trail
            </button>
            <button onClick={() => nav(`/ecrf?subject=${fi.subject.id}`)} className="rounded-full p-2 hover:bg-white/10" aria-label="Close">
              <X className="size-5" />
            </button>
          </div>
        </div>
      </div>

      <div className="px-6 pt-5 pb-28 lg:px-8">
        <div className="no-print mb-5 flex gap-1.5 overflow-x-auto pb-1 scroll-thin">
          {fi.siblings.map((s) => (
            <button
              key={s.id}
              onClick={() => nav(`/ecrf/form/${s.id}`, { replace: true })}
              className={clsx(
                "flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-[12.5px] font-semibold tracking-wide uppercase transition",
                s.id === fi.id ? "bg-navy-900 text-white shadow-lift" : "bg-white text-navy-800 ring-1 ring-line hover:bg-mist",
              )}
            >
              {["SUBMITTED", "SDV", "SIGNED", "FROZEN", "LOCKED"].includes(s.status) ? <CheckCircle2 className="size-3.5 text-good" /> : s.status === "INCOMPLETE" ? <span className="size-2 rounded-full bg-amber-400" /> : <span className="size-2 rounded-full bg-slate-300" />}
              {s.name}
            </button>
          ))}
        </div>

        <div className="mx-auto grid max-w-[1240px] gap-5 xl:grid-cols-[1fr_220px]">
        <div className="min-w-0">
          <div className="no-print mb-3 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl bg-white px-5 py-2.5 text-[13px] ring-1 ring-line">
            <span>Section Status : <b>{fi.status === "NOT_STARTED" ? "Not started" : fi.status.charAt(0) + fi.status.slice(1).toLowerCase()}</b></span>
            <button className="flex items-center gap-1.5 text-navy-700 hover:underline" onClick={() => setAuditField(null)}>CRF Audit Trail <History className="size-3.5" /></button>
            <span className="hidden items-center gap-3 text-[11.5px] text-slate-500 lg:flex">
              <span className="flex items-center gap-1"><Flag className="size-3 fill-amber-400 text-amber-500" /> Open</span>
              <span className="flex items-center gap-1"><Flag className="size-3 fill-emerald-500 text-emerald-600" /> Responded</span>
              <span className="flex items-center gap-1"><Flag className="size-3 fill-orange-400 text-orange-500" /> Re-opened</span>
              <span className="flex items-center gap-1"><Flag className="size-3 fill-sky-400 text-sky-500" /> Closed</span>
            </span>
            <span className="ml-auto flex flex-wrap items-center gap-2">
              <button className="flex items-center gap-1.5 rounded-full bg-mist px-3 py-1 font-medium ring-1 ring-line hover:bg-white" onClick={() => setCommentsOpen(true)}>
                <MessageSquarePlus className="size-3.5 text-navy-700" /> Add Comment
              </button>
              {can("data.entry") && !fi.ever_submitted && fi.status === "INCOMPLETE" && (
                <button className="flex items-center gap-1.5 rounded-full bg-mist px-3 py-1 font-medium text-critical ring-1 ring-line hover:bg-rose-50" onClick={() => setDeleting(true)}>
                  <Trash2 className="size-3.5" /> Delete
                </button>
              )}
              <button className="flex items-center gap-1.5 rounded-full bg-mist px-3 py-1 font-medium ring-1 ring-line hover:bg-white" onClick={() => setQueryReport(true)}>
                <Flag className={clsx("size-3.5", activeQ.length ? "fill-amber-400 text-amber-500" : "text-slate-400")} /> Show Query ({fi.queries.length})
              </button>
            </span>
          </div>
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line bg-mist/60 px-6 py-3.5">
              <div className="text-[13px] font-semibold tracking-[0.12em] text-navy-900 uppercase">{fi.form.name}</div>
              <div className="flex items-center gap-2 text-[12px] text-slate-500">
                {fi.locked_at && <span className="flex items-center gap-1"><Lock className="size-3.5" /> Locked {fmtDateTime(fi.locked_at)}</span>}
                {fi.signed_at && !fi.locked_at && <span>PI signed {fmtDateTime(fi.signed_at)}</span>}
              </div>
            </div>
            {!fi.editable && fi.status !== "LOCKED" && fi.status !== "FROZEN" && !can("data.entry") && (
              <div className="bg-sky-50 px-6 py-2 text-[12.5px] text-sky-900">Read-only view for your role.</div>
            )}
            <div className="grid gap-x-6 gap-y-1 p-6 md:grid-cols-2">
              {visibleFields.map((f) => {
                const wide = ["TEXTAREA", "CHECKBOX"].includes(f.item_type) || f.label.length > 60;
                return (
                  <div key={f.id} className={clsx("group rounded-2xl px-3 py-3 transition hover:bg-mist/70", wide && "md:col-span-2", errors[f.column_name] && "bg-rose-50/50")}>
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <label className="text-[13.5px] font-medium text-slate-800">
                        {f.label}
                        {f.mandatory && <span className="ml-0.5 text-critical">*</span>}
                        {f.source === "AI" && <Sparkles className="ml-1 inline size-3.5 text-violet-500" aria-label="Entered with AI assistance" />}
                        {f.autofilled && <span className="ml-1.5 inline-flex items-center gap-0.5 rounded-full bg-violet-50 px-1.5 text-[10.5px] text-violet-700" title="Auto-populated — saved when you save the form"><Wand2 className="size-3" /> auto-populated</span>}
                        {f.derived_formula && <span className="ml-1.5 inline-flex items-center gap-0.5 rounded-full bg-gradient-to-r from-violet-100 to-sky-100 px-1.5 text-[10.5px] font-semibold text-violet-800" title={describeFormula(f.derived_formula, labelOf) ?? ""}><Sparkles className="size-3" /> derived</span>}
                      </label>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          onClick={() => (can("query.raise") ? setRaiseFor(f) : setQueriesOpen(true))}
                          title={f.query_status ? `Query ${f.query_status.toLowerCase()}` : can("query.raise") ? "Raise query" : "No queries"}
                          className={clsx("rounded-lg p-1 hover:bg-white", f.query_status ? FLAG[f.query_status] : "text-slate-300 opacity-0 group-hover:opacity-100")}
                        >
                          <Flag className={clsx("size-4", f.query_status && "fill-current")} />
                        </button>
                        <button onClick={() => setAuditField(f.column_name)} title={`Audit trail (${f.audit_count})`} className={clsx("rounded-lg p-1 hover:bg-white", f.audit_count ? "text-slate-400" : "text-slate-300 opacity-0 group-hover:opacity-100")}>
                          <History className="size-4" />
                        </button>
                      </div>
                    </div>
                    <FieldInput
                      field={f}
                      value={live[f.column_name] ?? null}
                      error={!!errors[f.column_name]}
                      disabled={!fi.editable}
                      onChange={(v) => {
                        setValues((p) => ({ ...p, [f.column_name]: v }));
                        setDirty(true);
                        setErrors((p) => ({ ...p, [f.column_name]: "" }));
                      }}
                    />
                    {f.deviation_if && live[f.column_name] === f.deviation_if && (
                      <p className="mt-1.5 flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[12px] font-medium text-amber-900 ring-1 ring-amber-200">
                        <AlertTriangle className="size-3.5" /> A protocol deviation is filed and a query raised when you save.
                      </p>
                    )}
                    {errors[f.column_name] ? (
                      <p className="mt-1 text-xs text-critical">{errors[f.column_name]}</p>
                    ) : f.derived_formula ? (
                      <p className="mt-1 text-xs text-violet-600">{describeFormula(f.derived_formula, labelOf)}{f.unit ? ` (${f.unit})` : ""}</p>
                    ) : f.help_text ? (
                      <p className="mt-1 text-xs text-slate-400">{f.help_text}</p>
                    ) : f.min_value !== null || f.max_value !== null ? (
                      <p className="mt-1 text-[11px] text-slate-400">
                        Expected {f.min_value ?? "—"} – {f.max_value ?? "—"} {f.unit}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          {(can("review.sdv") || can("review.sign") || can("review.freeze")) && (
            <div className="no-print card mt-5 flex flex-wrap items-center justify-between gap-3 px-6 py-4">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <ClipboardCheck className="size-4 text-navy-700" /> Review & sign-off
              </div>
              <div className="flex flex-wrap gap-2">
                {can("review.sdv") && wf.sdv && fi.status === "SUBMITTED" && <Button size="sm" onClick={() => review.mutate({ action: "SDV" })} icon={<CheckCircle2 className="size-3.5" />}>Mark SDV</Button>}
                {can("review.sdv") && fi.status === "SDV" && <Button size="sm" variant="secondary" onClick={() => setReasonAction("UNSDV")}>Undo SDV</Button>}
                {can("review.sign") && wf.pi_sign && fi.status === prevOf("SIGNED") && <Button size="sm" variant="gradient" onClick={() => setSign("SIGN")}>PI sign</Button>}
                {can("review.freeze") && wf.freeze && fi.status === prevOf("FROZEN") && <Button size="sm" onClick={() => review.mutate({ action: "FREEZE" })} icon={<Snowflake className="size-3.5" />}>Freeze</Button>}
                {can("review.freeze") && fi.status === "FROZEN" && <Button size="sm" variant="secondary" onClick={() => setReasonAction("UNFREEZE")}>Unfreeze</Button>}
                {can("review.lock") && fi.status === prevOf("LOCKED") && fi.status !== "LOCKED" && <Button size="sm" variant="gradient" onClick={() => setSign("LOCK")} icon={<Lock className="size-3.5" />}>Lock</Button>}
                {can("review.lock") && fi.status === "LOCKED" && <Button size="sm" variant="secondary" onClick={() => setSign("UNLOCK")} icon={<Unlock className="size-3.5" />}>Unlock</Button>}
                {fi.status === "NOT_STARTED" || fi.status === "INCOMPLETE" ? <span className="text-[12.5px] text-slate-500">Review starts once the site submits the form.</span> : null}
              </div>
            </div>
          )}
        </div>
        <CommonForms fi={fi} subject={subj} />
        </div>
      </div>

      <div className="no-print fixed right-0 bottom-0 left-0 z-20 border-t border-line bg-white/90 backdrop-blur-xl lg:left-[var(--sidebar,272px)]">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-6 py-3">
          <div className="flex items-center gap-3 text-[13px]">
            <span className={clsx("rounded-full px-3 py-1 font-medium", dirty ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800")}>{dirty ? "Unsaved changes" : "Saved"}</span>
            <span className="flex items-center gap-1.5 text-slate-500">
              <CheckCircle2 className="size-4" /> {fi.editable ? "Ready to save" : `Read only (${fi.status.toLowerCase()})`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => go(idx - 1)} disabled={idx <= 0} className="rounded-full p-2 hover:bg-mist disabled:opacity-30" aria-label="Previous form">
              <ChevronLeft className="size-4" />
            </button>
            <span className="text-sm tabular-nums">
              {idx + 1}/{fi.siblings.length}
            </span>
            <button onClick={() => go(idx + 1)} disabled={idx >= fi.siblings.length - 1} className="rounded-full p-2 hover:bg-mist disabled:opacity-30" aria-label="Next form">
              <ChevronRight className="size-4" />
            </button>
            {fi.editable && (
              <>
                <Button variant="secondary" icon={<Save className="size-4" />} loading={save.isPending && !save.variables?.submit} disabled={!dirty} onClick={() => doSave(false)}>
                  Save
                </Button>
                <Button icon={<Send className="size-4" />} loading={save.isPending && !!save.variables?.submit} disabled={!dirty && fi.ever_submitted} onClick={() => doSave(true)}>
                  Save & submit
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      <AuditDrawer formId={fi.id} field={auditField} open={auditField !== undefined} onClose={() => setAuditField(undefined)} />
      {commentsOpen && <CommentsModal fiId={fi.id} title={fi.form.name} onClose={() => setCommentsOpen(false)} />}
      <ReasonModal
        open={deleting}
        onClose={() => setDeleting(false)}
        title={`Delete ${fi.form.name} data`}
        description="All values entered on this page are removed and the page returns to Not started. Open system queries on it are closed. Every removed value stays in the audit trail with this reason."
        confirmLabel="Delete page data"
        onSubmit={async (reason) => {
          const d = await api.post<FormInstanceDetail>(`/studies/${studyId}/forms/${id}/clear`, { reason });
          qc.setQueryData(["form", studyId, id], d);
          qc.invalidateQueries({ queryKey: ["subject"] });
          qc.invalidateQueries({ queryKey: ["subjects"] });
          toast.success("Page data deleted");
        }}
      />
      <ReasonModal
        open={!!reasonFor}
        onClose={() => setReasonFor(null)}
        title="Reason for change"
        description="This form has already been submitted. 21 CFR Part 11 requires a reason for every change to submitted data."
        confirmLabel="Save change"
        onSubmit={async (reason) => {
          await save.mutateAsync({ submit: reasonFor!.submit, reason });
        }}
      />
      <Drawer open={queriesOpen} onClose={() => setQueriesOpen(false)} title="Queries on this form" subtitle={`${fi.form.name} · ${fi.subject.screening_number}`}>
        <div className="space-y-3 p-5">
          {can("query.raise") && (
            <Button variant="secondary" size="sm" icon={<MessageSquarePlus className="size-3.5" />} onClick={() => setRaiseFor(null)}>
              Raise form-level query
            </Button>
          )}
          {fi.queries.length ? fi.queries.map((q) => <QueryThread key={q.id} q={q} />) : <Empty icon={<MessageSquareWarning />} title="No queries" />}
        </div>
      </Drawer>
      {raiseFor !== undefined && <RaiseQuery fiId={fi.id} field={raiseFor} onClose={() => setRaiseFor(undefined)} />}
      <Modal
        open={!!missing}
        onClose={() => setMissing(null)}
        title={<span className="flex items-center gap-2 text-critical"><AlertTriangle className="size-4" /> There is missing data — go back and fill it</span>}
        footer={
          <>
            <Button variant="secondary" onClick={() => { setMissing(null); doSave(false); }} icon={<Flag className="size-4" />}>Save and raise queries</Button>
            <Button onClick={() => setMissing(null)}>Go back and fill</Button>
          </>
        }
      >
        <ul className="space-y-1.5 text-sm">
          {Object.values(missing ?? {}).map((m) => <li key={m} className="flex items-center gap-2"><span className="size-1.5 rounded-full bg-critical" /> {m}</li>)}
        </ul>
        <p className="mt-4 rounded-xl bg-mist px-3 py-2.5 text-[12.5px] text-slate-600">
          If the data is genuinely not in the source document, choose <b>Save and raise queries</b>, then answer each yellow-flag query
          with the reason (e.g. “Not done as per source document”). The form can be submitted once every missing item is answered.
        </p>
      </Modal>
      <QueryReport open={queryReport} onClose={() => setQueryReport(false)} fi={fi} onEdit={() => { setQueryReport(false); setQueriesOpen(true); }} />
      <ESignModal
        open={!!sign}
        onClose={() => setSign(null)}
        title={sign === "SIGN" ? "Investigator signature" : sign === "LOCK" ? "Lock CRF" : "Unlock CRF"}
        meaning={
          sign === "SIGN"
            ? "I have reviewed the data in this CRF and confirm it is accurate and complete"
            : sign === "LOCK"
              ? "This CRF is final and locked for analysis"
              : "Authorisation to unlock this CRF"
        }
        requireReason={sign === "UNLOCK"}
        onSign={async (password, reason) => {
          const r = await review.mutateAsync({ action: sign!, password, reason });
          if (!r.results[0].ok) throw new Error(r.results[0].error);
        }}
        extra={<div className="mb-3 text-[12.5px] text-slate-500">Signing as {me?.full_name} for {fi.form.name}, {fi.subject.screening_number}.</div>}
      />
      <ReasonModal
        open={!!reasonAction}
        onClose={() => setReasonAction(null)}
        title={reasonAction === "UNSDV" ? "Undo source data verification" : "Unfreeze CRF"}
        onSubmit={async (reason) => {
          await review.mutateAsync({ action: reasonAction!, reason });
        }}
      />
    </div>
  );
}

function RaiseQuery({ fiId, field, onClose }: { fiId: number; field: EcrfField | null; onClose: () => void }) {
  const { studyId } = useAuth();
  const qc = useQueryClient();
  const [text, setText] = useState(field ? `Response for "${field.label}" ` : "");
  const m = useMutation({
    mutationFn: () => api.post(`/studies/${studyId}/queries`, { form_instance_id: fiId, field_id: field?.id ?? null, text }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["form"] });
      qc.invalidateQueries({ queryKey: ["queries"] });
      toast.success("Query raised — the site has been notified");
      onClose();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const { data: tpl = [] } = useQuery({ queryKey: ["query-templates", studyId], queryFn: () => api.get<{ id: number; text: string; is_active: boolean }[]>(`/studies/${studyId}/query-templates`) });
  const templates = [
    ...(field ? [`Response for "${field.label}" is missing. Kindly verify and update.`] : []),
    ...tpl.filter((t) => t.is_active).map((t) => (field ? `${field.label}: ${t.text}` : t.text)),
  ];
  return (
    <Modal open onClose={onClose} title="Raise query" subtitle={field ? `${field.label} (${field.column_name})` : "Form-level query"} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => m.mutate()} loading={m.isPending} disabled={text.trim().length < 3} icon={<Flag className="size-4" />}>Raise query</Button></>}>
      <div className="mb-3 flex flex-col gap-1.5">
        {templates.map((t) => (
          <button key={t} onClick={() => setText(t)} className="rounded-xl bg-mist px-3 py-2 text-left text-[12.5px] ring-1 ring-line hover:bg-white">
            {t}
          </button>
        ))}
      </div>
      <Field label="Query text" required>
        <textarea className="input min-h-24" value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
    </Modal>
  );
}


function HeaderMenu({ icon, label, items }: { icon: ReactNode; label: string; items: [string, () => void][] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} className="flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm ring-1 ring-white/20 hover:bg-white/20">
        {icon} {label} <ChevronDown className="size-3.5" />
      </button>
      {open && (
        <div className="rise absolute right-0 z-30 mt-2 w-60 rounded-2xl bg-white p-1.5 text-ink shadow-2xl ring-1 ring-line">
          {items.map(([l, fn]) => (
            <button key={l} onClick={() => (setOpen(false), fn())} className="w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-mist">{l}</button>
          ))}
        </div>
      )}
    </div>
  );
}

interface Attachment { id: number; filename: string; description: string | null; size_bytes: number; created_at: string }

function VisitAttachments({ svId, editable }: { svId: number; editable: boolean }) {
  const { studyId } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [desc, setDesc] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const { data = [] } = useQuery({ queryKey: ["attachments", svId], queryFn: () => api.get<Attachment[]>(`/studies/${studyId}/visits/${svId}/attachments`) });
  const up = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("description", desc);
      return api.upload(`/studies/${studyId}/visits/${svId}/attachments`, fd);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["attachments", svId] }); setDesc(""); toast.success("Attachment uploaded"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const rm = useMutation({
    mutationFn: (id: number) => api.del(`/studies/${studyId}/attachments/${id}?reason=${encodeURIComponent("Removed by site — wrong document")}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["attachments", svId] }),
  });
  return (
    <>
      <button onClick={() => setOpen(true)} className="flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm ring-1 ring-white/20 hover:bg-white/20">
        <Paperclip className="size-4" /> Visit Attachments {data.length > 0 && <span className="rounded-full bg-white/25 px-1.5 text-[11px]">{data.length}</span>} <ChevronDown className="size-3.5" />
      </button>
      <Drawer open={open} onClose={() => setOpen(false)} title="Visit attachments" subtitle="Source documents for this visit (ECG tracings, lab reports, scans). Files are fingerprinted with SHA-256.">
        <div className="space-y-4 p-5">
          {editable && (
            <div className="rounded-2xl bg-mist p-4">
              <input className="input mb-2" placeholder="Description (optional)" value={desc} onChange={(e) => setDesc(e.target.value)} />
              <input ref={fileRef} type="file" className="hidden" onChange={(e) => e.target.files?.[0] && up.mutate(e.target.files[0])} />
              <Button size="sm" icon={<Upload className="size-3.5" />} loading={up.isPending} onClick={() => fileRef.current?.click()}>Upload file</Button>
            </div>
          )}
          {!data.length ? <Empty icon={<Paperclip />} title="No attachments" /> : data.map((a) => (
            <div key={a.id} className="flex items-center gap-3 rounded-2xl px-4 py-3 ring-1 ring-line">
              <Paperclip className="size-4 text-slate-400" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] font-medium">{a.filename}</div>
                <div className="text-[11.5px] text-slate-500">{a.description ?? "—"} · {(a.size_bytes / 1024).toFixed(1)} KB · {fmtDateTime(a.created_at)}</div>
              </div>
              <button className="rounded p-1.5 text-slate-500 hover:bg-mist" onClick={() => download(`/studies/${studyId}/attachments/${a.id}/download`, a.filename)} aria-label="Download"><Download className="size-4" /></button>
              {editable && <button className="rounded p-1.5 text-slate-400 hover:bg-mist hover:text-critical" onClick={() => rm.mutate(a.id)} aria-label="Remove"><Trash2 className="size-4" /></button>}
            </div>
          ))}
        </div>
      </Drawer>
    </>
  );
}

/** Right-hand quick access (Octalsoft): adverse events, con-meds, pain scales and unscheduled visits. */
function CommonForms({ fi, subject }: { fi: FormInstanceDetail; subject: SubjectDetail | undefined }) {
  const nav = useNavigate();
  const { studyId, can } = useAuth();
  const qc = useQueryClient();
  const visitForms = subject?.visits.find((v) => v.id === fi.visit.id)?.forms ?? [];
  const latest = (short: string) => {
    const here = visitForms.find((f) => f.short_name === short);
    if (here) return here.id;
    for (const v of [...(subject?.visits ?? [])].reverse()) {
      const f = v.forms.find((x) => x.short_name === short);
      if (f) return f.id;
    }
    return null;
  };
  const uns = subject?.available_visits.find((v) => v.visit_type === "UNSCHEDULED");
  const addUns = useMutation({
    mutationFn: () => api.post<{ forms: { id: number }[] }>(`/studies/${studyId}/subjects/${fi.subject.id}/visits`, { visit_def_id: uns!.id }),
    onSuccess: (v) => { qc.invalidateQueries({ queryKey: ["subject"] }); toast.success("Unscheduled visit added"); if (v.forms[0]) nav(`/ecrf/form/${v.forms[0].id}`); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const items: [string, number | null][] = [["Adverse Event Form", latest("AE")], ["Prior and Concomitant Medications", latest("CM")], ["NPRS / PAR / PGI-I", latest("NPRS")]];
  return (
    <aside className="no-print space-y-3 xl:sticky xl:top-[190px] xl:h-fit">
      {items.map(([label, id]) => (
        <button key={label} disabled={!id} onClick={() => id && nav(`/ecrf/form/${id}`)} className="w-full rounded-2xl bg-gradient-to-b from-white to-slate-50 px-4 py-4 text-center text-[13.5px] font-semibold text-navy-700 uppercase shadow-soft ring-1 ring-line transition hover:-translate-y-0.5 hover:shadow-lift disabled:opacity-40">
          {label}
        </button>
      ))}
      <button disabled={!uns || !can("data.entry")} onClick={() => addUns.mutate()} className="w-full rounded-2xl bg-gradient-to-b from-white to-slate-50 px-4 py-4 text-center text-[13.5px] font-semibold text-navy-700 shadow-soft ring-1 ring-line transition hover:-translate-y-0.5 hover:shadow-lift disabled:opacity-40">
        Unscheduled Visit
      </button>
    </aside>
  );
}

/** Page-wise query report (Octalsoft "Query Report Pagewise"). */
function QueryReport({ open, onClose, fi, onEdit }: { open: boolean; onClose: () => void; fi: FormInstanceDetail; onEdit: () => void }) {
  const { studyId } = useAuth();
  return (
    <Modal open={open} onClose={onClose} title="Query Report" subtitle={`${fi.form.name} · ${fi.subject.screening_number} · ${fi.visit.name}`} width="max-w-4xl">
      {!fi.queries.length ? <Empty title="No queries on this page" /> : (
        <table className="w-full">
          <thead className="bg-mist/70"><tr><th className="th">Edit</th><th className="th">Field</th><th className="th">Query description</th><th className="th">Query status</th><th className="th">Response</th><th className="th">Created by</th></tr></thead>
          <tbody>
            {fi.queries.map((q) => (
              <tr key={q.id} className="border-t border-line/70 align-top">
                <td className="td"><button onClick={onEdit} className="rounded p-1 text-slate-500 hover:bg-mist" aria-label="Edit"><Pencil className="size-4" /></button></td>
                <td className="td text-[13px]">{q.field_label ?? "Form"}</td>
                <td className="td text-[13px]">{q.text}</td>
                <td className="td"><StatusPill status={q.status} /></td>
                <td className="td text-[12.5px]">{q.messages.filter((m) => m.action === "RESPOND").map((m) => m.text).join(" | ") || "—"}</td>
                <td className="td text-[12.5px] uppercase">{q.messages[0]?.author ?? "System"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button className="mt-4 text-[13px] text-navy-700 underline" onClick={() => download(`/studies/${studyId}/forms/${fi.id}/queries.csv`, `query_report_${fi.form.short_name}.csv`)}>Download</button>
    </Modal>
  );
}


type FormComment = { id: number; text: string; author: string | null; author_email: string | null; created_at: string };

/** "Add Comment": page-level notes (e.g. for the monitor), kept with author and time, never edited. */
function CommentsModal({ fiId, title, onClose }: { fiId: number; title: string; onClose: () => void }) {
  const { studyId } = useAuth();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const { data = [], isLoading } = useQuery({ queryKey: ["form-comments", fiId], queryFn: () => api.get<FormComment[]>(`/studies/${studyId}/forms/${fiId}/comments`) });
  const add = useMutation({
    mutationFn: () => api.post(`/studies/${studyId}/forms/${fiId}/comments`, { text }),
    onSuccess: () => {
      setText("");
      qc.invalidateQueries({ queryKey: ["form-comments", fiId] });
      qc.invalidateQueries({ queryKey: ["form-audit", fiId] });
      toast.success("Comment added");
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Modal open onClose={onClose} title="Page comments" subtitle={title} width="max-w-xl"
      footer={<><Button variant="secondary" onClick={onClose}>Close</Button><Button icon={<MessageSquarePlus className="size-4" />} disabled={text.trim().length < 2} loading={add.isPending} onClick={() => add.mutate()}>Add Comment</Button></>}>
      <Field label="New comment">
        <textarea className="input min-h-24" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Source document re-checked with the investigator" />
      </Field>
      <div className="mt-4 space-y-2">
        {isLoading ? <Spinner /> : !data.length ? <p className="text-[13px] text-slate-500">No comments on this page yet.</p> : data.map((c) => (
          <div key={c.id} className="rounded-xl bg-mist/70 px-4 py-3 ring-1 ring-line">
            <p className="text-[13.5px]">{c.text}</p>
            <p className="mt-1 text-[11.5px] text-slate-500">{c.author ?? c.author_email} · {fmtDateTime(c.created_at)}</p>
          </div>
        ))}
      </div>
    </Modal>
  );
}
