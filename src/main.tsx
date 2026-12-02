import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LockKeyhole, Settings2 } from 'lucide-react';
import { ApiError, vaultLabel, errorText, post, setExpiryHandler, status, type Status } from './api';
import { Auth } from './Auth';
import { Archive, Detail, Editor } from './Journal';
import { Settings } from './Settings';
import { Brand, Loading, Modal, Notice } from './ui';
import './style.css';

type Page = { kind: 'archive' | 'editor' | 'settings' } | { kind: 'detail'; id: string };

function App() {
  const [vault, setVault] = useState<Status>();
  const [page, setPage] = useState<Page>({ kind: 'archive' });
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [lockWarning, setLockWarning] = useState(false);
  const flushRef = useRef<(() => Promise<void>) | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const lastSignal = useRef(0);
  const activityPending = useRef(false);
  const requestInFlight = useRef(false);
  const generation = useRef(0);

  const clearVault = useCallback((message: string) => {
    generation.current += 1;
    setVault(current => current && { ...current, initialized: true, unlocked: false });
    setPage({ kind: 'archive' }); setLockWarning(false); setError(''); setNotice(message);
    activityPending.current = false;
  }, []);

  useEffect(() => {
    let active = true;
    setError('');
    status().then(result => { if (active) setVault(result); })
      .catch(failure => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [retry]);

  const refresh = useCallback(async (noticeOnLock: boolean) => {
    const version = generation.current;
    try {
      const result = await status();
      if (version !== generation.current) return;
      if (!result.unlocked && noticeOnLock) clearVault('Your vault is locked.');
      setVault(current =>
        current?.initialized === result.initialized && current.unlocked === result.unlocked
          && current.label === result.label && current.idleMs === result.idleMs && current.csrf === result.csrf
          ? current : result,
      );
    } catch (failure) {
      if (version !== generation.current) return;
      clearVault('The local server could not be reached.');
      setError(errorText(failure));
    }
  }, [clearVault]);

  useEffect(() => {
    setExpiryHandler(() => {
      clearVault('Your vault is locked.');
      void status().catch(() => {});
    });
    if (typeof BroadcastChannel !== 'undefined') {
      channel.current = new BroadcastChannel('unfiltered-vault');
      channel.current.onmessage = event => {
        if (event.data === 'locked') clearVault('Your vault is locked.');
      };
    }
    return () => { channel.current?.close(); channel.current = null; setExpiryHandler(() => {}); };
  }, [clearVault]);

  useEffect(() => {
    if (!vault?.unlocked) return;
    const activity = () => { if (!document.hidden) activityPending.current = true; };
    const signals = ['keydown', 'pointerdown', 'wheel', 'input'];
    for (const event of signals) window.addEventListener(event, activity, { passive: true });
    const tick = () => {
      if (requestInFlight.current) return;
      requestInFlight.current = true;
      const version = generation.current;
      void (async () => {
        try {
          if (activityPending.current && Date.now() - lastSignal.current >= 4000) {
            activityPending.current = false;
            await post('/activity');
            if (version === generation.current) lastSignal.current = Date.now();
          } else await refresh(true);
        } catch (failure) {
          if (version === generation.current && !(failure instanceof ApiError && failure.status === 401)) {
            await refresh(true);
          }
        } finally { requestInFlight.current = false; }
      })();
    };
    const conceal = () => { document.documentElement.classList.add('conceal'); };
    const show = () => { void refresh(true).finally(() => document.documentElement.classList.remove('conceal')); };
    window.addEventListener('pagehide', conceal);
    window.addEventListener('pageshow', show);
    window.addEventListener('focus', tick);
    const timer = window.setInterval(tick, Math.min(vault.idleMs / 5, 5000));
    return () => {
      for (const event of signals) window.removeEventListener(event, activity);
      window.removeEventListener('pagehide', conceal);
      window.removeEventListener('pageshow', show);
      window.removeEventListener('focus', tick);
      clearInterval(timer);
    };
  }, [vault?.unlocked, vault?.idleMs, refresh]);

  function unlocked(warning?: string) {
    generation.current += 1;
    setVault(current => current && { ...current, initialized: true, unlocked: true });
    setPage({ kind: 'archive' }); setNotice(warning ?? ''); setError('');
  }

  async function lock(force = false) {
    setError('');
    if (!force && flushRef.current) {
      try { await flushRef.current(); }
      catch { setLockWarning(true); return; }
    }
    try {
      await post('/lock');
      channel.current?.postMessage('locked');
      clearVault('Vault locked.');
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 0) clearVault('The local server could not be reached.');
      else if (!(failure instanceof ApiError && [401, 403].includes(failure.status))) setError(errorText(failure));
    }
  }

  async function go(next: Page) {
    setError('');
    try { await flushRef.current?.(); }
    catch (failure) { setError(errorText(failure)); return; }
    setPage(next); setNotice('');
    window.scrollTo(0, 0);
    if (next.kind !== 'editor') {
      requestAnimationFrame(() => document.getElementById('workspace')?.focus({ preventScroll: true }));
    }
  }
  const archive = () => { if (page.kind !== 'archive') void go({ kind: 'archive' }); };

  if (!vault) return <main className="auth-shell"><div className="auth-panel">
    <Brand />
    {error ? <><Notice danger>{error}</Notice><button className="button primary" onClick={() => setRetry(retry + 1)}>Retry</button></> : <Loading>Opening vault…</Loading>}
  </div></main>;
  if (!vault.unlocked) return <Auth status={vault} onUnlock={unlocked} notice={notice} />;

  return <>
    <a className="skip-link" href="#workspace">Skip to content</a>
    <header className="topbar">
      <div className="topbar-inner">
        <Brand onClick={archive} />
        {vaultLabel(vault.label) && <span className="vault-label">{vaultLabel(vault.label)}</span>}
        <nav className="tools" aria-label="Vault controls">
          <button className="button ghost" type="button" aria-label="Settings" aria-current={page.kind === 'settings' ? 'page' : undefined}
            onClick={() => { if (page.kind !== 'settings') void go({ kind: 'settings' }); }}><Settings2 size={17} /><span>Settings</span></button>
          <button className="button secondary" type="button" aria-label="Lock vault" onClick={() => void lock()}><LockKeyhole size={16} /><span>Lock</span></button>
        </nav>
      </div>
    </header>
    <main id="workspace" tabIndex={-1} className="workspace">
      <Notice>{notice}</Notice><Notice danger>{error}</Notice>
      <div className="screen-enter" key={page.kind}>
        {page.kind === 'archive' && <Archive newThought={() => void go({ kind: 'editor' })} select={id => void go({ kind: 'detail', id })} />}
        {page.kind === 'editor' && <Editor back={archive} flushRef={flushRef} committed={(id, warning) => {
          setPage({ kind: 'detail', id }); setNotice(warning ?? '');
          window.scrollTo(0, 0);
        }} />}
        {page.kind === 'detail' && <Detail key={page.id} id={page.id} back={archive} notify={message => setNotice(message ?? '')} />}
        {page.kind === 'settings' && <Settings back={archive} lock={() => void lock()} />}
      </div>
    </main>
    {lockWarning && <Modal title="Lock with unsaved changes?" onClose={() => setLockWarning(false)}>
      <p className="muted">The latest draft changes could not be saved. Return to the editor to copy or retry saving them.</p>
      <div className="action-row">
        <button type="button" className="button secondary" onClick={() => setLockWarning(false)}>Return to editor</button>
        <button type="button" className="button primary" onClick={() => void lock(true)}>Lock vault</button>
      </div>
    </Modal>}
  </>;
}

createRoot(document.getElementById('root')!).render(<App />);
