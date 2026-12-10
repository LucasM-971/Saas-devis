// File de notifications éphémères (toasts), appelable depuis n'importe quel module.
// Le composant <Toaster /> s'y abonne via useSyncExternalStore.

export type ToastTone = 'success' | 'error' | 'info';

export type Toast = {
  id: number;
  tone: ToastTone;
  title: string;
  description?: string;
};

type Options = { description?: string; duration?: number };

const DEFAULT_DURATION: Record<ToastTone, number> = { success: 3500, info: 4000, error: 6000 };
const MAX_VISIBLE = 4;

let toasts: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function emit() {
  for (const l of listeners) l();
}

export function dismissToast(id: number) {
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.delete(id);
  toasts = toasts.filter((x) => x.id !== id);
  emit();
}

function push(tone: ToastTone, title: string, opts: Options = {}): number {
  const id = nextId++;
  toasts = [...toasts, { id, tone, title, description: opts.description }].slice(-MAX_VISIBLE);
  timers.set(
    id,
    setTimeout(() => dismissToast(id), opts.duration ?? DEFAULT_DURATION[tone]),
  );
  emit();
  return id;
}

export const toast = {
  success: (title: string, opts?: Options) => push('success', title, opts),
  error: (title: string, opts?: Options) => push('error', title, opts),
  info: (title: string, opts?: Options) => push('info', title, opts),
};

export function subscribeToasts(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getToasts() {
  return toasts;
}
