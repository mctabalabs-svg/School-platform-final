import {
  ButtonHTMLAttributes,
  createContext,
  forwardRef,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { Link, LinkProps } from 'react-router-dom';
import { AlertTriangle, Check, CheckCircle2, Copy, Info, Loader2, Search, X, XCircle } from 'lucide-react';
import { initials } from '../lib/format';

const cx = (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' ');
export { cx };

/* ================================================================== */
/* Buttons                                                              */
/* ================================================================== */

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'gold';
type Size = 'sm' | 'md' | 'lg';

const variantClasses: Record<Variant, string> = {
  primary: 'bg-brand-700 text-white hover:bg-brand-800 shadow-sm disabled:bg-brand-700/60',
  secondary: 'bg-white text-ink border border-line hover:border-brand-300 hover:bg-brand-50/60 shadow-sm',
  ghost: 'text-muted hover:bg-black/[0.04] hover:text-ink',
  danger: 'bg-rose-600 text-white hover:bg-rose-700 shadow-sm',
  gold: 'bg-gold-400 text-brand-900 hover:bg-gold-300 shadow-sm',
};
const sizeClasses: Record<Size, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-12 px-6 text-base gap-2',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading, icon, className, children, disabled, type = 'button', ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-lg font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60',
        variantClasses[variant],
        sizeClasses[size],
        className
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  );
});

export function LinkButton({ variant = 'primary', size = 'md', className, icon, children, ...rest }: LinkProps & { variant?: Variant; size?: Size; icon?: ReactNode }) {
  return (
    <Link
      className={cx('inline-flex shrink-0 items-center justify-center rounded-lg font-semibold transition-colors', variantClasses[variant], sizeClasses[size], className)}
      {...rest}
    >
      {icon}
      {children}
    </Link>
  );
}

/* ================================================================== */
/* Layout primitives                                                    */
/* ================================================================== */

export function Card({ children, className, padded = true }: { children: ReactNode; className?: string; padded?: boolean }) {
  return <div className={cx('rounded-2xl border border-line bg-white shadow-card', padded && 'p-5', className)}>{children}</div>;
}

export function CardHeader({ title, description, action, className }: { title: ReactNode; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx('mb-4 flex items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ title, description, actions, eyebrow }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-brand-600">{eyebrow}</div>}
        <h1 className="font-display text-2xl font-semibold text-ink sm:text-[28px]">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ================================================================== */
/* Feedback                                                             */
/* ================================================================== */

type Tone = 'neutral' | 'green' | 'gold' | 'red' | 'blue' | 'purple';
const toneClasses: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-slate-700',
  green: 'bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200/70',
  gold: 'bg-gold-50 text-gold-600 ring-1 ring-inset ring-gold-200',
  red: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200',
  blue: 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200',
  purple: 'bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200',
};

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold', toneClasses[tone], className)}>{children}</span>;
}

/** Maps common status words to badge tones. */
export function statusTone(status?: string | null): Tone {
  switch ((status || '').toLowerCase()) {
    case 'active':
    case 'present':
    case 'completed':
    case 'accepted':
    case 'enrolled':
    case 'paid':
    case 'sent':
    case 'won':
      return 'green';
    case 'pending':
    case 'late':
    case 'submitted':
    case 'reviewing':
    case 'queued':
    case 'trial':
    case 'on_leave':
    case 'interview':
    case 'contacted':
      return 'gold';
    case 'absent':
    case 'suspended':
    case 'rejected':
    case 'failed':
    case 'reversed':
    case 'void':
    case 'withdrawn':
    case 'exited':
    case 'lost':
      return 'red';
    case 'excused':
    case 'graduated':
    case 'transferred':
    case 'new':
      return 'blue';
    default:
      return 'neutral';
  }
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('h-5 w-5 animate-spin text-brand-500', className)} />;
}

export function Loading({ label = 'Loading…', className }: { label?: string; className?: string }) {
  return (
    <div className={cx('flex items-center justify-center gap-2 py-16 text-sm text-muted', className)}>
      <Spinner /> {label}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-rose-200 bg-rose-50/60 px-6 py-10 text-center">
      <AlertTriangle className="h-6 w-6 text-rose-500" />
      <p className="text-sm text-rose-800">{message}</p>
      {onRetry && (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {icon && <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">{icon}</div>}
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Notice({ tone = 'info', children, className }: { tone?: 'info' | 'warning' | 'success' | 'error'; children: ReactNode; className?: string }) {
  const styles = {
    info: 'border-sky-200 bg-sky-50 text-sky-900',
    warning: 'border-gold-200 bg-gold-50 text-gold-600',
    success: 'border-brand-200 bg-brand-50 text-brand-800',
    error: 'border-rose-200 bg-rose-50 text-rose-800',
  }[tone];
  const Icon = { info: Info, warning: AlertTriangle, success: CheckCircle2, error: XCircle }[tone];
  return (
    <div className={cx('flex gap-2.5 rounded-xl border px-3.5 py-3 text-sm', styles, className)}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/* ================================================================== */
/* Forms                                                                */
/* ================================================================== */

export function Field({ label, hint, error, children, className, required }: { label?: ReactNode; hint?: ReactNode; error?: string; children: ReactNode; className?: string; required?: boolean }) {
  return (
    <label className={cx('block', className)}>
      {label && (
        <span className="mb-1.5 block text-xs font-semibold text-ink/80">
          {label}
          {required && <span className="ml-0.5 text-rose-500">*</span>}
        </span>
      )}
      {children}
      {error ? <span className="mt-1 block text-xs text-rose-600">{error}</span> : hint ? <span className="mt-1 block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

const inputBase =
  'w-full rounded-lg border border-line bg-white px-3 text-sm text-ink placeholder:text-slate-400 transition focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:bg-slate-50 disabled:text-slate-500';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cx(inputBase, 'h-10', className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...rest }, ref) {
  return (
    <select ref={ref} className={cx(inputBase, 'h-10 pr-8', className)} {...rest}>
      {children}
    </select>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cx(inputBase, 'min-h-[88px] py-2', className)} {...rest} />;
});

export function Checkbox({ label, checked, onChange, description }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; description?: ReactNode }) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-2.5">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-line accent-brand-600" />
      <span>
        <span className="block text-sm text-ink">{label}</span>
        {description && <span className="block text-xs text-muted">{description}</span>}
      </span>
    </label>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Search…', className }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  return (
    <div className={cx('relative', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="pl-9" aria-label={placeholder} />
    </div>
  );
}

/** Tracks a form object with typed setters. */
export function useForm<T extends Record<string, any>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const set = useCallback(<K extends keyof T>(key: K, value: T[K]) => setValues((v) => ({ ...v, [key]: value })), []);
  const bind = useCallback(
    (key: keyof T) => ({
      value: (values[key] ?? '') as any,
      onChange: (e: { target: { value: string } }) => set(key, e.target.value as any),
    }),
    [values, set]
  );
  return { values, set, setValues, bind };
}

/* ================================================================== */
/* Modal                                                                */
/* ================================================================== */

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    window.setTimeout(() => panel.current?.querySelector<HTMLElement>('input, select, textarea, button:not([data-close])')?.focus(), 30);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      previous?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;
  const width = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' }[size];
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true">
      <button type="button" aria-label="Close dialog" className="absolute inset-0 bg-brand-900/40 backdrop-blur-[2px]" onClick={onClose} />
      <div ref={panel} className={cx('animate-rise relative flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-pop sm:rounded-2xl', width)}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-ink">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
          </div>
          <button type="button" data-close onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-slate-100" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-slate-50/60 px-5 py-3.5 sm:rounded-b-2xl">{footer}</div>}
      </div>
    </div>
  );
}

/* ================================================================== */
/* Tables                                                               */
/* ================================================================== */

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx('overflow-x-auto', className)}>
      <table className="w-full min-w-[640px] border-collapse text-left text-sm">{children}</table>
    </div>
  );
}
export const Th = ({ children, className, align }: { children?: ReactNode; className?: string; align?: 'right' | 'center' }) => (
  <th className={cx('whitespace-nowrap border-b border-line bg-slate-50/70 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted', align === 'right' && 'text-right', align === 'center' && 'text-center', className)}>
    {children}
  </th>
);
export const Td = ({ children, className, align, colSpan }: { children?: ReactNode; className?: string; align?: 'right' | 'center'; colSpan?: number }) => (
  <td colSpan={colSpan} className={cx('border-b border-line/70 px-4 py-3 align-middle', align === 'right' && 'text-right tabular-nums', align === 'center' && 'text-center', className)}>
    {children}
  </td>
);
export const Tr = ({ children, onClick, className }: { children: ReactNode; onClick?: () => void; className?: string }) => (
  <tr onClick={onClick} className={cx('transition-colors', onClick && 'cursor-pointer hover:bg-brand-50/40', className)}>
    {children}
  </tr>
);

/* ================================================================== */
/* Tabs                                                                 */
/* ================================================================== */

export function Tabs<T extends string>({ tabs, value, onChange, className }: { tabs: Array<{ id: NoInfer<T>; label: ReactNode; count?: number }>; value: T; onChange: (id: NoInfer<T>) => void; className?: string }) {
  return (
    <div className={cx('no-scrollbar -mx-1 mb-5 flex gap-1 overflow-x-auto border-b border-line px-1', className)} role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          role="tab"
          type="button"
          aria-selected={value === tab.id}
          onClick={() => onChange(tab.id)}
          className={cx(
            '-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors',
            value === tab.id ? 'border-brand-600 text-brand-700' : 'border-transparent text-muted hover:text-ink'
          )}
        >
          {tab.label}
          {tab.count !== undefined && <span className={cx('rounded-full px-1.5 text-[10px] font-semibold', value === tab.id ? 'bg-brand-100 text-brand-700' : 'bg-slate-100 text-muted')}>{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ================================================================== */
/* Data display                                                         */
/* ================================================================== */

export function Stat({ label, value, hint, icon, tone = 'brand', trend }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; tone?: 'brand' | 'gold' | 'rose' | 'sky'; trend?: ReactNode }) {
  const iconTone = { brand: 'bg-brand-50 text-brand-600', gold: 'bg-gold-50 text-gold-600', rose: 'bg-rose-50 text-rose-600', sky: 'bg-sky-50 text-sky-600' }[tone];
  return (
    <Card className="animate-rise">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted">{label}</p>
          <p className="mt-1.5 truncate text-2xl font-semibold tracking-tight text-ink tabular-nums">{value}</p>
        </div>
        {icon && <div className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', iconTone)}>{icon}</div>}
      </div>
      {(hint || trend) && <div className="mt-2 flex items-center gap-2 text-xs text-muted">{trend}{hint}</div>}
    </Card>
  );
}

export function Avatar({ name, src, size = 36 }: { name?: string | null; src?: string | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size, fontSize: Math.max(10, size * 0.36) };
  if (src && !failed) {
    return <img src={src} alt="" onError={() => setFailed(true)} style={style} className="shrink-0 rounded-full object-cover ring-1 ring-line" />;
  }
  return (
    <span style={style} className="flex shrink-0 items-center justify-center rounded-full bg-brand-100 font-semibold text-brand-700">
      {initials(name)}
    </span>
  );
}

export function Progress({ value, className, tone = 'brand' }: { value: number; className?: string; tone?: 'brand' | 'gold' | 'rose' }) {
  const pct = Math.max(0, Math.min(100, value || 0));
  const bar = { brand: 'bg-brand-500', gold: 'bg-gold-400', rose: 'bg-rose-500' }[tone];
  return (
    <div className={cx('h-2 w-full overflow-hidden rounded-full bg-slate-100', className)} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cx('h-full rounded-full transition-all', bar)} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function KeyValue({ items, columns = 2 }: { items: Array<[ReactNode, ReactNode]>; columns?: 1 | 2 | 3 }) {
  return (
    <dl className={cx('grid gap-x-6 gap-y-3', columns === 2 && 'sm:grid-cols-2', columns === 3 && 'sm:grid-cols-3')}>
      {items.map(([k, v], i) => (
        <div key={i} className="min-w-0">
          <dt className="text-xs text-muted">{k}</dt>
          <dd className="mt-0.5 truncate text-sm font-medium text-ink">{v || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Single-series bar chart: one hue, thin rounded bars with a surface gap,
 * hover tooltip per bar, recessive baseline. No legend (one series).
 */
export function BarChart({
  data,
  height = 160,
  format = (v) => String(v),
  max,
  label,
}: {
  data: Array<{ label: string; value: number; sublabel?: string }>;
  height?: number;
  format?: (v: number) => string;
  max?: number;
  label: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const top = max ?? Math.max(1, ...data.map((d) => d.value));
  if (!data.length) return <p className="py-8 text-center text-sm text-muted">No data yet.</p>;
  const showEvery = Math.ceil(data.length / 8);
  return (
    <figure aria-label={label}>
      <div className="relative" style={{ height }}>
        <div className="absolute inset-x-0 bottom-0 border-t border-line" />
        <div className="absolute inset-0 flex items-end gap-[2px]">
          {data.map((d, i) => (
            <div
              key={`${d.label}-${i}`}
              className="relative flex h-full flex-1 items-end justify-center"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              tabIndex={0}
              aria-label={`${d.label}: ${format(d.value)}`}
            >
              <div
                className={cx('w-full max-w-[28px] rounded-t-[4px] transition-colors', hover === i ? 'bg-brand-700' : 'bg-brand-500')}
                style={{ height: `${Math.max(d.value > 0 ? 2 : 0, (d.value / top) * 100)}%` }}
              />
              {hover === i && (
                <div className="pointer-events-none absolute bottom-full z-10 mb-2 whitespace-nowrap rounded-lg bg-brand-900 px-2.5 py-1.5 text-xs text-white shadow-pop">
                  <div className="font-semibold tabular-nums">{format(d.value)}</div>
                  <div className="text-white/70">{d.sublabel || d.label}</div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-2 flex gap-[2px] text-[10px] text-muted">
        {data.map((d, i) => (
          <div key={i} className="flex-1 truncate text-center">
            {i % showEvery === 0 ? d.label : ''}
          </div>
        ))}
      </div>
      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>
          {data.map((d, i) => (
            <tr key={i}>
              <th>{d.label}</th>
              <td>{format(d.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** Horizontal bars for ranked categories (single series). */
export function HBarList({ items, format = (v) => String(v), max }: { items: Array<{ label: string; value: number; hint?: string }>; format?: (v: number) => string; max?: number }) {
  const top = max ?? Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return <p className="py-6 text-center text-sm text-muted">No data yet.</p>;
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.label} title={`${item.label}: ${format(item.value)}`}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
            <span className="truncate font-medium text-ink">{item.label}</span>
            <span className="shrink-0 tabular-nums text-muted">
              {format(item.value)}
              {item.hint && <span className="ml-1 text-slate-400">{item.hint}</span>}
            </span>
          </div>
          <div className="h-2 rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.max(1, (item.value / top) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Shows a one-time secret (temporary password) with a copy button. */
export function SecretReveal({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-xl border border-gold-200 bg-gold-50 p-3">
      <p className="text-xs font-semibold text-gold-600">{label}</p>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <code className="truncate text-base font-semibold text-ink">{value}</code>
        <Button
          size="sm"
          variant="secondary"
          icon={copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          onClick={() => {
            void navigator.clipboard?.writeText(value);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <p className="mt-2 text-xs text-gold-600">Share it privately. It is shown only once and must be changed at first sign-in.</p>
    </div>
  );
}

/* ================================================================== */
/* Toasts & confirm                                                     */
/* ================================================================== */

type ToastItem = { id: number; message: string; tone: 'success' | 'error' | 'info' };
const ToastContext = createContext<{ toast: (message: string, tone?: ToastItem['tone']) => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const toast = useCallback((message: string, tone: ToastItem['tone'] = 'success') => {
    const id = Date.now() + Math.random();
    setItems((list) => [...list.slice(-3), { id, message, tone }]);
    window.setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), tone === 'error' ? 6000 : 3500);
  }, []);
  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4 sm:items-end sm:pr-6" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="animate-toast pointer-events-auto flex max-w-sm items-start gap-2.5 rounded-xl bg-brand-900 px-4 py-3 text-sm text-white shadow-pop">
            {t.tone === 'success' && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-300" />}
            {t.tone === 'error' && <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />}
            {t.tone === 'info' && <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />}
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx.toast;
}

type ConfirmOptions = { title: string; message?: ReactNode; confirmLabel?: string; danger?: boolean; requireReason?: boolean };
const ConfirmContext = createContext<((options: ConfirmOptions) => Promise<string | false>) | null>(null);

/** `await confirm({...})` resolves to false (cancelled) or the reason text ('' when no reason is needed). */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOptions & { resolve: (v: string | false) => void }) | null>(null);
  const [reason, setReason] = useState('');
  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<string | false>((resolve) => {
        setReason('');
        setState({ ...options, resolve });
      }),
    []
  );
  const close = (value: string | false) => {
    state?.resolve(value);
    setState(null);
  };
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Modal
        open={Boolean(state)}
        onClose={() => close(false)}
        title={state?.title}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button variant={state?.danger ? 'danger' : 'primary'} disabled={state?.requireReason && !reason.trim()} onClick={() => close(reason.trim())}>
              {state?.confirmLabel || 'Confirm'}
            </Button>
          </>
        }
      >
        {state?.message && <div className="text-sm text-muted">{state.message}</div>}
        {state?.requireReason && (
          <Field label="Reason" className="mt-4" required>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="This is kept in the audit log" />
          </Field>
        )}
      </Modal>
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm must be used inside ConfirmProvider');
  return ctx;
}
