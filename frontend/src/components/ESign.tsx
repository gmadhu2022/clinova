import { useState, type ReactNode } from "react";
import { Fingerprint, ShieldCheck } from "lucide-react";
import { Button, Field, Modal } from "./ui";
import { useAuth } from "../lib/auth";

/**
 * Electronic-signature dialog (21 CFR 11.50 / 11.200): shows the signature
 * manifest (printed name, date/time, meaning) and requires the password.
 */
export function ESignModal({
  open,
  onClose,
  meaning,
  title = "Electronic signature",
  onSign,
  extra,
  requireReason,
}: {
  open: boolean;
  onClose: () => void;
  meaning: string;
  title?: string;
  onSign: (password: string, reason: string) => Promise<void>;
  extra?: ReactNode;
  requireReason?: boolean;
}) {
  const { me } = useAuth();
  const [pw, setPw] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const submit = async () => {
    setBusy(true);
    setErr("");
    try {
      await onSign(pw, reason);
      setPw("");
      setReason("");
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Signature failed");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <Fingerprint className="size-4 text-violet-600" /> {title}
        </span>
      }
      subtitle="Your signature is legally binding and equivalent to a handwritten signature."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gradient" onClick={submit} loading={busy} disabled={!pw || (requireReason && reason.length < 3)} icon={<ShieldCheck className="size-4" />}>
            Sign
          </Button>
        </>
      }
    >
      <div className="mb-4 rounded-2xl bg-mist p-4 text-[13px]">
        <div className="grid grid-cols-[110px_1fr] gap-y-1.5">
          <span className="text-slate-500">Signer</span>
          <span className="font-medium">{me?.full_name}</span>
          <span className="text-slate-500">User name</span>
          <span className="font-mono text-[12px]">{me?.email}</span>
          <span className="text-slate-500">Date / time</span>
          <span>{new Date().toLocaleString("en-GB")} (recorded in UTC)</span>
          <span className="text-slate-500">Meaning</span>
          <span className="font-medium text-navy-800">{meaning}</span>
        </div>
      </div>
      {extra}
      {requireReason && (
        <Field label="Reason" required className="mb-3">
          <textarea className="input min-h-20" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      )}
      <Field label="Password" required error={err}>
        <input className="input" type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === "Enter" && pw && submit()} autoComplete="current-password" />
      </Field>
    </Modal>
  );
}

export function ReasonModal({
  open,
  onClose,
  title,
  description,
  onSubmit,
  confirmLabel = "Confirm",
  placeholder,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  onSubmit: (reason: string) => Promise<void>;
  confirmLabel?: string;
  placeholder?: string;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const presets = ["Transcription error", "Source document updated", "Data clarification from query", "Late information received"];
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle={description}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={busy}
            disabled={reason.trim().length < 3}
            onClick={async () => {
              setBusy(true);
              setErr("");
              try {
                await onSubmit(reason.trim());
                setReason("");
                onClose();
              } catch (e) {
                setErr(e instanceof Error ? e.message : "Failed");
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap gap-1.5">
        {presets.map((p) => (
          <button key={p} onClick={() => setReason(p)} className="rounded-full bg-mist px-3 py-1 text-xs text-slate-700 ring-1 ring-line hover:bg-white">
            {p}
          </button>
        ))}
      </div>
      <Field label="Reason for change" required error={err}>
        <textarea className="input min-h-24" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder={placeholder ?? "Recorded permanently in the audit trail"} />
      </Field>
    </Modal>
  );
}
