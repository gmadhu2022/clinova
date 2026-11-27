import { useQuery } from "@tanstack/react-query";
import { History, ShieldCheck } from "lucide-react";
import { Drawer, Empty, Spinner } from "./ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fmtDateTime, titleCase } from "../lib/format";
import type { AuditRow } from "../lib/types";

export function AuditDrawer({ formId, field, open, onClose }: { formId: number; field?: string | null; open: boolean; onClose: () => void }) {
  const { studyId } = useAuth();
  const { data, isLoading } = useQuery({
    queryKey: ["form-audit", formId],
    queryFn: () => api.get<AuditRow[]>(`/studies/${studyId}/forms/${formId}/audit`),
    enabled: open,
  });
  const rows = (data ?? []).filter((r) => !field || r.field === field);
  return (
    <Drawer open={open} onClose={onClose} title={<span className="flex items-center gap-2"><History className="size-4" /> Audit trail{field ? ` · ${field}` : ""}</span>} subtitle="Computer-generated, time-stamped, tamper-evident (SHA-256 chained)">
      {isLoading ? (
        <Spinner />
      ) : !rows.length ? (
        <Empty title="No audit entries" />
      ) : (
        <ol className="relative mx-6 my-5 border-l border-line">
          {rows.map((r) => (
            <li key={r.id} className="mb-5 ml-5">
              <span className="absolute -left-[5px] mt-1.5 size-2.5 rounded-full bg-navy-700 ring-4 ring-white" />
              <div className="text-[12px] text-slate-500">
                {fmtDateTime(r.ts)} · <span className="font-medium text-ink">{r.user}</span>
              </div>
              <div className="mt-0.5 text-[13.5px] font-semibold">
                {titleCase(r.action)}
                {r.field && <span className="font-mono text-[12px] font-normal text-slate-500"> · {r.field}</span>}
              </div>
              {(r.old_value !== null || r.new_value !== null) && (
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px]">
                  <span className="rounded-lg bg-rose-50 px-2 py-0.5 text-rose-800 line-through decoration-rose-300">{r.old_value ?? "∅"}</span>
                  <span className="text-slate-400">→</span>
                  <span className="rounded-lg bg-emerald-50 px-2 py-0.5 text-emerald-800">{r.new_value ?? "∅"}</span>
                </div>
              )}
              {r.reason && <div className="mt-1.5 text-[12.5px] text-slate-600">Reason: {r.reason}</div>}
              <div className="mt-1 flex items-center gap-1 font-mono text-[10px] text-slate-400">
                <ShieldCheck className="size-3" /> {r.hash.slice(0, 24)}…
              </div>
            </li>
          ))}
        </ol>
      )}
    </Drawer>
  );
}
