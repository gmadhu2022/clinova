import { useQuery } from "@tanstack/react-query";
import {
  Activity, AlertTriangle, CalendarDays, CheckCircle2, ClipboardCheck, Clock3, FileCheck2, FileSignature, FlaskConical,
  Lock, MapPin, ShieldAlert, Snowflake, Sparkles, UserCheck, Users,
} from "lucide-react";
import { Link } from "react-router-dom";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardHeader, Empty, Progress, Spinner, StatusPill } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fmtDateTime, greeting, titleCase } from "../lib/format";
import type { AuditRow } from "../lib/types";

interface Dash {
  study: { code: string; title: string; status: string; target: number; blinding: string; phase: string };
  kpis: Record<string, number>;
  form_status: Record<string, number>;
  completion: number;
  locked_pct: number;
  site_queue: { site_id: number; site: string; pi: string; enrolled: number; target: number; open_queries: number; answered_queries: number; ready_for_sdv: number; left_to_enroll: number }[];
  query_age: { closed: number; open_le_14: number; open_gt_14: number };
  queries_by_origin: Record<string, number>;
  subject_status: Record<string, number>;
  deviations_by_severity: Record<string, number>;
  enrollment_trend: { month: string; new: number; cumulative: number }[];
  recent_activity: AuditRow[];
}

const SERIES = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300"];
const tooltipStyle = { borderRadius: 12, border: "1px solid #e4e8ef", boxShadow: "0 12px 32px -12px rgba(15,27,45,.25)", fontSize: 12 };

export default function Dashboard() {
  const { me, studyId, siteId, study } = useAuth();
  const { data, isLoading } = useQuery({
    queryKey: ["dashboard", studyId, siteId],
    queryFn: () => api.get<Dash>(`/studies/${studyId}/dashboard${siteId ? `?site_id=${siteId}` : ""}`),
    enabled: !!studyId,
    refetchInterval: 60_000,
  });
  if (!studyId) return <Empty icon={<FlaskConical />} title="No study assigned" text="Ask your study administrator to add you to a study team." />;
  if (isLoading || !data) return <Spinner label="Loading dashboard…" />;

  const k = data.kpis;
  const tiles = [
    { label: "Total studies", value: k.studies, icon: <ClipboardCheck className="size-5" />, tint: "text-sky-600 bg-sky-50" },
    { label: "Sites", value: k.sites, icon: <MapPin className="size-5" />, tint: "text-indigo-600 bg-indigo-50" },
    { label: "Visits", value: k.visits, icon: <CalendarDays className="size-5" />, tint: "text-rose-600 bg-rose-50" },
    { label: "Patient enrollment", value: k.enrolled, icon: <UserCheck className="size-5" />, tint: "text-emerald-600 bg-emerald-50", sub: `${k.randomized} randomized` },
    { label: "Active studies", value: k.active_studies, icon: <Activity className="size-5" />, tint: "text-teal-600 bg-teal-50" },
  ];
  const pipeline = [
    { key: "SUBMITTED", label: "Submitted", icon: <FileCheck2 className="size-4" /> },
    { key: "SDV", label: "SDV", icon: <Clock3 className="size-4" /> },
    { key: "SIGNED", label: "PI signed", icon: <FileSignature className="size-4" /> },
    { key: "FROZEN", label: "Freeze", icon: <Snowflake className="size-4" /> },
    { key: "LOCKED", label: "Locked", icon: <Lock className="size-4" /> },
  ];
  const qa = data.query_age;
  const qTotal = qa.closed + qa.open_le_14 + qa.open_gt_14 || 1;
  const statusData = Object.entries(data.subject_status).map(([s, n]) => ({ name: titleCase(s), value: n }));
  const originNames: Record<string, string> = { SYSTEM: "Edit check (system)", DM: "Data manager", CRA: "Monitor (CRA)", MEDICAL: "Medical monitor" };
  const originData = Object.entries(data.queries_by_origin).map(([o, n]) => ({ name: originNames[o] ?? o, value: n }));
  const firstName = me?.full_name.replace(/^Dr\.?\s+/, "").split(" ")[0];

  return (
    <div className="space-y-6">
      <Card className="rise flex flex-wrap items-center justify-between gap-4 px-6 py-5">
        <div className="flex items-center gap-4">
          <div className="grid size-11 place-items-center rounded-2xl brand-gradient text-white shadow-lift">
            <Sparkles className="size-5" />
          </div>
          <div>
            <div className="text-lg font-semibold">
              {greeting()}, {firstName}
            </div>
            <div className="text-[13px] text-slate-500">
              {data.study.code} · Phase {data.study.phase} · {data.study.title.slice(0, 90)}
              {data.study.title.length > 90 ? "…" : ""}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-6">
          <div className="text-right">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Enrollment vs target</div>
            <div className="text-lg font-semibold">
              {k.enrolled} <span className="text-sm font-normal text-slate-400">/ {data.study.target}</span>
            </div>
          </div>
          <div className="w-40">
            <Progress value={(100 * k.enrolled) / (data.study.target || 1)} tone="gradient" />
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        {tiles.map((t, i) => (
          <Card key={t.label} className="rise p-5 transition hover:-translate-y-0.5 hover:shadow-lift" style={{ animationDelay: `${i * 50}ms` }}>
            <div className="flex items-start justify-between">
              <div className={`grid size-10 place-items-center rounded-xl ${t.tint}`}>{t.icon}</div>
              <div className="text-[32px] leading-none font-semibold tracking-tight">{t.value}</div>
            </div>
            <div className="mt-4 text-[13px] font-medium text-slate-600">{t.label}</div>
            {t.sub && <div className="text-[12px] text-slate-400">{t.sub}</div>}
          </Card>
        ))}
      </div>

      <Card className="rise">
        <CardHeader
          title="Form review status"
          subtitle="Forms · Submitted → SDV → PI signed → Freeze → Locked"
          action={
            <div className="text-right text-[12px] text-slate-500">
              Locked / submitted <span className="font-semibold text-emerald-700">{data.locked_pct}%</span>
              <div>Overall completion {data.completion}%</div>
            </div>
          }
        />
        <div className="grid grid-cols-5 gap-3 px-6 pb-6">
          {pipeline.map((p, i) => (
            <div key={p.key} className="relative rounded-2xl bg-mist px-4 py-5 text-center">
              <div className="mx-auto mb-2 grid size-9 place-items-center rounded-full bg-white text-navy-700 shadow-soft">{p.icon}</div>
              <div className="text-3xl font-semibold">{data.form_status[p.key] ?? 0}</div>
              <div className="mt-1 text-[13px] text-slate-500">{p.label}</div>
              {i < pipeline.length - 1 && <div className="absolute top-1/2 -right-2.5 z-10 hidden h-px w-2 bg-slate-300 md:block" />}
            </div>
          ))}
        </div>
      </Card>

      <div className="grid gap-6">
        <Card className="rise overflow-hidden">
          <CardHeader title="Site review queue" subtitle={`${data.study.code} · ${siteId ? "selected site" : "all sites"}`} icon={<Users className="size-4" />} />
          <div className="overflow-x-auto px-2 pb-3">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="th">Study name</th>
                  <th className="th">Site</th>
                  <th className="th">Enrolled</th>
                  <th className="th text-center">Open queries</th>
                  <th className="th text-center">Responded</th>
                  <th className="th text-center">Ready for SDV</th>
                  <th className="th">Need to do</th>
                </tr>
              </thead>
              <tbody>
                {data.site_queue.length > 0 && (() => {
                  const t = data.site_queue.reduce((a, s) => ({ enrolled: a.enrolled + s.enrolled, target: a.target + s.target, open: a.open + s.open_queries, ans: a.ans + s.answered_queries, sdv: a.sdv + s.ready_for_sdv, left: a.left + s.left_to_enroll }), { enrolled: 0, target: 0, open: 0, ans: 0, sdv: 0, left: 0 });
                  return (
                    <tr className="border-t border-line/70 bg-mist/50">
                      <td className="td"><div className="font-semibold text-navy-900">{data.study.code.split("/").slice(-3, -2)[0] || data.study.code}</div><div className="text-[10.5px] font-semibold tracking-wider text-slate-400 uppercase">This study</div></td>
                      <td className="td"><div className="font-semibold text-navy-900">All sites</div><div className="text-[10.5px] font-semibold tracking-wider text-slate-400 uppercase">Total</div></td>
                      <td className="td w-36"><div className="text-[13px] font-medium">{t.enrolled} <span className="text-slate-400">/ {t.target}</span></div><Progress value={(100 * t.enrolled) / (t.target || 1)} className="mt-1.5" /></td>
                      <td className="td text-center font-semibold">{t.open}</td>
                      <td className="td text-center font-semibold">{t.ans}</td>
                      <td className="td text-center font-semibold">{t.sdv}</td>
                      <td className="td text-[12.5px] text-slate-600"><div className="text-[10.5px] font-semibold tracking-wider text-slate-400 uppercase">Need to do</div>{t.open} open · {t.sdv} SDV · {t.left} left to enroll</td>
                    </tr>
                  );
                })()}
                {data.site_queue.map((s) => (
                  <tr key={s.site_id} className="border-t border-line/70 hover:bg-mist/60">
                    <td className="td"><div className="font-semibold text-navy-900">{data.study.code.split("/").slice(-3, -2)[0] || data.study.code}</div><div className="text-[10.5px] font-semibold tracking-wider text-slate-400 uppercase">{siteId ? "Selected study" : "Site"}</div></td>
                    <td className="td">
                      <div className="font-semibold text-navy-900">{s.site}</div>
                      <div className="text-xs text-slate-500">{s.pi}</div>
                    </td>
                    <td className="td w-36">
                      <div className="text-[13px] font-medium">
                        {s.enrolled} <span className="text-slate-400">/ {s.target}</span>
                      </div>
                      <Progress value={(100 * s.enrolled) / (s.target || 1)} className="mt-1.5" />
                    </td>
                    <td className="td text-center font-medium">{s.open_queries}</td>
                    <td className="td text-center font-medium">{s.answered_queries}</td>
                    <td className="td text-center font-medium">{s.ready_for_sdv}</td>
                    <td className="td text-[12.5px] text-slate-600">
                      <div className="text-[10.5px] font-semibold tracking-wider text-slate-400 uppercase">{siteId ? "Selected site" : "Need to do"}</div>
                      {s.open_queries} open · {s.ready_for_sdv} SDV · {s.left_to_enroll} left to enroll
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="rise">
          <CardHeader title="Query age" subtitle={`${qa.open_le_14 + qa.open_gt_14} open of ${qa.closed + qa.open_le_14 + qa.open_gt_14} total`} icon={<Clock3 className="size-4" />} />
          <div className="px-6 pb-6">
            <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Query age distribution">
              <div className="h-full bg-good" style={{ width: `${(100 * qa.closed) / qTotal}%` }} title={`Closed: ${qa.closed}`} />
              <div className="h-full bg-warning" style={{ width: `${(100 * qa.open_le_14) / qTotal}%` }} title={`Open ≤ 14 days: ${qa.open_le_14}`} />
              <div className="h-full bg-critical" style={{ width: `${(100 * qa.open_gt_14) / qTotal}%` }} title={`Open > 14 days: ${qa.open_gt_14}`} />
            </div>
            <div className="mt-5 grid grid-cols-3 gap-3">
              {[
                ["Closed", qa.closed, "bg-good", <CheckCircle2 key="c" className="size-3.5 text-good" />],
                ["Open ≤ 14 days", qa.open_le_14, "bg-warning", <Clock3 key="o" className="size-3.5 text-amber-600" />],
                ["Open > 14 days", qa.open_gt_14, "bg-critical", <AlertTriangle key="x" className="size-3.5 text-critical" />],
              ].map(([l, v, , icon]) => (
                <div key={l as string} className="rounded-2xl bg-mist p-3">
                  <div className="flex items-center gap-1.5 text-[12px] text-slate-500">
                    {icon}
                    {l}
                  </div>
                  <div className="mt-1 text-2xl font-semibold">{v as number}</div>
                </div>
              ))}
            </div>
            <div className="mt-5">
              <div className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-slate-400">Queries by origin</div>
              {originData.length ? (
                <ResponsiveContainer width="100%" height={36 * originData.length + 10}>
                  <BarChart data={originData} layout="vertical" margin={{ left: 0, right: 30 }} barCategoryGap={8}>
                    <XAxis type="number" hide allowDecimals={false} />
                    <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 12, fill: "#52514e" }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "#f3f5f9" }} />
                    <Bar dataKey="value" name="Queries" fill={SERIES[0]} radius={[0, 4, 4, 0]} barSize={16}>
                      <LabelList dataKey="value" position="right" style={{ fontSize: 12, fill: "#0b0b0b" }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="text-sm text-slate-400">No queries yet</div>
              )}
            </div>
          </div>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="rise xl:col-span-2">
          <CardHeader title="Cumulative enrollment" subtitle="Subjects screened (by week of screening visit) against the study target" />
          <div className="h-64 px-3 pb-4">
            {data.enrollment_trend.length ? (
              <ResponsiveContainer>
                <AreaChart data={data.enrollment_trend} margin={{ top: 10, right: 24, left: -10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="enr" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stopColor={SERIES[0]} stopOpacity={0.25} />
                      <stop offset="1" stopColor={SERIES[0]} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#eef1f5" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 12, fill: "#52514e" }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 12, fill: "#52514e" }} axisLine={false} tickLine={false} allowDecimals={false} domain={[0, Math.max(data.study.target, 1)]} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <ReferenceLine y={data.study.target} stroke="#94a3b8" strokeDasharray="4 4" label={{ value: `Target ${data.study.target}`, position: "insideTopRight", fontSize: 11, fill: "#52514e" }} />
                  <Area type="monotone" dataKey="cumulative" name="Cumulative subjects" stroke={SERIES[0]} strokeWidth={2} fill="url(#enr)" dot={{ r: 4, strokeWidth: 2, fill: "#fff" }} activeDot={{ r: 6 }} />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <Empty title="No subjects yet" />
            )}
          </div>
        </Card>
        <Card className="rise">
          <CardHeader title="Subject status" subtitle="Current disposition" />
          <div className="px-3 pb-4">
            {statusData.length ? (
              <ResponsiveContainer width="100%" height={Math.max(180, statusData.length * 40)}>
                <BarChart data={statusData} layout="vertical" margin={{ left: 0, right: 30 }} barCategoryGap={8}>
                  <XAxis type="number" hide allowDecimals={false} />
                  <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 12, fill: "#52514e" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "#f3f5f9" }} />
                  <Bar dataKey="value" name="Subjects" radius={[0, 4, 4, 0]} barSize={18}>
                    {statusData.map((_, i) => (
                      <Cell key={i} fill={SERIES[i % SERIES.length]} />
                    ))}
                    <LabelList dataKey="value" position="right" style={{ fontSize: 12, fill: "#0b0b0b" }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <Empty title="No subjects yet" />
            )}
          </div>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="rise xl:col-span-2">
          <CardHeader title="Recent activity" subtitle="Latest entries from the audit trail" action={<Link to="/audit" className="text-[13px] font-medium text-navy-700 hover:underline">View all</Link>} />
          <ul className="px-6 pb-5">
            {data.recent_activity.map((a) => (
              <li key={a.id} className="flex items-start gap-3 border-t border-line/60 py-2.5 first:border-0">
                <div className="mt-1.5 size-2 shrink-0 rounded-full bg-navy-600" />
                <div className="min-w-0 flex-1 text-[13px]">
                  <span className="font-medium">{titleCase(a.action)}</span>
                  {a.field && <span className="text-slate-500"> · {a.field}</span>}
                  {a.new_value && <span className="text-slate-500"> → {a.new_value.slice(0, 60)}</span>}
                  <div className="text-[11.5px] text-slate-400">
                    {a.user} · {fmtDateTime(a.ts)}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="rise">
          <CardHeader title="Protocol deviations" subtitle="Open, by severity" icon={<ShieldAlert className="size-4" />} />
          <div className="space-y-3 px-6 pb-6">
            {["CRITICAL", "MAJOR", "MINOR"].map((s) => (
              <div key={s} className="flex items-center justify-between rounded-2xl bg-mist px-4 py-3">
                <StatusPill status={s} />
                <span className="text-xl font-semibold">{data.deviations_by_severity[s] ?? 0}</span>
              </div>
            ))}
            <Link to="/deviations" className="block pt-1 text-center text-[13px] font-medium text-navy-700 hover:underline">
              Manage deviations
            </Link>
          </div>
        </Card>
      </div>
      {study && <p className="text-center text-[11.5px] text-slate-400">Data refreshes every minute · all times shown in your local time zone, stored in UTC</p>}
    </div>
  );
}
