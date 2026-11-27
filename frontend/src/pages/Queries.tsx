import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Download, ExternalLink, MessageSquareWarning } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { QueryThread } from "../components/QueryThread";
import { Button, Card, Empty, PageHeader, Spinner, StatusPill, Tabs } from "../components/ui";
import { api, download } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fmtDate } from "../lib/format";
import type { QueryRow } from "../lib/types";

type F = "active" | "OPEN,REOPENED" | "RESPONDED" | "CLOSED,CANCELLED" | "all";
const ORIGIN: Record<string, string> = { SYSTEM: "Edit check", DM: "Data manager", CRA: "CRA", MEDICAL: "Medical" };

export default function Queries() {
  const { studyId, siteId, study, can } = useAuth();
  const nav = useNavigate();
  const [filter, setFilter] = useState<F>("active");
  const [origin, setOrigin] = useState("");
  const [sel, setSel] = useState<number | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ["queries", studyId, siteId],
    queryFn: () => api.get<QueryRow[]>(`/studies/${studyId}/queries${siteId ? `?site_id=${siteId}` : ""}`),
    enabled: !!studyId,
  });
  const all = data ?? [];
  const match = (q: QueryRow) =>
    (filter === "all" || (filter === "active" ? ["OPEN", "REOPENED", "RESPONDED"].includes(q.status) : filter.split(",").includes(q.status))) && (!origin || q.origin === origin);
  const rows = all.filter(match);
  const selected = rows.find((q) => q.id === sel) ?? rows[0];
  const count = (st: string[]) => all.filter((q) => st.includes(q.status)).length;

  return (
    <div>
      <PageHeader
        eyebrow={study?.code}
        title="Query management"
        subtitle="Raise → site responds → close, or re-query and repeat the cycle. Edit-check queries close themselves when the data is corrected."
        actions={can("report.export") && <Button variant="secondary" icon={<Download className="size-4" />} onClick={() => download(`/studies/${studyId}/exports/queries.csv`, "queries.csv")}>Query report (CSV)</Button>}
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={filter}
          onChange={setFilter}
          tabs={[
            { id: "active", label: "Needs action", count: count(["OPEN", "REOPENED", "RESPONDED"]) },
            { id: "OPEN,REOPENED", label: "Open", count: count(["OPEN", "REOPENED"]) },
            { id: "RESPONDED", label: "Responded", count: count(["RESPONDED"]) },
            { id: "CLOSED,CANCELLED", label: "Closed", count: count(["CLOSED", "CANCELLED"]) },
            { id: "all", label: "All", count: all.length },
          ]}
        />
        <select className="input w-48 rounded-full" value={origin} onChange={(e) => setOrigin(e.target.value)}>
          <option value="">All origins</option>
          {Object.entries(ORIGIN).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {isLoading ? (
        <Spinner />
      ) : !rows.length ? (
        <Card>
          <Empty icon={<MessageSquareWarning />} title="No queries here" text="Nothing needs attention in this view." />
        </Card>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[1.3fr_1fr]">
          <Card className="overflow-hidden">
            <div className="max-h-[calc(100vh-280px)] overflow-y-auto scroll-thin">
              <table className="w-full">
                <thead className="sticky top-0 z-10 bg-mist">
                  <tr>
                    <th className="th">#</th>
                    <th className="th">Subject</th>
                    <th className="th">Form · field</th>
                    <th className="th">Origin</th>
                    <th className="th">Status</th>
                    <th className="th text-right">Age</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((q) => (
                    <tr key={q.id} onClick={() => setSel(q.id)} className={clsx("cursor-pointer border-t border-line/70 transition", selected?.id === q.id ? "bg-navy-900/[0.04]" : "hover:bg-mist/60")}>
                      <td className="td font-mono text-[12px] text-slate-500">{q.id}</td>
                      <td className="td">
                        <div className="font-mono text-[13px] font-semibold">{q.screening_number}</div>
                        <div className="text-[11.5px] text-slate-500">{q.visit}</div>
                      </td>
                      <td className="td">
                        <div className="text-[13px] font-medium">{q.form}</div>
                        <div className="line-clamp-1 text-[12px] text-slate-500">{q.field_label ?? "Form level"} — {q.text}</div>
                      </td>
                      <td className="td text-[12.5px]">{ORIGIN[q.origin]}</td>
                      <td className="td">
                        <StatusPill status={q.status} />
                      </td>
                      <td className={clsx("td text-right text-[12.5px] tabular-nums", (q.age_days ?? 0) > 14 && !["CLOSED", "CANCELLED"].includes(q.status) ? "font-semibold text-critical" : "text-slate-500")}>{q.age_days}d</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          {selected && (
            <div className="space-y-3">
              <Card className="flex items-center justify-between px-5 py-3">
                <div className="text-[13px]">
                  <span className="font-mono font-semibold">{selected.screening_number}</span> · {selected.form} · raised {fmtDate(selected.created_at)}
                </div>
                <Button size="sm" variant="ghost" icon={<ExternalLink className="size-3.5" />} onClick={() => nav(`/ecrf/form/${selected.form_instance_id}`)}>
                  Open CRF
                </Button>
              </Card>
              <QueryThread key={selected.id} q={selected} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
