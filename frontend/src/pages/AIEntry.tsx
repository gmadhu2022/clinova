import { useMutation, useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { ArrowRight, Bot, FileText, ShieldCheck, Sparkles, Wand2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button, Card, CardHeader, Empty, PageHeader, Spinner } from "../components/ui";
import { api, errMsg } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { FormInstanceDetail, SubjectDetail } from "../lib/types";
import { SubjectList } from "./DataEntry";

interface Proposal { column_name: string; label: string; value: string; confidence: number; evidence: string; valid: boolean; error: string | null }

const SAMPLE = `Source note — Screening visit
Patient seen in OPD. Vitals recorded after 5 minutes rest.
Systolic blood pressure: 134 mmHg
Diastolic blood pressure: 86 mmHg
Pulse rate: 78 bpm
Body temperature: 36.7
Respiratory rate: 16
Weight: 72.4 kg
Height: 169 cm
Gender: Male
Date of birth: 14-Mar-1963
Ethnicity: Not Hispanic or Latino
Race: Indian`;

export default function AIEntry() {
  const { studyId, can } = useAuth();
  const nav = useNavigate();
  const [subjectId, setSubjectId] = useState<number | null>(null);
  const [fiId, setFiId] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [result, setResult] = useState<{ engine: string; proposals: Proposal[] } | null>(null);
  const [accepted, setAccepted] = useState<Record<string, boolean>>({});

  const { data: subject } = useQuery({ queryKey: ["subject", studyId, subjectId], queryFn: () => api.get<SubjectDetail>(`/studies/${studyId}/subjects/${subjectId}`), enabled: !!subjectId });
  const { data: form } = useQuery({ queryKey: ["form", studyId, fiId], queryFn: () => api.get<FormInstanceDetail>(`/studies/${studyId}/forms/${fiId}`), enabled: !!fiId });
  useEffect(() => {
    setFiId(null);
    setResult(null);
  }, [subjectId]);
  useEffect(() => setResult(null), [fiId]);

  const extract = useMutation({
    mutationFn: () => api.post<{ engine: string; proposals: Proposal[] }>(`/studies/${studyId}/ai/extract`, { form_instance_id: fiId, source_text: text }),
    onSuccess: (r) => {
      setResult(r);
      setAccepted(Object.fromEntries(r.proposals.map((p) => [p.column_name, p.valid && p.confidence >= 0.5])));
      if (!r.proposals.length) toast.info("No values found for this form in the source text");
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const apply = useMutation({
    mutationFn: () => {
      const values = Object.fromEntries(result!.proposals.filter((p) => accepted[p.column_name]).map((p) => [p.column_name, p.value]));
      return api.put(`/studies/${studyId}/forms/${fiId}`, { values, submit: false, source: "AI" });
    },
    onSuccess: () => {
      toast.success("Values applied — review and submit the form");
      nav(`/ecrf/form/${fiId}`);
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const editableForms = subject?.visits.flatMap((v) => v.forms.filter((f) => ["NOT_STARTED", "INCOMPLETE"].includes(f.status)).map((f) => ({ ...f, visit: v.name }))) ?? [];
  const current = form?.fields.reduce<Record<string, string | null>>((a, f) => ({ ...a, [f.column_name]: f.value }), {}) ?? {};

  return (
    <div>
      <PageHeader
        eyebrow="eCRF data entry"
        title={
          <span className="flex items-center gap-2">
            AI-assisted entry <Sparkles className="size-6 text-violet-500" />
          </span>
        }
        subtitle="Paste source notes (clinic notes, lab printouts, vitals sheets). Clinova proposes a value for each CRF field with the evidence it used. Nothing is saved until you review and accept — the audit trail records you as the author, flagged as AI-assisted."
      />
      <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
        <SubjectList selected={subjectId} onSelect={setSubjectId} />
        <div className="space-y-5">
          {!subjectId ? (
            <Card>
              <Empty icon={<Bot />} title="Select a patient" text="Then choose the CRF to fill from source documents." />
            </Card>
          ) : (
            <>
              <Card>
                <CardHeader title="1 · Choose the CRF" subtitle="Forms not yet submitted" icon={<FileText className="size-4" />} />
                <div className="grid gap-2 px-6 pb-5 sm:grid-cols-2 xl:grid-cols-3">
                  {editableForms.length ? (
                    editableForms.map((f) => (
                      <button key={f.id} onClick={() => setFiId(f.id)} className={clsx("rounded-2xl px-4 py-3 text-left ring-1 transition", fiId === f.id ? "bg-navy-900 text-white ring-navy-900" : "bg-white ring-line hover:bg-mist")}>
                        <div className="text-[13.5px] font-medium">{f.name}</div>
                        <div className={clsx("text-[11.5px]", fiId === f.id ? "text-white/70" : "text-slate-500")}>{f.visit}</div>
                      </button>
                    ))
                  ) : (
                    <p className="text-sm text-slate-500">All forms for this subject are already submitted.</p>
                  )}
                </div>
              </Card>
              {fiId && (
                <Card className="rise">
                  <CardHeader
                    title="2 · Source document"
                    subtitle="Text only. Do not paste direct identifiers (names, phone numbers, addresses)."
                    icon={<Wand2 className="size-4" />}
                    action={
                      <Button size="sm" variant="ghost" onClick={() => setText(SAMPLE)}>
                        Use sample note
                      </Button>
                    }
                  />
                  <div className="px-6 pb-6">
                    <textarea className="input min-h-56 font-mono text-[12.5px]" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste source text here…" />
                    <div className="mt-3 flex justify-end">
                      <Button variant="gradient" icon={<Sparkles className="size-4" />} loading={extract.isPending} disabled={text.trim().length < 10 || !can("data.entry")} onClick={() => extract.mutate()}>
                        Extract values
                      </Button>
                    </div>
                  </div>
                </Card>
              )}
              {extract.isPending && <Spinner label="Reading the source document…" />}
              {result && (
                <Card className="rise overflow-hidden">
                  <CardHeader
                    title="3 · Review proposals"
                    subtitle={`${result.proposals.length} values found · engine: ${result.engine.startsWith("groq") ? "Groq AI (" + result.engine.split(":")[1] + ")" : "rule-based extractor (set GROQ_API_KEY for AI)"}`}
                    icon={<ShieldCheck className="size-4" />}
                    action={
                      <Button icon={<ArrowRight className="size-4" />} loading={apply.isPending} disabled={!Object.values(accepted).some(Boolean)} onClick={() => apply.mutate()}>
                        Apply {Object.values(accepted).filter(Boolean).length} to form
                      </Button>
                    }
                  />
                  <table className="w-full">
                    <thead className="bg-mist/70">
                      <tr>
                        <th className="th w-10" />
                        <th className="th">Field</th>
                        <th className="th">Current</th>
                        <th className="th">Proposed</th>
                        <th className="th w-36">Confidence</th>
                        <th className="th">Evidence</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.proposals.map((p) => (
                        <tr key={p.column_name} className="border-t border-line/70 align-top">
                          <td className="td">
                            <input type="checkbox" className="size-4 accent-navy-800" disabled={!p.valid} checked={!!accepted[p.column_name]} onChange={(e) => setAccepted((a) => ({ ...a, [p.column_name]: e.target.checked }))} />
                          </td>
                          <td className="td">
                            <div className="font-medium">{p.label}</div>
                            <div className="font-mono text-[11px] text-slate-400">{p.column_name}</div>
                          </td>
                          <td className="td text-slate-500">{current[p.column_name] ?? "—"}</td>
                          <td className="td">
                            <span className={clsx("rounded-lg px-2 py-0.5 font-mono text-[13px]", p.valid ? "bg-violet-50 text-violet-900" : "bg-rose-50 text-rose-800")}>{p.value}</span>
                            {p.error && <div className="mt-1 text-[11.5px] text-critical">{p.error}</div>}
                          </td>
                          <td className="td">
                            <div className="flex items-center gap-2">
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                                <div className={clsx("h-full rounded-full", p.confidence >= 0.8 ? "bg-good" : p.confidence >= 0.5 ? "bg-warning" : "bg-critical")} style={{ width: `${p.confidence * 100}%` }} />
                              </div>
                              <span className="w-9 text-right text-[12px] tabular-nums">{Math.round(p.confidence * 100)}%</span>
                            </div>
                          </td>
                          <td className="td max-w-xs text-[12px] text-slate-500 italic">“{p.evidence}”</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Card>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
