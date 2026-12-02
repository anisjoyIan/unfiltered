import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Eye, EyeOff, Copy, Check, X, LoaderCircle } from 'lucide-react';
import { copyText, errorText } from './api';

export function Brand({ onClick }: { onClick?: () => void }) {
  const mark = <span className="wordmark">unfiltered.</span>;
  return onClick ? <button className="brand" type="button" onClick={onClick} aria-label="Unfiltered archive">{mark}</button>
    : <div className="brand">{mark}</div>;
}

export function PasswordField({ label, value, onChange, name, autoComplete = 'current-password', autoFocus = false }:
  { label: string; value: string; onChange: (value: string) => void; name: string; autoComplete?: string; autoFocus?: boolean }) {
  const [visible, setVisible] = useState(false);
  return <label className="field">
    <span>{label}</span>
    <span className="password-wrap">
      <input name={name} type={visible ? 'text' : 'password'} required autoComplete={autoComplete}
        autoFocus={autoFocus} maxLength={256} value={value} onChange={event => onChange(event.target.value)} />
      <button className="password-toggle" type="button" aria-label={visible ? 'Hide ' + label.toLowerCase() : 'Show ' + label.toLowerCase()}
        aria-pressed={visible} onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
    </span>
  </label>;
}

export function Notice({ children, danger = false }: { children: ReactNode; danger?: boolean }) {
  return children ? <p className={danger ? 'notice error' : 'notice'} role={danger ? 'alert' : 'status'}>{children}</p> : null;
}

export function Loading({ children = 'Loading…' }: { children?: ReactNode }) {
  return <p className="loading" role="status"><LoaderCircle className="spin" size={16} />{children}</p>;
}

export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const dialog = ref.current!;
    const before = document.activeElement;
    dialog.showModal();
    const cancel = (event: Event) => { event.preventDefault(); close.current(); };
    dialog.addEventListener('cancel', cancel);
    return () => {
      dialog.removeEventListener('cancel', cancel);
      dialog.close();
      if (before instanceof HTMLElement && document.contains(before)) before.focus();
    };
  }, []);
  return <dialog ref={ref} aria-labelledby="dialog-title">
    <div className="dialog-head">
      <h2 id="dialog-title">{title}</h2>
      <button type="button" className="button icon ghost" aria-label="Close dialog" onClick={onClose}><X size={18} /></button>
    </div>
    {children}
  </dialog>;
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [state, setState] = useState('');
  return <button className="button small secondary" type="button" onClick={async () => {
    try { await copyText(text); setState('Copied'); }
    catch (error) { setState(errorText(error)); }
  }}>
    {state === 'Copied' ? <Check size={14} /> : <Copy size={14} />}
    <span aria-live="polite">{state || label}</span>
  </button>;
}

export function RecoveryCard({ recovery, onContinue }: { recovery: string; onContinue: () => void }) {
  const [confirmed, setConfirmed] = useState(false);
  return <>
    <p className="muted">Keep this key offline. It can reset your master password. You will permanently lose access to this vault if you lose both.</p>
    <div className="key-block" data-testid="recovery-key">{recovery}</div>
    <CopyButton text={recovery} label="Copy recovery key" />
    <label className="check-row"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /> I saved my recovery key offline.</label>
    <button type="button" className="button primary full" disabled={!confirmed} onClick={onContinue}>Continue</button>
  </>;
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try { await action(); }
    catch (failure) { setError(errorText(failure)); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return { busy, error, run, clear: () => setError('') };
}
