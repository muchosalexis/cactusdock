import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { STATE_LABEL, type ServerState } from '../api';
import { X } from './Icons';

/* ---------- Toasts ---------- */
interface Toast { id: number; text: string; kind: 'ok' | 'err' | 'info' }
const ToastCtx = createContext<(text: string, kind?: Toast['kind']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'err' ? 6000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------- Status ---------- */
export function StatusBadge({ state }: { state: ServerState }) {
  return (
    <span className={`status ${state}`}>
      <span className="dot" />
      {STATE_LABEL[state]}
    </span>
  );
}

/* ---------- Modal ---------- */
export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={wide ? { maxWidth: 860 } : undefined} role="dialog" aria-modal>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close"><X /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/* ---------- Confirm ---------- */
export function useConfirm() {
  const [state, setState] = useState<{ title: string; text: ReactNode; danger?: boolean; resolve: (v: boolean) => void } | null>(null);
  const confirm = useCallback((title: string, text: ReactNode, danger = false) =>
    new Promise<boolean>((resolve) => setState({ title, text, danger, resolve })), []);
  const element = useMemo(() => state && (
    <Modal
      title={state.title}
      onClose={() => { state.resolve(false); setState(null); }}
      footer={<>
        <button className="btn" onClick={() => { state.resolve(false); setState(null); }}>Cancel</button>
        <button className={`btn ${state.danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => { state.resolve(true); setState(null); }}>Confirm</button>
      </>}
    >
      <div style={{ fontSize: 14, color: 'var(--text-2)' }}>{state.text}</div>
    </Modal>
  ), [state]);
  return { confirm, confirmElement: element };
}

/* ---------- Field ---------- */
export function Field({ label, hint, children, span2 }: { label: string; hint?: string; children: ReactNode; span2?: boolean }) {
  return (
    <div className={`field ${span2 ? 'span-2' : ''}`}>
      <label>{label}</label>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export function Check({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}{hint && <small>{hint}</small>}</span>
    </label>
  );
}

export const Spinner = () => <span className="spinner" aria-label="Loading" />;
