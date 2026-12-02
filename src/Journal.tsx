import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MutableRefObject } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Check, FileText, LockKeyhole, Plus, Search, Sparkles, X } from 'lucide-react';
import { api, browserLocale, dateLabel, errorText, post, type BackupResult, type Draft, type Grammar, type Summary, type Thought } from './api';
import { CopyButton, Loading, Modal, Notice, useAction } from './ui';

const month = new Intl.DateTimeFormat(browserLocale, { month: 'long', year: 'numeric' });
const shortDate = new Intl.DateTimeFormat(browserLocale, { month: 'short', day: 'numeric' });
const timestamp = new Intl.DateTimeFormat(browserLocale, { dateStyle: 'long', timeStyle: 'short' });
const segmenter = new Intl.Segmenter(browserLocale, { granularity: 'word' });

export function Archive({ newThought, select }: { newThought: () => void; select: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState<Summary[]>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const params = new URLSearchParams({ q: query, locale: browserLocale, zone });
        const result = await api<Summary[]>('/entries?' + params, { signal: controller.signal });
        if (!controller.signal.aborted) { setEntries(result); setError(''); }
      } catch (failure) { if (!controller.signal.aborted) setError(errorText(failure)); }
    }, query ? 170 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, retry]);

  const grouped = new Map<string, Summary[]>();
  for (const entry of entries ?? []) {
    const group = month.format(entry.created);
    const list = grouped.get(group) ?? [];
    list.push(entry);
    grouped.set(group, list);
  }

  return <>
    <div className="page-head">
      <div className="title-with-icon"><BookOpen size={20} strokeWidth={1.6} /><h1>Archive</h1></div>
      <button type="button" className="button primary" onClick={newThought}><Plus size={17} /> New thought</button>
    </div>
    <div className="search">
      <Search size={18} aria-hidden="true" />
      <input ref={search} aria-label="Search thoughts" type="search" placeholder="Search thoughts…" maxLength={250}
        value={query} onChange={event => setQuery(event.target.value)} />
      {query && <button className="button ghost icon small" type="button" aria-label="Clear search"
        onClick={() => { setQuery(''); search.current?.focus(); }}><X size={16} /></button>}
    </div>
    <Notice danger>{error}</Notice>
    {error && <button type="button" className="button secondary" onClick={() => setRetry(retry + 1)}>Retry</button>}
    {!entries && !error && <Loading>Loading thoughts…</Loading>}
    {entries?.length === 0 && <div className="empty">
      {query.trim() ? <Search size={23} strokeWidth={1.4} /> : <FileText size={24} strokeWidth={1.4} />}
      <h2>{query.trim() ? 'No matching thoughts' : 'No saved thoughts yet'}</h2>
      {query.trim() ? <button type="button" className="text-button" onClick={() => setQuery('')}>Clear search</button>
        : <button type="button" className="text-button" onClick={newThought}>Write your first thought <ArrowRight size={15} /></button>}
    </div>}
    {Array.from(grouped, ([label, rows]) => <section className="month-group" key={label}>
      <h2>{label}</h2>
      <ul>
        {rows.map(entry => <li key={entry.id}>
          <button type="button" className="archive-row" onClick={() => select(entry.id)}>
            <div><h3>{entry.title || dateLabel(entry.created)}</h3><p>{entry.preview}</p></div>
            <time dateTime={new Date(entry.created).toISOString()}>{shortDate.format(entry.created)}</time>
            <ArrowRight className="row-arrow" size={16} />
          </button>
        </li>)}
      </ul>
    </section>)}
  </>;
}

type FlushRef = MutableRefObject<(() => Promise<void>) | null>;
export function Editor({ back, committed, flushRef }: {
  back: () => void; committed: (id: string, warning?: string) => void; flushRef: FlushRef;
}) {
  const [draft, setDraft] = useState<Draft>();
  const [phase, setPhase] = useState('Loading…');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const action = useAction();
  const edited = useRef<Draft>({ title: '', original: '', revision: null });
  const saved = useRef(edited.current);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    api<Draft>('/draft', { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      setDraft(result);
      edited.current = result;
      saved.current = result;
      setPhase(result.revision ? 'Draft saved' : 'Draft');
    }).catch(failure => { if (!controller.signal.aborted) setError(errorText(failure)); });
    return () => controller.abort();
  }, [retry]);

  const dirty = () => edited.current.title !== saved.current.title || edited.current.original !== saved.current.original;
  const flush = useCallback(() => {
    const task = queue.current.catch(() => {}).then(async () => {
      if (!dirty()) return;
      setPhase('Saving…');
      setError('');
      const contents = edited.current;
      try {
        const { revision } = await api<{ revision: string }>('/draft', {
          method: 'PUT', data: { ...contents, revision: saved.current.revision },
        });
        saved.current = { ...contents, revision };
        setPhase(dirty() ? 'Unsaved changes' : 'Draft saved');
      } catch (failure) {
        setPhase('Draft not saved');
        setError(errorText(failure));
        throw failure;
      }
    });
    queue.current = task;
    return task;
  }, []);

  useEffect(() => {
    flushRef.current = flush;
    const before = (event: BeforeUnloadEvent) => { if (dirty()) event.preventDefault(); };
    window.addEventListener('beforeunload', before);
    return () => { flushRef.current = null; window.removeEventListener('beforeunload', before); };
  }, [flush, flushRef]);

  useEffect(() => {
    if (!draft || !dirty()) return;
    const timer = setTimeout(() => { void flush().catch(() => {}); }, 500);
    const saveOnHide = () => { if (document.hidden) void flush().catch(() => {}); };
    document.addEventListener('visibilitychange', saveOnHide);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', saveOnHide); };
  }, [draft, flush]);

  const count = useMemo(() => {
    let words = 0;
    for (const part of segmenter.segment(draft?.original ?? '')) if (part.isWordLike) words += 1;
    return words;
  }, [draft?.original]);

  function update(field: 'title' | 'original', value: string) {
    const next = { ...edited.current, [field]: value };
    edited.current = next;
    setDraft(next);
    setPhase('Unsaved changes');
  }

  return <>
    <button type="button" className="back-link" onClick={back}><ArrowLeft size={16} /> Archive</button>
    <div className="page-head editor-heading"><h1>New thought</h1></div>
    <Notice danger>{error}</Notice>
    {!draft && (error ? <button type="button" className="button secondary" onClick={() => setRetry(retry + 1)}>Retry</button> : <Loading />)}
    {draft && <>
      <div className="editor">
        <input type="text" aria-label="Title (optional)" placeholder="Title (optional)" maxLength={120}
          value={draft.title} onChange={event => update('title', event.target.value)} />
        <textarea aria-label="Your thought" placeholder="Write your thought…" maxLength={100000}
          autoFocus value={draft.original} onChange={event => update('original', event.target.value)} />
        <div className="editor-meta">
          <span>{count.toLocaleString()} {count === 1 ? 'word' : 'words'}</span>
          <span role="status">{phase === 'Draft saved' && <Check size={14} />}{phase}</span>
        </div>
      </div>
      <div className="action-row editor-actions">
        {error && <button type="button" className="button secondary" onClick={() => void flush().catch(() => {})}>Retry autosave</button>}
        <button type="button" className="button primary" disabled={!draft.original.trim()} onClick={() => { action.clear(); setConfirm(true); }}>
          <LockKeyhole size={16} /> Save permanently
        </button>
      </div>
    </>}
    {confirm && <Modal title="Save this thought permanently?" onClose={() => { if (!action.busy) setConfirm(false); }}>
      <p className="muted">The original writing and its timestamp will be permanent. You can add reflections after saving.</p>
      <Notice danger>{action.error}</Notice>
      <div className="action-row">
        <button type="button" className="button secondary" disabled={action.busy} onClick={() => setConfirm(false)}>Cancel</button>
        <button type="button" className="button primary" disabled={action.busy} onClick={() => void action.run(async () => {
          await flush();
          const result = await post<BackupResult & { id: string }>('/entries', { revision: saved.current.revision });
          committed(result.id, result.warning);
        })}>{action.busy ? 'Saving…' : 'Save original'}</button>
      </div>
    </Modal>}
  </>;
}

function GrammarFeedback({ items }: { items: Grammar[] }) {
  return <section className="detail-section">
    <h2>Grammar corrections</h2>
    {items.length === 0 ? <p className="muted">No grammar corrections suggested.</p>
      : <ul className="feedback-list">{items.map((item, index) => <li key={index}>
        <div className="phrase-pair">
          <span className="original-phrase">{item.original}</span>
          <ArrowRight size={15} aria-hidden="true" />
          <span className="replacement-phrase">{item.corrected}</span>
        </div>
        <p>{item.explanation}</p>
      </li>)}</ul>}
  </section>;
}

export function Detail({ id, back, notify }: { id: string; back: () => void; notify: (message?: string) => void }) {
  const [thought, setThought] = useState<Thought>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [consent, setConsent] = useState(false);
  const [reflection, setReflection] = useState('');
  const reflectionId = useRef<string | null>(null);
  const review = useAction();
  const append = useAction();

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    api<Thought>('/entries/' + id, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setThought(result); })
      .catch(failure => { if (!controller.signal.aborted) setError(errorText(failure)); });
    return () => controller.abort();
  }, [id, retry]);

  function addReflection(event: FormEvent) {
    event.preventDefault();
    void append.run(async () => {
      reflectionId.current ??= crypto.randomUUID();
      const result = await post<BackupResult>('/entries/' + id + '/reflections', { id: reflectionId.current, text: reflection });
      setReflection('');
      reflectionId.current = null;
      setRetry(value => value + 1);
      notify(result.warning);
    });
  }

  return <>
    <button className="back-link" type="button" onClick={back}><ArrowLeft size={16} /> Archive</button>
    <Notice danger>{error}</Notice>
    {error && <button type="button" className="button secondary" onClick={() => setRetry(retry + 1)}>Retry</button>}
    {!thought && !error && <Loading />}
    {thought && <>
      <div className="detail-head">
        <time dateTime={new Date(thought.created).toISOString()}>{timestamp.format(thought.created)}</time>
        <h1>{thought.title || thought.review?.title || dateLabel(thought.created)}</h1>
      </div>
      <section className="detail-section">
        <div className="section-head"><h2><LockKeyhole size={16} /> Original writing</h2><CopyButton text={thought.original} label="Copy original" /></div>
        <div className="writing">{thought.original}</div>
      </section>
      <div className="review">
        <div className="section-head">
          <h2><Sparkles size={17} /> Writing assistance</h2>
          {!thought.review && <button className="button secondary" type="button" disabled={review.busy || thought.original.length > 18000}
            onClick={() => { review.clear(); setConsent(true); }}>{review.busy ? 'Reviewing…' : review.error ? 'Retry with Gemini' : 'Review with Gemini'}</button>}
        </div>
        {thought.original.length > 18000 && !thought.review && <p className="muted">Gemini assistance is available for thoughts up to 18,000 characters.</p>}
        <Notice danger>{review.error}</Notice>
        {thought.review && <>
          <section className="detail-section">
            <div className="section-head"><h2>Refined writing</h2><CopyButton text={thought.review.refinedText} label="Copy refined writing" /></div>
            <div className="writing">{thought.review.refinedText}</div>
          </section>
          <GrammarFeedback items={thought.review.grammarFeedback} />
        </>}
      </div>
      <section className="detail-section reflections">
        <h2>Reflections</h2>
        {thought.reflections.map(item => <article key={item.id}>
          <time dateTime={new Date(item.created).toISOString()}>{timestamp.format(item.created)}</time>
          <div className="writing">{item.text}</div>
        </article>)}
        <form onSubmit={addReflection}>
          <textarea aria-label="Additional reflection" placeholder="Add a reflection…" rows={4} maxLength={100000}
            value={reflection} disabled={append.busy} onChange={event => { setReflection(event.target.value); reflectionId.current = null; }} />
          <Notice danger>{append.error}</Notice>
          <div className="action-row">
            <button className="button secondary" disabled={!reflection.trim() || append.busy}><Plus size={16} /> Append reflection</button>
          </div>
        </form>
      </section>
    </>}
    {consent && <Modal title="Send this thought to Gemini?" onClose={() => setConsent(false)}>
      <p className="muted">Google may use content submitted through its free API to improve its products. Keep sensitive personal writing offline. Unfiltered sends only this thought’s original text and may retry once if Gemini is temporarily unavailable.</p>
      <div className="action-row">
        <button className="button secondary" type="button" onClick={() => setConsent(false)}>Keep offline</button>
        <button className="button primary" type="button" onClick={() => {
          setConsent(false);
          void review.run(async () => {
            const result = await post<BackupResult & { review: NonNullable<Thought['review']> }>('/entries/' + id + '/review', { consent: true });
            setThought(current => current && { ...current, review: result.review });
            notify(result.warning);
          });
        }}>Send to Gemini</button>
      </div>
    </Modal>}
  </>;
}
