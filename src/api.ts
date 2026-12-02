export type Status = { initialized: boolean; unlocked: boolean; csrf: string; idleMs: number; label: string };
export function vaultLabel(label: string) {
  if (label === 'Main vault') return '';
  return label.startsWith('restored-') ? 'Restored vault' : label;
}
export type BackupResult = { warning?: string };
export type Draft = { title: string; original: string; revision: string | null };
export type Summary = { id: string; created: number; title: string; preview: string };
export type Grammar = { original: string; corrected: string; explanation: string };
export type Review = { title?: string; refinedText: string; grammarFeedback: Grammar[] };
export type Thought = Omit<Summary, 'preview'> & {
  original: string;
  review: Review | null;
  reflections: { id: string; text: string; created: number }[];
};
export type SettingsData = { configured: boolean; model: string; directory: string; backupDirectory: string };
export const browserLocale = navigator.language || 'en';
export const dateLabel = (timestamp: number) => new Intl.DateTimeFormat(browserLocale, { dateStyle: 'long' }).format(timestamp);
export const errorText = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Try again.';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

let csrf = '';
let onExpired = () => {};
export function setExpiryHandler(callback: () => void) { onExpired = callback; }

export async function status(): Promise<Status> {
  const response = await fetch('/api/status', { cache: 'no-store', credentials: 'same-origin' });
  if (!response.ok) throw new ApiError('Could not connect to your vault.', response.status);
  const result: Status = await response.json();
  csrf = result.csrf;
  return result;
}

type Options = { method?: string; data?: unknown; body?: BodyInit; headers?: Record<string, string>; signal?: AbortSignal };
export async function request(path: string, options: Options = {}) {
  let response: Response;
  try {
    response = await fetch('/api' + path, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        'X-Unfiltered-CSRF': csrf,
        ...(options.data === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...options.headers,
      },
      body: options.data === undefined ? options.body : JSON.stringify(options.data),
      signal: options.signal,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError('The local server could not be reached. Check that Unfiltered is running.', 0);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    if ((response.status === 401 && !body.invalidCredential) || response.status === 403) onExpired();
    throw new ApiError(body.error || 'This action could not be completed.', response.status);
  }
  return response;
}

export async function api<T>(path: string, options?: Options): Promise<T> {
  return (await request(path, options)).json();
}
export const post = <T,>(path: string, data: unknown = {}) => api<T>(path, { method: 'POST', data });

export async function copyText(value: string) {
  await navigator.clipboard.writeText(value);
}

export async function downloadBackup() {
  const response = await request('/backup');
  const url = URL.createObjectURL(await response.blob());
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'Unfiltered.unfiltered';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
