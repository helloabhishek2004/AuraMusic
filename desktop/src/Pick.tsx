import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from './Icon';
import { Pill } from './Pill';

type Props = {
  label: string;
  value: string;
  /** Each one's value, its name, and a second name that also finds it */
  choices: readonly (readonly [string, string, string])[];
  onChange: (value: string) => void;
};

/** Letters typed within this time are one word, in milliseconds */
const WORD = 700;

/** A drop-down menu. The browser places it beside its button and closes it on a press elsewhere. */
export function Pick({ label, value, choices, onChange }: Props) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const chosen = Math.max(0, choices.findIndex(([choice]) => choice === value));
  const [at, setAt] = useState(chosen);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (open) list.current!.querySelector('[data-at]')?.scrollIntoView({ block: 'nearest' });
  }, [at, open]);

  const take = (index: number) => {
    list.current!.hidePopover();
    button.current!.focus({ preventScroll: true });
    if (index !== chosen) onChange(choices[index][0]);
  };
  const onKey = (event: KeyboardEvent) => {
    const last = choices.length - 1;
    const to = { ArrowDown: Math.min(last, at + 1), ArrowUp: Math.max(0, at - 1), Home: 0, End: last, PageDown: Math.min(last, at + 8), PageUp: Math.max(0, at - 8) }[event.key];
    if (to !== undefined) setAt(to);
    else if (event.key === 'Enter' || (event.key === ' ' && !typed.current.text)) take(at);
    else if (event.key === 'Tab' || event.key === 'Escape') {
      list.current!.hidePopover();
      button.current!.focus({ preventScroll: true });
      if (event.key === 'Tab') return;
    }
    else if (event.key.length === 1 && !event.ctrlKey && !event.altKey) {
      const before = event.timeStamp - typed.current.at < WORD ? typed.current.text : '';
      typed.current = { text: before + event.key.toLowerCase(), at: event.timeStamp };
      const found = choices.findIndex(([, ...names]) => names.some((name) => name.toLowerCase().startsWith(typed.current.text)));
      if (found >= 0) setAt(found);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <>
      <button type="button" ref={button} className="button pick" aria-label={`${label}: ${choices[chosen][1]}`} aria-haspopup="listbox" aria-expanded={open} popoverTarget={id}>
        <span lang={choices[chosen][0]}>{choices[chosen][1]}</span>
        <Icon name="chevron_down" size={12} />
      </button>
      <div
        ref={list}
        id={id}
        popover="auto"
        className="pick-list"
        role="listbox"
        tabIndex={-1}
        aria-label={label}
        aria-activedescendant={`${id}-${at}`}
        onKeyDown={onKey}
        onBeforeToggle={(event) => {
          if (event.newState !== 'open') return;
          typed.current = { text: '', at: 0 };
          setAt(chosen);
          const rect = button.current!.getBoundingClientRect();
          const up = innerHeight - rect.bottom < Math.min(rect.top, 340);
          const width = Math.min(300, innerWidth - 24);
          const left = document.documentElement.dir === 'rtl' ? rect.left : rect.right - width;
          Object.assign(list.current!.style, {
            width: width + 'px', left: Math.max(12, Math.min(innerWidth - width - 12, left)) + 'px',
            top: up ? 'auto' : rect.bottom + 6 + 'px', bottom: up ? innerHeight - rect.top + 6 + 'px' : 'auto',
            maxHeight: Math.min(360, (up ? rect.top : innerHeight - rect.bottom) - 18) + 'px',
            transformOrigin: up ? 'bottom' : 'top',
          });
        }}
        onToggle={(event) => {
          setOpen(event.newState === 'open');
          if (event.newState === 'open') list.current!.focus({ preventScroll: true });
        }}
      >
        {open && <Pill of="[data-at]" at={at} className="row-pill" />}
        {choices.map(([choice, name, other], index) => (
          <div role="option" key={choice} id={`${id}-${index}`} lang={choice} aria-selected={index === chosen} data-at={index === at ? '' : undefined} onPointerMove={() => index !== at && setAt(index)} onClick={() => take(index)}>
            <span>{name}</span>
            {other !== name && <small lang="en">{other}</small>}
            {index === chosen && <Icon name="checkmark" size={13} />}
          </div>
        ))}
      </div>
    </>
  );
}
