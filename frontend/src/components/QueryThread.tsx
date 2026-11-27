import { useMutation, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Bot, CheckCheck, CornerDownRight, RotateCcw, Send, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button, StatusPill } from "./ui";
import { api, errMsg } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fmtDateTime } from "../lib/format";
import type { QueryRow } from "../lib/types";

const ORIGIN: Record<string, string> = { SYSTEM: "Edit check", DM: "Data manager", CRA: "Monitor (CRA)", MEDICAL: "Medical monitor" };

export function QueryThread({ q, onChanged }: { q: QueryRow; onChanged?: () => void }) {
  const { studyId, can } = useAuth();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const m = useMutation({
    mutationFn: (action: string) => api.post<QueryRow>(`/studies/${studyId}/queries/${q.id}/action`, { action, text }),
    onSuccess: (_, action) => {
      setText("");
      toast.success(`Query ${action === "RESPOND" ? "responded" : action === "REQUERY" ? "re-opened" : action.toLowerCase() + "d"}`);
      qc.invalidateQueries({ queryKey: ["queries"] });
      qc.invalidateQueries({ queryKey: ["form"] });
      qc.invalidateQueries({ queryKey: ["subject"] });
      onChanged?.();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const active = ["OPEN", "REOPENED", "RESPONDED"].includes(q.status);
  const canRespond = can("query.respond") && ["OPEN", "REOPENED"].includes(q.status);
  const canClose = can("query.close") && active;
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-line">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <div className="text-[12px] text-slate-500">
            #{q.id} · {ORIGIN[q.origin] ?? q.origin}
            {q.field_label && (
              <>
                {" "}· <span className="font-medium text-ink">{q.field_label}</span>
              </>
            )}
          </div>
        </div>
        <StatusPill status={q.status} />
      </div>
      <ol className="space-y-2.5">
        {q.messages.map((m) => (
          <li key={m.id} className={clsx("flex gap-2.5", m.action === "RESPOND" && "pl-6")}>
            <div className={clsx("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-[10px] text-white", m.author === "System" ? "bg-violet-500" : m.action === "RESPOND" ? "bg-emerald-600" : "bg-navy-700")}>
              {m.author === "System" ? <Bot className="size-3.5" /> : m.action === "RESPOND" ? <CornerDownRight className="size-3" /> : m.author[0]}
            </div>
            <div className="min-w-0 flex-1 rounded-xl bg-mist px-3 py-2">
              <div className="text-[11.5px] text-slate-500">
                <span className="font-semibold text-ink">{m.author}</span> · {m.action.toLowerCase()} · {fmtDateTime(m.created_at)}
              </div>
              <div className="mt-0.5 text-[13.5px]">{m.text}</div>
            </div>
          </li>
        ))}
      </ol>
      {(canRespond || canClose) && (
        <div className="mt-3 border-t border-line pt-3">
          <textarea className="input min-h-16 text-[13px]" placeholder={canRespond ? "Write your response…" : "Comment (required)"} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            {canRespond && (
              <Button size="sm" icon={<Send className="size-3.5" />} disabled={text.length < 2} loading={m.isPending} onClick={() => m.mutate("RESPOND")}>
                Respond
              </Button>
            )}
            {canClose && q.status === "RESPONDED" && (
              <Button size="sm" variant="secondary" icon={<RotateCcw className="size-3.5" />} disabled={text.length < 2} onClick={() => m.mutate("REQUERY")}>
                Re-query
              </Button>
            )}
            {canClose && ["OPEN", "REOPENED"].includes(q.status) && (
              <Button size="sm" variant="ghost" icon={<XCircle className="size-3.5" />} disabled={text.length < 2} onClick={() => m.mutate("CANCEL")}>
                Cancel
              </Button>
            )}
            {canClose && (
              <Button size="sm" variant="secondary" icon={<CheckCheck className="size-3.5" />} disabled={text.length < 2} onClick={() => m.mutate("CLOSE")}>
                Close
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
