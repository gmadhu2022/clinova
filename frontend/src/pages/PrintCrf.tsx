import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { useParams } from "react-router-dom";
import { isVisible } from "../components/FieldInput";
import { Logo } from "../components/Logo";
import { Button, Spinner } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fmtDate, fmtDateTime } from "../lib/format";
import type { EcrfField, FieldDef, FormDefRow, FormInstanceDetail } from "../lib/types";

const display = (f: FieldDef, v: string | null) => {
  if (v === null || v === "") return "";
  if (f.options?.length) return v.split("|").map((c) => f.options.find((o) => o.code === c)?.label ?? c).join(", ");
  return `${v}${f.unit ? ` ${f.unit}` : ""}`;
};

/** Printable CRF: a completed visit (/print/visit/:svId) or the blank annotated CRF (/print/acrf). */
export default function PrintCrf() {
  const { svId } = useParams();
  const { studyId, study, me } = useAuth();
  const visit = useQuery({ queryKey: ["print-visit", svId], queryFn: () => api.get<FormInstanceDetail[]>(`/studies/${studyId}/visits/${svId}/print`), enabled: !!svId && !!studyId });
  const acrf = useQuery({
    queryKey: ["acrf", studyId],
    enabled: !svId && !!studyId,
    queryFn: async () => {
      const forms = await api.get<FormDefRow[]>(`/studies/${studyId}/design/forms`);
      return Promise.all(forms.filter((f) => !f.is_dropped).map((f) => api.get<FormDefRow>(`/studies/${studyId}/design/forms/${f.id}`)));
    },
  });
  const loading = svId ? visit.isLoading : acrf.isLoading;
  if (loading) return <Spinner label="Preparing CRF…" />;
  const first = visit.data?.[0];
  const STATUS: Record<string, string> = { NOT_STARTED: "Not started", INCOMPLETE: "Incomplete", SUBMITTED: "Submitted", SDV: "SDV done", SIGNED: "PI signed", FROZEN: "Frozen", LOCKED: "Locked" };
  const filled = (fi: FormInstanceDetail) => {
    const vals = Object.fromEntries(fi.fields.map((f) => [f.column_name, f.autofilled ? null : f.value]));
    const items = fi.fields.filter((f) => f.item_type !== "HEADER" && isVisible(f, vals));
    return { vals, done: items.filter((f) => vals[f.column_name] != null && vals[f.column_name] !== "").length, total: items.length };
  };
  const visitEmpty = !!visit.data?.length && visit.data.every((fi) => filled(fi).done === 0);
  return (
    <div className="min-h-screen bg-white px-10 py-8 text-[13px] print:px-0 print:py-0">
      <div className="no-print mb-6 flex items-center justify-between rounded-2xl bg-mist px-5 py-3">
        <span className="text-sm text-slate-600">{svId ? "Completed CRF for this visit" : "Blank annotated CRF — column names and value-list codes shown in blue"}</span>
        <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>Print / Save as PDF</Button>
      </div>
      <header className="mb-6 flex items-start justify-between border-b-2 border-navy-900 pb-4">
        <Logo size="sm" animated={false} />
        <div className="text-right text-[12px]">
          <div className="font-semibold">{study?.code} · Protocol {study?.protocol_number}</div>
          {first ? (
            <div>Subject {first.subject.screening_number} ({first.subject.initials}) · {first.visit.name}{first.visit.visit_date ? ` · ${fmtDate(first.visit.visit_date)}` : ""}</div>
          ) : (
            <div>Annotated CRF · design v{study?.version}</div>
          )}
          <div className="text-slate-500">Printed {fmtDateTime(new Date().toISOString())} by {me?.full_name}</div>
        </div>
      </header>
      {svId && visitEmpty && (
        <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
          No data has been entered for this visit yet — every form is <b>not started</b>. Enter and save the forms in eCRF data entry, then export again.
        </div>
      )}
      {svId
        ? visit.data?.map((fi) => { const st = filled(fi); return (
            <section key={fi.id} className="mb-6 break-inside-avoid">
              <div className="flex items-center justify-between bg-navy-900 px-3 py-1.5 font-semibold text-white uppercase">
                <span>{fi.form.name}</span>
                <span className="text-[11px] font-normal normal-case">{st.done}/{st.total} items · Status: {STATUS[fi.status] ?? fi.status}{fi.signed_at ? ` · PI signed ${fmtDateTime(fi.signed_at)}` : ""}{fi.locked_at ? ` · locked ${fmtDateTime(fi.locked_at)}` : ""}</span>
              </div>
              <table className="w-full border-collapse">
                <tbody>
                  {fi.fields.filter((f) => f.item_type !== "HEADER").map((f: EcrfField) => (
                    <tr key={f.id} className="border-b border-slate-200">
                      <td className="w-1/2 py-1.5 pr-4">{f.label}{f.mandatory && <sup className="ml-0.5">(m)</sup>}</td>
                      <td className="py-1.5 font-medium">
                        {!isVisible(f, st.vals) ? <span className="font-normal text-slate-400 italic">Not applicable</span>
                          : st.vals[f.column_name] == null || st.vals[f.column_name] === "" ? <span className="font-normal text-slate-400 italic">Not entered</span>
                          : <>{display(f, st.vals[f.column_name])}{f.source === "DERIVED" || f.derived_formula ? <span className="ml-1.5 text-[10.5px] font-normal text-slate-500">(auto-calculated)</span> : null}</>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ); })
        : acrf.data?.map((f) => (
            <section key={f.id} className="mb-8 break-inside-avoid">
              <div className="flex items-center justify-between bg-slate-200 px-3 py-1.5 font-semibold uppercase">
                <span>{f.name}</span>
                <span className="font-mono text-[11px] text-blue-700">{f.short_name} · visits {f.visits?.join(", ") || "—"}</span>
              </div>
              <table className="w-full border-collapse">
                <tbody>
                  {(f.fields ?? []).map((x) => (
                    <tr key={x.id} className="border-b border-slate-200 align-top">
                      <td className="w-1/2 py-1.5 pr-4">{x.label}{x.mandatory && <sup className="ml-0.5">(m)</sup>}{x.unit && <span className="text-slate-500"> ({x.unit})</span>}</td>
                      <td className="py-1.5">
                        {x.options?.length ? x.options.map((o) => <span key={o.code} className="mr-3 inline-block">☐ {o.label} <span className="font-mono text-[10.5px] text-blue-700">={o.code}</span></span>) : <span className="text-slate-300">{x.item_type === "DATE" ? "|__|__|/|__|__|__|/|__|__|__|__|" : x.item_type === "TIME" ? "|__|__|:|__|__|" : "______________________"}</span>}
                      </td>
                      <td className="w-40 py-1.5 text-right font-mono text-[10.5px] text-blue-700">{x.column_name}<br />{x.item_type}{x.size ? `(${x.size}${x.decimals ? `.${x.decimals}` : ""})` : ""}{x.derived_formula ? " · derived" : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
    </div>
  );
}
