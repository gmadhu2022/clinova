import clsx from "clsx";
import type { FieldDef } from "../lib/types";

export const isVisible = (f: FieldDef, values: Record<string, string | null>) => {
  if (!f.visible_if) return true;
  const v = values[f.visible_if.field] ?? "";
  return v.split("|").includes(f.visible_if.equals);
};

export function FieldInput({ field, value, onChange, disabled, error }: { field: FieldDef; value: string | null; onChange: (v: string | null) => void; disabled?: boolean; error?: boolean }) {
  const v = value ?? "";
  const cls = clsx("input", error && "border-critical ring-4 ring-critical/10");
  const readOnly = disabled || !!field.derived_formula;
  switch (field.item_type) {
    case "TEXTAREA":
      return <textarea className={clsx(cls, "min-h-24")} value={v} maxLength={field.size ?? undefined} disabled={readOnly} onChange={(e) => onChange(e.target.value)} />;
    case "NUMBER":
      return (
        <div className="relative">
          <input
            className={clsx(cls, field.unit && "pr-16", field.derived_formula && "bg-violet-50/60 font-semibold text-violet-900")}
            inputMode="decimal"
            value={v}
            disabled={readOnly}
            onChange={(e) => onChange(e.target.value.replace(/[^0-9.\-]/g, ""))}
            placeholder={field.derived_formula ? "Auto-calculated" : field.decimals ? `0.${"0".repeat(field.decimals)}` : ""}
          />
          {field.unit && <span className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-[12px] text-slate-400">{field.unit}</span>}
        </div>
      );
    case "DATE":
      return <input className={cls} type="date" value={v} disabled={readOnly} max={new Date().toISOString().slice(0, 10)} onChange={(e) => onChange(e.target.value)} />;
    case "PARTIAL_DATE":
      return <input className={clsx(cls, "font-mono")} value={v} disabled={readOnly} placeholder="YYYY-MM-DD (UN for unknown)" onChange={(e) => onChange(e.target.value.toUpperCase())} />;
    case "TIME":
      return <input className={cls} type="time" value={v} disabled={readOnly} onChange={(e) => onChange(e.target.value)} />;
    case "SELECT":
      return (
        <select className={cls} value={v} disabled={readOnly} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">--Select--</option>
          {field.options.map((o) => (
            <option key={o.code} value={o.code}>
              {o.label}
            </option>
          ))}
        </select>
      );
    case "RADIO":
    case "YESNO":
      return (
        <div className="flex flex-wrap gap-2 pt-0.5">
          {field.options.map((o) => (
            <label
              key={o.code}
              className={clsx(
                "flex cursor-pointer items-center gap-2 rounded-full px-3.5 py-1.5 text-sm ring-1 transition",
                v === o.code ? "bg-navy-900 text-white ring-navy-900" : "bg-white text-slate-700 ring-line hover:bg-mist",
                readOnly && "cursor-not-allowed opacity-70",
              )}
            >
              <input type="radio" className="sr-only" checked={v === o.code} disabled={readOnly} onChange={() => onChange(o.code)} />
              <span className={clsx("grid size-3.5 place-items-center rounded-full ring-2", v === o.code ? "ring-white" : "ring-slate-300")}>{v === o.code && <span className="size-1.5 rounded-full bg-white" />}</span>
              {o.label}
            </label>
          ))}
          {v && !readOnly && (
            <button type="button" className="text-[12px] text-slate-400 hover:text-ink" onClick={() => onChange(null)}>
              Clear
            </button>
          )}
        </div>
      );
    case "CHECKBOX": {
      const set = new Set(v ? v.split("|") : []);
      return (
        <div className="grid gap-1.5 sm:grid-cols-2">
          {field.options.map((o) => (
            <label key={o.code} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 rounded accent-navy-800"
                checked={set.has(o.code)}
                disabled={readOnly}
                onChange={(e) => {
                  e.target.checked ? set.add(o.code) : set.delete(o.code);
                  onChange(set.size ? [...set].join("|") : null);
                }}
              />
              {o.label}
            </label>
          ))}
        </div>
      );
    }
    case "HEADER":
      return null;
    default:
      return <input className={cls} value={v} maxLength={field.size ?? undefined} disabled={readOnly} onChange={(e) => onChange(e.target.value)} />;
  }
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function ageAt(dob: string | null | undefined, ref: string | null | undefined): string | null {
  if (!dob || !DATE_RE.test(dob)) return null;
  const r = ref && DATE_RE.test(ref) ? ref : new Date().toISOString().slice(0, 10);
  const [by, bm, bd] = dob.split("-").map(Number);
  const [ry, rm, rd] = r.split("-").map(Number);
  if (r < dob) return null;
  return String(ry - by - (rm < bm || (rm === bm && rd < bd) ? 1 : 0));
}

/** Same rules as the server (services/edit_checks.derive): shown live while typing, stored on save. */
export function deriveValue(f: FieldDef, values: Record<string, string | null>, visitDate: string | null): string | null {
  const formula = f.derived_formula ?? "";
  const [kind, args = ""] = formula.split(":");
  const cols = args.split(",").filter(Boolean);
  if (kind === "AGE") {
    const ref = values[cols[1]];
    return ageAt(values[cols[0]], ref && DATE_RE.test(ref) ? ref : visitDate);
  }
  if (kind === "AGE_FROM") return ageAt(values[cols[0]], visitDate);
  if (kind === "AGE_TODAY") return ageAt(values[cols[0]], null);
  if (kind === "BMI") {
    const w = Number(values[cols[0]]), h = Number(values[cols[1]]) / 100;
    return w > 0 && h > 0 ? (w / (h * h)).toFixed(1) : null;
  }
  return null;
}

/** Plain-language description of a derived formula, e.g. "Informed Consent date − Date of birth". */
export function describeFormula(formula: string | null, labelOf: (col: string) => string): string | null {
  if (!formula) return null;
  const [kind, args = ""] = formula.split(":");
  const cols = args.split(",").filter(Boolean);
  if (kind === "AGE") return `Auto-calculated: ${cols[1] ? labelOf(cols[1]) : "visit date"} − ${labelOf(cols[0])}`;
  if (kind === "AGE_FROM") return `Auto-calculated: visit date − ${labelOf(cols[0])}`;
  if (kind === "AGE_TODAY") return `Auto-calculated from ${labelOf(cols[0])} and today's date`;
  if (kind === "BMI") return `Auto-calculated: ${labelOf(cols[0])} ÷ ${labelOf(cols[1])}²`;
  return null;
}
