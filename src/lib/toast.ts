export type ToastTone = 'info' | 'success' | 'error';

export interface ToastMessage {
  id: string;
  message: string;
  tone: ToastTone;
}

type ToastListener = (toast: ToastMessage) => void;

const listeners = new Set<ToastListener>();
const pending: ToastMessage[] = [];
let counter = 0;

function nextId(): string {
  counter += 1;
  return `${Date.now()}-${counter}`;
}

export function subscribeToasts(listener: ToastListener): () => void {
  listeners.add(listener);
  if (pending.length > 0) {
    const queued = pending.splice(0, pending.length);
    for (const toast of queued) listener(toast);
  }
  return () => {
    listeners.delete(listener);
  };
}

export function emitToast(message: string, tone: ToastTone = 'info'): void {
  const toast: ToastMessage = { id: nextId(), message, tone };
  if (listeners.size === 0) {
    pending.push(toast);
    if (pending.length > 8) pending.shift();
    return;
  }
  for (const listener of listeners) listener(toast);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy copy path.
  }

  try {
    const input = document.createElement('textarea');
    input.value = text;
    input.setAttribute('readonly', '');
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.appendChild(input);
    input.select();
    const copied = document.execCommand('copy');
    input.remove();
    return copied;
  } catch {
    return false;
  }
}
