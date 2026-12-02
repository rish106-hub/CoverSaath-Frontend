"use client";

// ChipGroup: one labelled set of choices, a radio group for one answer or checkboxes for many. Labels come from the backend view.
// Shared by every setup step so people, conditions and optional conditions answer the same way.
import s from "./setup.module.css";

export type ChipOption = { value: string; label: string };

type Props = {
  legend: string;
  options: readonly ChipOption[];
  selected: readonly string[];
  mode: "one" | "many";
  name: string;
  onChange: (next: string[]) => void;
};

export function ChipGroup({ legend, options, selected, mode, name, onChange }: Props) {
  const toggle = (value: string) => {
    if (mode === "one") return onChange([value]);
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  };
  return (
    <fieldset className={s.group}>
      <legend className={s.legend}>{legend}</legend>
      <div className={s.choices}>
        {options.map((o) => (
          <label key={o.value} className={s.choice}>
            <input type={mode === "one" ? "radio" : "checkbox"} name={name} value={o.value} checked={selected.includes(o.value)} onChange={() => toggle(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
