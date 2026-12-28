"use client";
import { useId } from "react";

export const Num = ({ label, value, onChange, ...p }: { label: string; value: string; onChange: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value">) => (
  <label>{label}<input inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} {...p} /></label>
);

export const Seg = <T extends string | number | boolean>({ label, value, options, onChange }: { label: string; value: T | null; options: [T, string][]; onChange: (v: T) => void }) => {
  const id = useId();
  return (
    <div className="lab"><span id={id}>{label}</span>
      <div className="seg" role="group" aria-labelledby={id}>
        {options.map(([v, t]) => <button type="button" key={String(v)} aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}
      </div>
    </div>
  );
};

export const Chips = ({ label, all, value, onChange }: { label: string; all: string[]; value: string[]; onChange: (v: string[]) => void }) => {
  const id = useId();
  return (
    <div className="lab"><span id={id}>{label}</span>
      <div className="chips" role="group" aria-labelledby={id}>
        {[...new Set([...all, ...value])].map((t) => (
          <button type="button" key={t} aria-pressed={value.includes(t)} onClick={() => onChange(value.includes(t) ? value.filter((x) => x !== t) : [...value, t])}>{t}</button>
        ))}
      </div>
    </div>
  );
};
