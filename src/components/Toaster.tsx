import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleCheck, Info, TriangleExclamationPoint, X } from 'lucide-react';
import { subscribeToasts, type ToastMessage } from '../lib/toast';

export function Toaster() {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const timersRef = useRef(new Map<string, number>());

  useEffect(() => {
    const timers = timersRef.current;

    const remove = (id: string) => {
      const timer = timers.get(id);
      if (timer !== undefined) {
        window.clearTimeout(timer);
        timers.delete(id);
      }
      setToasts((previous) => previous.filter((toast) => toast.id !== id));
    };

    const unsubscribe = subscribeToasts((toast) => {
      setToasts((previous) => [...previous.slice(-3), toast]);
      const timer = window.setTimeout(() => remove(toast.id), 4_800);
      timers.set(toast.id, timer);
    });

    return () => {
      unsubscribe();
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  if (toasts.length === 0) return null;

  return createPortal(
    <div className="toaster" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast--${toast.tone}`} role="status">
          <span className="toast-icon" aria-hidden="true">
            {toast.tone === 'success' ? (
              <CircleCheck size={18} />
            ) : toast.tone === 'error' ? (
              <TriangleExclamationPoint size={18} />
            ) : (
              <Info size={18} />
            )}
          </span>
          <span className="toast-message">{toast.message}</span>
          <button
            type="button"
            className="toast-close"
            aria-label="关闭提示"
            onClick={() => {
              const timer = timersRef.current.get(toast.id);
              if (timer !== undefined) {
                window.clearTimeout(timer);
                timersRef.current.delete(toast.id);
              }
              setToasts((previous) => previous.filter((item) => item.id !== toast.id));
            }}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}
