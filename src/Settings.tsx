import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Database, Download, KeyRound, LockKeyhole, Sparkles, Upload } from 'lucide-react';
import { api, downloadBackup, post, type BackupResult, type SettingsData } from './api';
import { CopyButton, Loading, Modal, Notice, PasswordField, RecoveryCard, useAction } from './ui';

function GeminiSettings({ settings, reload }: { settings: SettingsData; reload: () => void }) {
  const [model, setModel] = useState(settings.model);
  const [key, setKey] = useState('');
  const [message, setMessage] = useState('');
  const action = useAction();

  function update(removeKey: boolean) {
    setMessage('');
    void action.run(async () => {
      const result = await api<BackupResult>('/settings', {
        method: 'PUT', data: { model: model.trim(), apiKey: key.trim() && !removeKey ? key.trim() : undefined, removeKey },
      });
      setKey('');
      setMessage(result.warning ?? (removeKey ? 'Gemini key removed.' : 'Gemini settings saved.'));
      reload();
    });
  }

  return <section className="settings-section">
    <h2><Sparkles size={18} /> Gemini writing assistance</h2>
    <p className="muted">Optional. Use an API key from <a href="https://aistudio.google.com/api-keys" target="_blank" rel="noreferrer">Google AI Studio</a> on a Free Tier project with billing disabled.</p>
    <form onSubmit={event => { event.preventDefault(); update(false); }}>
      <label className="field">Gemini API key
        <input type="password" autoComplete="off" maxLength={1024} value={key}
          placeholder={settings.configured ? 'Key saved · enter a replacement' : 'Enter an API key'} onChange={event => setKey(event.target.value)} />
      </label>
      <label className="field">Model identifier
        <input value={model} maxLength={87} required spellCheck={false} onChange={event => setModel(event.target.value)} />
      </label>
      <Notice danger>{action.error}</Notice><Notice>{message}</Notice>
      <div className="action-row align-start">
        <button className="button primary" disabled={action.busy}>Save Gemini settings</button>
        {settings.configured && <button className="button secondary" type="button" disabled={action.busy} onClick={() => update(true)}>Remove key</button>}
      </div>
    </form>
  </section>;
}

function Credentials() {
  const [modal, setModal] = useState<'password' | 'recovery' | null>(null);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [recovery, setRecovery] = useState('');
  const [message, setMessage] = useState('');
  const action = useAction();

  function close() {
    if (action.busy || recovery) return;
    setModal(null); setCurrent(''); setPassword(''); setConfirm(''); action.clear();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setMessage('');
    void action.run(async () => {
      if (modal === 'password') {
        const result = await post<BackupResult>('/password', { current, password, confirm });
        setMessage(result.warning ?? 'Master password changed.');
        setModal(null);
      } else {
        const result = await post<BackupResult & { recovery: string }>('/recovery-key', { current });
        setMessage(result.warning ?? '');
        setRecovery(result.recovery);
      }
      setCurrent(''); setPassword(''); setConfirm('');
    });
  }

  return <section className="settings-section">
    <h2><KeyRound size={18} /> Password and recovery</h2>
    <div className="action-row align-start">
      <button type="button" className="button secondary" onClick={() => { setMessage(''); setModal('password'); }}>Change master password</button>
      <button type="button" className="button secondary" onClick={() => { setMessage(''); setModal('recovery'); }}>Replace recovery key</button>
    </div>
    <Notice>{message}</Notice>
    {modal && <Modal title={modal === 'password' ? 'Change master password' : recovery ? 'Save your recovery key' : 'Replace recovery key'} onClose={close}>
      {recovery ? <div className="form-stack">
        <RecoveryCard recovery={recovery} onContinue={() => { setModal(null); setRecovery(''); }} />
      </div> : <form className="form-stack" onSubmit={submit}>
        {modal === 'recovery' && <p className="muted">The old recovery key will still work for backups created before this change. Save the replacement offline.</p>}
        <PasswordField name="current" label="Current master password" value={current} onChange={setCurrent} />
        {modal === 'password' && <>
          <PasswordField name="password" label="New master password" autoComplete="new-password" value={password} onChange={setPassword} />
          <PasswordField name="confirm" label="Confirm new master password" autoComplete="new-password" value={confirm} onChange={setConfirm} />
        </>}
        <Notice danger>{action.error}</Notice>
        <div className="action-row">
          <button type="button" className="button secondary" onClick={close} disabled={action.busy}>Cancel</button>
          <button className="button primary" disabled={action.busy}>{action.busy ? 'Saving…' : modal === 'password' ? 'Change password' : 'Generate key'}</button>
        </div>
      </form>}
    </Modal>}
  </section>;
}

function Backups({ settings }: { settings: SettingsData }) {
  const download = useAction();
  const restore = useAction();
  const [visible, setVisible] = useState(false);
  const [file, setFile] = useState<File>();
  const [kind, setKind] = useState('password');
  const [secret, setSecret] = useState('');
  const [result, setResult] = useState('');

  function close() {
    if (restore.busy) return;
    setVisible(false); setFile(undefined); setKind('password'); setSecret(''); restore.clear();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    void restore.run(async () => {
      const { restored } = await api<{ restored: string }>('/restore', {
        method: 'POST', body: file, headers: {
          'Content-Type': 'application/octet-stream',
          'X-Unfiltered-Backup-Credential': kind,
          'X-Unfiltered-Backup-Secret': encodeURIComponent(secret),
        },
      });
      setResult(restored); setVisible(false); setSecret(''); setFile(undefined); setKind('password');
    });
  }

  return <section className="settings-section">
    <h2><Database size={18} /> Backups and local storage</h2>
    <p className="muted">Keep an exported copy on a separate drive. Each backup uses the credentials that were current when it was created.</p>
    <dl className="storage">
      <dt>Vault folder</dt><dd>{settings.directory}</dd>
      <dt>Automatic backups</dt><dd>{settings.backupDirectory}</dd>
    </dl>
    <div className="action-row align-start">
      <button type="button" className="button secondary" disabled={download.busy} onClick={() => void download.run(downloadBackup)}>
        <Download size={16} /> Export encrypted backup
      </button>
      <button type="button" className="button secondary" onClick={() => setVisible(true)}><Upload size={16} /> Restore as separate vault</button>
    </div>
    <Notice danger>{download.error}</Notice>
    {result && <div className="restore-result">
      <h3>Restored vault is ready</h3>
      <p className="muted">Close the Unfiltered server window. In the Unfiltered project folder, open Command Prompt and run:</p>
      <code>{'start.bat ' + result}</code>
      <CopyButton text={'start.bat ' + result} label="Copy command" />
    </div>}
    {visible && <Modal title="Restore an encrypted backup" onClose={close}>
      <p className="muted">Unfiltered restores the backup into a separate vault and checks that it can be opened.</p>
      <form className="form-stack" onSubmit={submit}>
        <label className="field">Backup file
          <input type="file" accept=".unfiltered,application/octet-stream" required onChange={event => setFile(event.target.files?.[0])} />
        </label>
        <label className="field">Unlock backup with
          <select value={kind} onChange={event => { setKind(event.target.value); setSecret(''); }}>
            <option value="password">Master password</option><option value="recovery">Recovery key</option>
          </select>
        </label>
        <PasswordField name="backupSecret" autoComplete="off" label={kind === 'password' ? 'Backup master password' : 'Backup recovery key'} value={secret} onChange={setSecret} />
        <Notice danger>{restore.error}</Notice>
        <div className="action-row">
          <button type="button" className="button secondary" disabled={restore.busy} onClick={close}>Cancel</button>
          <button className="button primary" disabled={restore.busy}>{restore.busy ? 'Restoring…' : 'Restore backup'}</button>
        </div>
      </form>
    </Modal>}
  </section>;
}

export function Settings({ back, lock }: { back: () => void; lock: () => void }) {
  const [settings, setSettings] = useState<SettingsData>();
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    api<SettingsData>('/settings', { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setSettings(result); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [retry]);

  return <>
    <button type="button" className="back-link" onClick={back}><ArrowLeft size={16} /> Archive</button>
    <div className="page-head"><h1>Settings</h1></div>
    <Notice danger>{error}</Notice>
    {error && <button type="button" className="button secondary" onClick={() => setRetry(retry + 1)}>Retry</button>}
    {!settings && !error && <Loading />}
    {settings && <>
      <GeminiSettings settings={settings} reload={() => setRetry(value => value + 1)} />
      <Credentials />
      <Backups settings={settings} />
      <section className="settings-section">
        <h2><LockKeyhole size={18} /> Vault access</h2>
        <button type="button" className="button secondary" onClick={lock}>Lock vault</button>
      </section>
    </>}
  </>;
}
