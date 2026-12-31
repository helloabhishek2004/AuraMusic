import { useRef, useState, type CSSProperties, type PointerEvent, type WheelEvent } from 'react';
import { Knob, useKnob } from './Knob';

type Props = {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  /** What a screen reader says for the value */
  text?: string;
  vertical?: boolean;
  onChange: (value: number) => void;
  /** Steps for each turn of the wheel over it */
  wheel?: number;
};

/** The size of each knob, in pixels, as in the styles */
const DROP = { width: 30, height: 20 };
const SWITCH = { width: 37, height: 24 };

/** A slider. The browser's own one is on top, unseen, and does the work. */
export function Slider({ label, value, min = 0, max = 100, step = 1, text, vertical, onChange, wheel }: Props) {
  const box = useRef<HTMLSpanElement>(null);
  const at = (value - min) / (max - min);
  const [first] = useState(at);
  const knob = useKnob(box, at, (own) => (vertical ? own.clientHeight - DROP.height : own.clientWidth - DROP.width));
  const turn = (event: WheelEvent) => onChange(Math.max(min, Math.min(max, value - Math.sign(event.deltaY) * wheel!)));
  const letGo = () => knob.press(false);
  return (
    <span ref={box} className={vertical ? 'slider vertical' : 'slider'} style={{ '--at': first } as CSSProperties} onWheel={wheel ? turn : undefined}>
      <span className="slider-rail"><span /></span>
      <Knob held={knob.held} {...DROP} />
      <input
        type="range"
        aria-label={label}
        aria-valuetext={text}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        onPointerDown={(event) => event.button === 0 && knob.press(true)}
        onPointerUp={letGo}
        onPointerCancel={letGo}
        onBlur={letGo}
      />
    </span>
  );
}

/** How far the knob of a switch travels, in pixels, as in the styles */
const TRAVEL = 21;
/** Movement before a press counts as a drag */
const SLOP = 3;
/** Past its ends the knob follows only this much, as if on a rubber band. */
const RUBBER = 0.25;

const rubber = (at: number) => (at < 0 ? at * RUBBER : at > 1 ? 1 + (at - 1) * RUBBER : at);

/** A switch. A press slides its knob over, and it can be dragged as well. */
export function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  const box = useRef<HTMLSpanElement>(null);
  const [first] = useState(Number(on));
  const knob = useKnob(box, Number(on), () => TRAVEL);
  const drag = useRef<{ x: number; at: number; dragged: boolean } | null>(null);
  const move = (event: PointerEvent) => {
    const held = drag.current;
    if (!held) return;
    const by = (event.clientX - held.x) * (document.documentElement.dir === 'rtl' ? -1 : 1);
    if (!held.dragged && Math.abs(by) < SLOP) return;
    held.dragged = true;
    held.at = Number(on) + by / TRAVEL;
    knob.to(rubber(held.at));
  };
  const letGo = (event: PointerEvent) => {
    const held = drag.current;
    if (!held) return;
    knob.press(false);
    if (held.dragged) {
      const next = event.type === 'pointerup' ? held.at > 0.5 : on;
      knob.to(Number(next));
      if (next !== on) onChange(next);
    }
    // The click that follows a drag must not turn it back.
    setTimeout(() => {
      if (drag.current === held) drag.current = null;
    });
  };
  return (
    <span className="switch" ref={box} style={{ '--at': first } as CSSProperties}>
      <span className="switch-on" />
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={on}
        onChange={(event) => {
          if (!drag.current?.dragged) onChange(event.target.checked);
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, at: Number(on), dragged: false };
          knob.press(true);
        }}
        onPointerMove={move}
        onPointerUp={letGo}
        onPointerCancel={letGo}
        onClick={(event) => drag.current?.dragged && event.preventDefault()}
      />
      <Knob held={knob.held} {...SWITCH} />
    </span>
  );
}
