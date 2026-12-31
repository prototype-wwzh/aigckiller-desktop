import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './Icons';
import type { Tone } from '../lib/format';

/* ───────────────────────── 按钮 ───────────────────────── */

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-soft';
  size?: 'sm' | 'md' | 'lg' | 'icon';
  icon?: IconName;
  iconSize?: number;
  loading?: boolean;
}

export function Button({ variant = 'secondary', size = 'md', icon, iconSize, loading, children, className = '', disabled, ...rest }: ButtonProps) {
  const cls = ['btn', `btn-${variant}`, size === 'md' ? '' : size === 'icon' ? 'btn-icon' : `btn-${size}`, className].filter(Boolean).join(' ');
  const is = iconSize ?? (size === 'sm' ? 14 : size === 'lg' ? 17 : 16);
  return (
    <button className={cls} disabled={disabled || loading} {...rest}>
      {loading ? <span className="btn-loading" /> : icon ? <Icon name={icon} size={is} /> : null}
      {children}
    </button>
  );
}

/* ───────────────────────── 大白话注解气泡 ───────────────────────── */

/** 术语旁边的小问号：悬停、聚焦或点击时用大白话解释这个功能是干什么的 */
export function InfoTip({ text, label = '查看说明', width = 264 }: { text: string; label?: string; width?: number }) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0, below: false });

  const place = useCallback(() => {
    const b = btnRef.current?.getBoundingClientRect();
    if (!b) return;
    const tipH = tipRef.current?.offsetHeight ?? 96;
    const below = b.top < tipH + 12;
    const left = Math.min(Math.max(12, b.left + b.width / 2 - width / 2), window.innerWidth - width - 12);
    setPos({ top: below ? b.bottom + 8 : b.top - tipH - 8, left, below });
  }, [width]);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onReflow = () => place();
    const onDown = (e: MouseEvent) => {
      if (!btnRef.current?.contains(e.target as Node) && !tipRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('scroll', onReflow, true);
    window.addEventListener('resize', onReflow);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', onReflow, true);
      window.removeEventListener('resize', onReflow);
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, place]);

  return (
    <>
      <button
        type="button"
        ref={btnRef}
        className={`infotip-btn ${open ? 'on' : ''}`}
        aria-label={label}
        aria-expanded={open}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      >
        <Icon name="help" size={13} stroke={2.1} />
      </button>
      {open
        ? createPortal(
            <div
              ref={tipRef}
              className={`infotip-bubble ${pos.below ? 'below' : ''}`}
              role="tooltip"
              style={{ top: pos.top, left: pos.left, width }}
              onMouseEnter={() => setOpen(true)}
              onMouseLeave={() => setOpen(false)}
            >
              {text}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

/* ───────────────────────── 徽标 / 状态 ───────────────────────── */

export function Badge({ tone = 'neutral', dot, children, outline, title }: { tone?: Tone; dot?: boolean; children: ReactNode; outline?: boolean; title?: string }) {
  return (
    <span className={`badge ${tone === 'neutral' ? '' : `badge-${tone}`} ${dot ? 'badge-dot' : ''} ${outline ? 'badge-outline' : ''}`} title={title}>
      {children}
    </span>
  );
}

export function StatusPill({ label, tone, pulse }: { label: string; tone: Tone; pulse?: boolean }) {
  return (
    <span className={`status-pill ${tone === 'neutral' ? '' : tone}`} style={pulse ? undefined : { animation: 'none' }}>
      <span className="dot" style={pulse ? undefined : { animation: 'none', opacity: 0.95 }} />
      {label}
    </span>
  );
}

export function ProgressBar({ value, max, tone }: { value: number; max: number; tone?: 'green' | 'violet' | 'accent' }) {
  const p = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p)}>
      <div className={`progress-bar ${tone && tone !== 'accent' ? tone : ''}`} style={{ width: `${p}%` }} />
    </div>
  );
}

export function Spinner({ size = 16 }: { size?: number }) {
  return (
    <svg className="spin" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.4" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

/* ───────────────────────── 表单控件 ───────────────────────── */

export function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`switch ${checked ? 'on' : ''}`}
      onClick={() => onChange(!checked)}
    />
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; icon?: IconName }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.icon ? <Icon name={o.icon} size={14} /> : null}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, optional, hint, error, children, style }: { label?: ReactNode; optional?: string; hint?: string; error?: string; children: ReactNode; style?: React.CSSProperties }) {
  return (
    <div className="field" style={style}>
      {label ? (
        <div className="field-label">
          {label}
          {optional ? <span className="opt">{optional}</span> : null}
        </div>
      ) : null}
      {children}
      {error ? <div className="field-error">{error}</div> : hint ? <div className="field-hint">{hint}</div> : null}
    </div>
  );
}

/* ───────────────────────── 提示条 / 空状态 ───────────────────────── */

export function Banner({ tone = 'info', icon, children, action }: { tone?: 'info' | 'warn' | 'error' | 'success'; icon?: IconName; children: ReactNode; action?: ReactNode }) {
  const ic: IconName = icon ?? (tone === 'warn' || tone === 'error' ? 'alert' : tone === 'success' ? 'checkCircle' : 'info');
  return (
    <div className={`banner banner-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon name={ic} size={16} />
      <div className="banner-body">{children}</div>
      {action}
    </div>
  );
}

export function EmptyState({ icon, title, desc, action }: { icon: IconName; title: string; desc?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-art">
        <Icon name={icon} size={26} stroke={1.6} />
      </div>
      <h3>{title}</h3>
      {desc ? <p>{desc}</p> : null}
      {action}
    </div>
  );
}

/* ───────────────────────── 模态框 ───────────────────────── */

export function Modal({ open, onClose, children, width }: { open: boolean; onClose: () => void; children: ReactNode; width?: number }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" style={width ? { width: `min(${width}px, 100%)` } : undefined}>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmText = '确认',
  cancelText = '取消',
  danger,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose}>
      <div className={`modal-icon ${danger ? 'danger' : 'accent'}`}>
        <Icon name={danger ? 'alert' : 'info'} size={20} />
      </div>
      <h3>{title}</h3>
      <p>{message}</p>
      <div className="modal-actions">
        <Button variant="ghost" onClick={onClose}>
          {cancelText}
        </Button>
        <Button
          variant={danger ? 'danger' : 'primary'}
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {confirmText}
        </Button>
      </div>
    </Modal>
  );
}

/* ───────────────────────── Toast ───────────────────────── */

type ToastTone = 'success' | 'error' | 'info' | 'warn';
interface ToastItem {
  id: number;
  text: string;
  tone: ToastTone;
}

const ToastCtx = createContext<(text: string, tone?: ToastTone) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);

let toastSeq = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timers = useRef<number[]>([]);

  const push = useCallback((text: string, tone: ToastTone = 'info') => {
    const id = ++toastSeq;
    setItems((prev) => [...prev.slice(-3), { id, text, tone }]);
    const timer = window.setTimeout(() => {
      setItems((prev) => prev.filter((i) => i.id !== id));
    }, tone === 'error' ? 5600 : 3600);
    timers.current.push(timer);
  }, []);

  useEffect(() => {
    const t = timers.current;
    return () => t.forEach((id) => window.clearTimeout(id));
  }, []);

  const value = useMemo(() => push, [push]);
  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="toast-host" aria-live="polite">
        {items.map((it) => (
          <div key={it.id} className={`toast ${it.tone}`}>
            <Icon name={it.tone === 'success' ? 'checkCircle' : it.tone === 'error' ? 'alertCircle' : it.tone === 'warn' ? 'alert' : 'info'} size={16} />
            <span>{it.text}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
