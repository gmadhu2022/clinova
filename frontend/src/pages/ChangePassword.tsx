import { CheckCircle2, Circle, KeyRound } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Logo } from "../components/Logo";
import { Button, Field } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";

export default function ChangePassword({ forced }: { forced?: boolean }) {
  const { refreshMe, me, logout } = useAuth();
  const nav = useNavigate();
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const rules: [string, boolean][] = [
    ["At least 10 characters", pw.length >= 10],
    ["Upper- and lowercase letters", /[A-Z]/.test(pw) && /[a-z]/.test(pw)],
    ["A digit", /\d/.test(pw)],
    ["A special character", /[^A-Za-z0-9]/.test(pw)],
    ["Passwords match", !!pw && pw === pw2],
  ];
  const submit = async () => {
    setBusy(true);
    setErr("");
    try {
      await api.post("/auth/change-password", { current_password: cur, new_password: pw });
      await refreshMe();
      toast.success("Password changed");
      nav("/");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={forced ? "grid min-h-screen place-items-center bg-mist p-6" : "mx-auto max-w-lg"}>
      <div className="rise card w-full max-w-lg p-8">
        {forced && (
          <div className="mb-6">
            <Logo size="sm" />
          </div>
        )}
        <div className="mb-1 flex items-center gap-2 text-lg font-semibold">
          <KeyRound className="size-5 text-navy-700" /> {forced ? "Set a new password" : "Change password"}
        </div>
        <p className="mb-6 text-sm text-slate-500">
          {forced ? `Welcome ${me?.full_name}. Your password is temporary or has expired.` : "Passwords expire every 90 days and cannot repeat your last five."}
        </p>
        <div className="space-y-4">
          <Field label="Current password" required>
            <input className="input" type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" />
          </Field>
          <Field label="New password" required>
            <input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
          </Field>
          <Field label="Confirm new password" required error={err}>
            <input className="input" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
          </Field>
        </div>
        <ul className="mt-5 grid grid-cols-2 gap-2 text-[13px]">
          {rules.map(([t, ok]) => (
            <li key={t} className={ok ? "flex items-center gap-1.5 text-emerald-700" : "flex items-center gap-1.5 text-slate-500"}>
              {ok ? <CheckCircle2 className="size-4" /> : <Circle className="size-4" />} {t}
            </li>
          ))}
        </ul>
        <div className="mt-7 flex justify-between">
          {forced ? (
            <Button variant="ghost" onClick={() => logout()}>
              Sign out
            </Button>
          ) : (
            <span />
          )}
          <Button onClick={submit} loading={busy} disabled={!rules.every(([, ok]) => ok) || !cur}>
            Update password
          </Button>
        </div>
      </div>
    </div>
  );
}
