// The rows that Settings and its pages are made of. They put their own texts into the app's language.
import { createContext, useContext, type ReactNode } from 'react';
import { Icon } from './Icon';
import { Toggle } from './Slider';
import { useStore } from './store';
import { t } from './words';

const plain = (text: string) => text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');

/** Whether every word that was typed is in one of the texts, in English or in the app's language */
export function fits(typed: string, texts: (string | undefined)[]) {
  const all = plain(texts.filter(Boolean).flatMap((text) => [text!, t(text!)]).join(' '));
  return plain(typed).split(/\s+/).every((word) => all.includes(word));
}

/** What is being looked for inside a group, or nothing when the group itself was found */
const Finding = createContext('');

export function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  const typed = useStore((state) => state.finding);
  return (
    <section className="group" data-setting={title}>
      <h2>{t(title)}</h2>
      <div className="box"><Finding value={fits(typed, [title]) ? '' : typed}>{children}</Finding></div>
      {note && <p className="note">{t(note)}</p>}
    </section>
  );
}

/** Shown while nothing is looked for, or when its words fit. */
export function Findable({ words, children }: { words: (string | undefined)[]; children: ReactNode }) {
  return fits(useContext(Finding), words) ? children : null;
}

type Named = { icon: string; label: string; detail?: string };

function Name({ icon, label, detail }: Named) {
  return (
    <>
      <Icon name={icon} size={18} />
      <span className="what">{t(label)}{detail && <small>{t(detail)}</small>}</span>
    </>
  );
}

export function Switch({ on, onChange, ...name }: Named & { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <Findable words={[name.label, name.detail]}>
      <label className="setting" data-setting={name.label}>
        <Name {...name} />
        <Toggle label={t(name.label)} on={on} onChange={onChange} />
      </label>
    </Findable>
  );
}

export function Row({ value, onClick, danger, disabled, link, ...name }: Named & { value?: string; onClick: () => void; danger?: boolean; disabled?: boolean; link?: boolean }) {
  return (
    <Findable words={[name.label, name.detail]}>
      <button type="button" role={link ? 'link' : undefined} className={danger ? 'setting link-row warn' : 'setting link-row'} data-setting={name.label} disabled={disabled} onClick={onClick}>
        <Name {...name} />
        {value && <span className="quiet">{t(value)}</span>}
        <Icon name={link ? 'arrow_up_right' : 'chevron_right'} size={13} />
      </button>
    </Findable>
  );
}

/** A choice between a few things, shown beside its name */
export function Choice({ label, detail, children }: { label: string; detail?: string; children: ReactNode }) {
  return (
    <Findable words={[label, detail]}>
      <div className="setting wrap" data-setting={label}>
        <span className="what">{t(label)}{detail && <small>{t(detail)}</small>}</span>
        {children}
      </div>
    </Findable>
  );
}

/** Asks once more, in place, before something that can't be undone. */
export function Confirm({ question, button, onYes, onNo }: { question: string; button: string; onYes: () => void; onNo: () => void }) {
  return (
    <div className="setting" role="alertdialog" aria-label={t(question)}>
      <span className="what">{t(question)}</span>
      <button type="button" className="button" autoFocus onClick={onNo}>{t('Cancel')}</button>
      <button type="button" className="button danger" onClick={onYes}>{t(button)}</button>
    </div>
  );
}

export function Fact({ value, children, ...name }: Named & { value?: string; children?: ReactNode }) {
  return (
    <Findable words={[name.label, name.detail]}>
      <div className="setting" data-setting={name.label}>
        <Name {...name} />
        {value && <span className="quiet">{t(value)}</span>}
        {children}
      </div>
    </Findable>
  );
}
