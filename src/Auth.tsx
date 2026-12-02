import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, KeyRound, LockKeyhole, ShieldCheck } from 'lucide-react';
import { post, vaultLabel, type BackupResult, type Status } from './api';
import { Brand, Notice, PasswordField, RecoveryCard, useAction } from './ui';

export function Auth({ status, onUnlock, notice }: { status: Status; onUnlock: (warning?: string) => void; notice: string }) {
  const [mode, setMode] = useState<'login' | 'restore'>('login');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [credential, setCredential] = useState('');
  const [recovery, setRecovery] = useState('');
  const [warning, setWarning] = useState('');
  const submit = useAction();
  const setup = !status.initialized;
  const restoring = mode === 'restore';
  const title = recovery ? 'Save your recovery key' : setup ? 'Create your vault' : restoring ? 'Reset your password' : 'Unlock your journal';
  const Icon = recovery ? ShieldCheck : restoring ? KeyRound : LockKeyhole;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void submit.run(async () => {
      if (setup) {
        const result = await post<BackupResult & { recovery: string }>('/setup', { password, confirm });
        setRecovery(result.recovery);
        setWarning(result.warning ?? '');
      } else if (restoring) {
        const result = await post<BackupResult>('/recover', { recovery: credential, password, confirm });
        onUnlock(result.warning);
      } else {
        await post('/login', { password });
        onUnlock();
      }
      setPassword('');
      setConfirm('');
      setCredential('');
    });
  }

  return <main className="auth-shell">
    <div className="auth-panel">
      <Brand />
      <div className="auth-rule" />
      <div className="auth-icon"><Icon size={22} strokeWidth={1.6} /></div>
      <h1>{title}</h1>
      {!recovery && setup && <p className="muted">Use at least 12 characters. You’ll receive an offline recovery key after setup.</p>}
      {!recovery && restoring && <p className="muted">Enter the recovery key for this vault and choose a new master password.</p>}
      {vaultLabel(status.label) && <p className="vault-label">{vaultLabel(status.label)}</p>}
      <Notice>{notice}</Notice>
      {recovery ? <div className="auth-form">
        <Notice>{warning}</Notice>
        <RecoveryCard recovery={recovery} onContinue={() => {
          setRecovery('');
          onUnlock(warning);
        }} />
      </div> : <form className="auth-form" onSubmit={handleSubmit}>
        {restoring && <PasswordField name="recovery" label="Recovery key" autoComplete="off" value={credential} onChange={setCredential} autoFocus />}
        <PasswordField name="password" label={restoring ? 'New master password' : 'Master password'}
          autoComplete={setup || restoring ? 'new-password' : 'current-password'}
          value={password} onChange={setPassword} autoFocus={!restoring} />
        {(setup || restoring) && <PasswordField name="confirm" label="Confirm master password"
          autoComplete="new-password" value={confirm} onChange={setConfirm} />}
        <Notice danger>{submit.error}</Notice>
        <button className="button primary full" disabled={submit.busy}>
          {submit.busy ? 'Working…' : setup ? 'Create vault' : restoring ? 'Reset and unlock' : 'Unlock'}
          <ArrowRight size={16} />
        </button>
      </form>}
      {!setup && !recovery && <button type="button" className="text-button" onClick={() => {
        setMode(restoring ? 'login' : 'restore');
        setPassword(''); setConfirm(''); setCredential(''); submit.clear();
      }}>
        {restoring ? <><ArrowLeft size={14} /> Back to unlock</> : 'Use recovery key'}
      </button>}
    </div>
  </main>;
}
