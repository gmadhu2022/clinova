import clsx from "clsx";
import { useId } from "react";

/**
 * Clinova brand mark.
 *
 * Badge: a deep-navy tile holding a gradient "C" ring that slowly turns (the trial
 * lifecycle), two orbiting particles (subjects moving through visits), and an ECG
 * trace that redraws itself with a glowing blip riding along it (the heartbeat of
 * the trial). Wordmark: extended heavy italic "CLINOVA" with a light sweep, and a
 * "CLINICAL TRIALS" tagline led by a live pulse dot.
 */
export function Logo({
  tone = "dark",
  size = "md",
  tagline = true,
  animated = true,
}: {
  tone?: "dark" | "light";
  size?: "sm" | "md" | "lg" | "xl";
  tagline?: boolean;
  animated?: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const mark = { sm: 34, md: 44, lg: 58, xl: 76 }[size];
  const text = { sm: "text-[19px]", md: "text-[25px]", lg: "text-[34px]", xl: "text-5xl" }[size];
  const tag = { sm: "text-[7.5px]", md: "text-[9px]", lg: "text-[11px]", xl: "text-sm" }[size];
  const ecg = "M10 33h8.5l3.5-8 5.5 17 4.5-13 2.5 4H54";
  return (
    <div className="flex select-none items-center gap-3" aria-label="Clinova — Clinical Trials">
      <svg width={mark} height={mark} viewBox="0 0 64 64" aria-hidden className={clsx(animated && "logo-badge")}>
        <defs>
          <linearGradient id={`bg${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#1e3a8a" />
            <stop offset="1" stopColor="#0b1530" />
          </linearGradient>
          <linearGradient id={`ring${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#f0abfc" />
            <stop offset=".45" stopColor="#a855f7" />
            <stop offset="1" stopColor="#38bdf8" />
          </linearGradient>
          <filter id={`glow${uid}`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="1.6" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <rect x="1" y="1" width="62" height="62" rx="17" fill={`url(#bg${uid})`} />
        <rect x="1.5" y="1.5" width="61" height="61" rx="16.5" fill="none" stroke="white" strokeOpacity=".14" />
        <g className={animated ? "logo-ring" : undefined}>
          <path d="M46 16.5A21.5 21.5 0 1 0 46 47.5" fill="none" stroke={`url(#ring${uid})`} strokeWidth="6" strokeLinecap="round" />
        </g>
        {animated && (
          <g>
            <circle r="2.4" fill="#f0abfc" filter={`url(#glow${uid})`}>
              <animateMotion dur="6s" repeatCount="indefinite" path="M32 8a24 24 0 1 1 -0.1 0" />
            </circle>
            <circle r="1.6" fill="#7dd3fc" opacity=".9">
              <animateMotion dur="9s" repeatCount="indefinite" path="M32 13a19 19 0 1 0 0.1 0" />
            </circle>
          </g>
        )}
        <path d={ecg} fill="none" stroke="#ffffff" strokeOpacity=".22" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
        <path d={ecg} fill="none" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" filter={`url(#glow${uid})`} className={animated ? "logo-ecg" : undefined} />
        {animated && (
          <circle r="2.6" fill="#f0abfc" filter={`url(#glow${uid})`}>
            <animateMotion dur="2.6s" repeatCount="indefinite" keyPoints="0;1" keyTimes="0;1" calcMode="linear" path={ecg} />
          </circle>
        )}
      </svg>
      <div className="leading-none">
        <div
          className={clsx("logo-word font-brand font-extrabold uppercase", text, tone === "dark" ? "logo-word-dark" : "logo-word-light", animated && "logo-word-shine")}
          style={{ fontStretch: "125%", transform: "skewX(-10deg)", letterSpacing: "0.03em" }}
        >
          Clinova
        </div>
        {tagline && (
          <div
            className={clsx("mt-1.5 flex items-center gap-1.5 font-brand font-semibold uppercase", tag, tone === "dark" ? "text-navy-700" : "text-fuchsia-200", animated && "logo-tagline")}
            style={{ letterSpacing: "0.42em", fontStretch: "112.5%" }}
          >
            <span className={clsx("inline-block size-[0.75em] rounded-full", tone === "dark" ? "bg-fuchsia-500" : "bg-fuchsia-400", animated && "logo-live")} />
            Clinical Trials
          </div>
        )}
      </div>
    </div>
  );
}
