import { useQuery } from "@tanstack/react-query";
import { BarChart3, Database, Download, FileSpreadsheet, History, MessageSquareWarning } from "lucide-react";
import { Bar, BarChart, CartesianGrid, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { Button, Card, CardHeader, PageHeader, Spinner } from "../components/ui";
import { api, download, errMsg } from "../lib/api";
import { useAuth } from "../lib/auth";

interface Portfolio { id: number; code: string; title: string; status: string; phase: string; enrolled: number; target: number; open_queries: number; sites: number }
interface Dash { form_status: Record<string, number>; site_queue: { site: string; enrolled: number; target: number; open_queries: number; answered_queries: number; ready_for_sdv: number }[] }

const S = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100"];
const tt = { borderRadius: 12, border: "1px solid #e4e8ef", fontSize: 12 };

export default function Reports() {
  const { studyId, study, can } = useAuth();
  const { data: port } = useQuery({ queryKey: ["portfolio"], queryFn: () => api.get<Portfolio[]>("/portfolio") });
  const { data: dash } = useQuery({ queryKey: ["dashboard", studyId, null], queryFn: () => api.get<Dash>(`/studies/${studyId}/dashboard`), enabled: !!studyId });
  const dl = (path: string, name: string) => download(`/studies/${studyId}${path}`, name).catch((e) => toast.error(errMsg(e)));
  const exports = [
    { icon: <Database className="size-5" />, title: "Clinical data", text: "Every item value with subject, site, visit, form and status — long format, ready for SAS / R / Python.", path: "/exports/data.csv", file: `${study?.number}_data.csv` },
    { icon: <MessageSquareWarning className="size-5" />, title: "Query report", text: "All queries with origin, status and the full conversation thread.", path: "/exports/queries.csv", file: `${study?.number}_queries.csv` },
    { icon: <History className="size-5" />, title: "Audit trail", text: "Complete hash-chained audit trail for inspection (21 CFR 11.10(e)).", path: "/exports/audit.csv", file: `${study?.number}_audit_trail.csv` },
  ];
  const siteData = dash?.site_queue.map((s) => ({ site: s.site.split(" - ")[0], Enrolled: s.enrolled, "Open queries": s.open_queries, "Ready for SDV": s.ready_for_sdv })) ?? [];
  const order = ["NOT_STARTED", "INCOMPLETE", "SUBMITTED", "SDV", "SIGNED", "FROZEN", "LOCKED"];
  const formData = dash ? order.map((k) => ({ name: k.replace("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()), Forms: dash.form_status[k] ?? 0 })) : [];
  return (
    <div>
      <PageHeader eyebrow={study?.code} title="Reports & exports" subtitle="Operational reports and data extracts. Exports are logged in the audit trail." />
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        {exports.map((e) => (
          <Card key={e.title} className="flex flex-col p-6">
            <div className="mb-4 grid size-11 place-items-center rounded-2xl bg-navy-900/5 text-navy-700">{e.icon}</div>
            <div className="font-semibold">{e.title}</div>
            <p className="mt-1 flex-1 text-[13px] text-slate-500">{e.text}</p>
            <Button className="mt-5 w-fit" variant="secondary" size="sm" icon={<Download className="size-3.5" />} disabled={!can("report.export")} onClick={() => dl(e.path, e.file)}>
              Download CSV
            </Button>
          </Card>
        ))}
      </div>
      <div className="mb-6 grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Site performance" subtitle="Enrolled subjects, open queries and forms awaiting SDV per site" icon={<BarChart3 className="size-4" />} />
          <div className="h-72 px-3 pb-4">
            {!dash ? <Spinner /> : (
              <ResponsiveContainer>
                <BarChart data={siteData} margin={{ top: 16, right: 16, left: -16 }} barGap={2}>
                  <CartesianGrid stroke="#eef1f5" vertical={false} />
                  <XAxis dataKey="site" tickFormatter={(v) => `Site ${v}`} tick={{ fontSize: 12, fill: "#52514e" }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "#52514e" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tt} cursor={{ fill: "#f3f5f9" }} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  {["Enrolled", "Open queries", "Ready for SDV"].map((k, i) => (
                    <Bar key={k} dataKey={k} fill={S[i]} radius={[4, 4, 0, 0]} maxBarSize={28}>
                      <LabelList dataKey={k} position="top" style={{ fontSize: 11, fill: "#0b0b0b" }} />
                    </Bar>
                  ))}
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title="CRF workflow funnel" subtitle="Forms by current review status" icon={<FileSpreadsheet className="size-4" />} />
          <div className="h-72 px-3 pb-4">
            {!dash ? <Spinner /> : (
              <ResponsiveContainer>
                <BarChart data={formData} margin={{ top: 16, right: 16, left: -16 }}>
                  <CartesianGrid stroke="#eef1f5" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11.5, fill: "#52514e" }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "#52514e" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tt} cursor={{ fill: "#f3f5f9" }} />
                  <Bar dataKey="Forms" fill={S[0]} radius={[4, 4, 0, 0]} maxBarSize={40}>
                    <LabelList dataKey="Forms" position="top" style={{ fontSize: 11, fill: "#0b0b0b" }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>
      <Card className="overflow-hidden">
        <CardHeader title="Study portfolio" subtitle="All studies you have access to" />
        <table className="w-full">
          <thead className="bg-mist/70"><tr><th className="th">Study</th><th className="th">Phase</th><th className="th">Environment</th><th className="th">Sites</th><th className="th">Enrolled</th><th className="th">Open queries</th></tr></thead>
          <tbody>
            {port?.map((p) => (
              <tr key={p.id} className="border-t border-line/70">
                <td className="td"><div className="font-mono text-[13px] font-semibold">{p.code}</div><div className="line-clamp-1 max-w-xl text-[12px] text-slate-500">{p.title}</div></td>
                <td className="td">{p.phase}</td>
                <td className="td">{p.status}</td>
                <td className="td">{p.sites}</td>
                <td className="td">{p.enrolled} / {p.target}</td>
                <td className="td">{p.open_queries}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
