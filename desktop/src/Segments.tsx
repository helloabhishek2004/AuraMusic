import { Pill } from './Pill';
import { t } from './words';

type Props<T extends string> = { label: string; value: T; choices: readonly (readonly [T, string])[]; onChange: (value: T) => void };

export function Segments<T extends string>({ label, value, choices, onChange }: Props<T>) {
  const at = choices.findIndex(([choice]) => choice === value);
  return (
    <div className="segments" role="group" aria-label={t(label)}>
      {at >= 0 && <Pill of="[aria-pressed=true]" at={at} className="segment-pill" />}
      {choices.map(([choice, name]) => (
        <button type="button" key={choice} aria-pressed={choice === value} onClick={() => onChange(choice)}><span>{t(name)}</span></button>
      ))}
    </div>
  );
}
