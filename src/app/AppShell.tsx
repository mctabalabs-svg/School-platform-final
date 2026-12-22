import { FormEvent, ReactNode, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, GraduationCap, LogOut, Menu, Search, Sparkles, User, X } from 'lucide-react';
import { ROLE_LABELS, can, useAuth } from '../lib/auth';
import { api } from '../lib/api';
import { useDebounced, usePublicConfig } from '../lib/useApi';
import { BRAND } from '../lib/brand';
import { Avatar, Badge, Button, Field, Input, Modal, Notice, cx, useToast } from '../ui';
import { navFor } from './nav';

export function AppShell({ children }: { children: ReactNode }) {
  const { user, school, settings, signOut } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const groups = navFor(user!.role, user!.capabilities || []);
  const config = usePublicConfig();

  useEffect(() => setMobileOpen(false), [location.pathname]);

  const trialDays =
    school?.plan === 'trial' && school.trial_ends_at ? Math.ceil((new Date(school.trial_ends_at).getTime() - Date.now()) / 86_400_000) : null;

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-4 py-5">
        {settings.logo_url ? (
          <img src={settings.logo_url} alt="" className="h-10 w-10 shrink-0 rounded-xl bg-white object-contain p-0.5" />
        ) : (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/10">
            <GraduationCap className="h-5 w-5 text-gold-400" />
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-white">{user?.school_name || school?.name}</p>
          <p className="truncate text-[11px] text-white/55">{settings.motto || BRAND.name}</p>
        </div>
      </div>
      <nav className="no-scrollbar flex-1 space-y-5 overflow-y-auto px-3 pb-4" aria-label="Workspace">
        {groups.map((group) => (
          <div key={group.label || 'main'}>
            {group.label && <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">{group.label}</p>}
            <ul className="space-y-0.5">
              {group.items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.to === '/app'}
                    className={({ isActive }) =>
                      cx(
                        'flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors',
                        isActive ? 'bg-white text-brand-800 shadow-sm' : 'text-white/75 hover:bg-white/[0.07] hover:text-white'
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <item.icon className={cx('h-4 w-4 shrink-0', isActive ? 'text-brand-600' : 'text-white/50')} />
                        <span className="truncate">{item.label}</span>
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      {trialDays !== null && can(user, 'owners') && (
        <div className="mx-3 mb-3 rounded-xl bg-white/[0.07] p-3 ring-1 ring-white/10">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-gold-400">
            <Sparkles className="h-3.5 w-3.5" /> Free trial
          </p>
          <p className="mt-1 text-xs text-white/70">{trialDays > 0 ? `${trialDays} days left` : 'Your trial has ended'} · Contact us to choose a plan.</p>
          <a href={`mailto:${BRAND.supportEmail}?subject=Upgrade ${encodeURIComponent(school?.name || '')}`} className="mt-2 inline-block text-xs font-semibold text-white underline-offset-2 hover:underline">
            Choose a plan →
          </a>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-paper lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 bg-brand-900 lg:block">{sidebar}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-brand-900/50" onClick={() => setMobileOpen(false)} />
          <aside className="animate-rise absolute inset-y-0 left-0 w-72 bg-brand-900 shadow-pop">
            <button type="button" onClick={() => setMobileOpen(false)} className="absolute right-3 top-5 rounded-lg p-1.5 text-white/70 hover:bg-white/10" aria-label="Close menu">
              <X className="h-5 w-5" />
            </button>
            {sidebar}
          </aside>
        </div>
      )}

      <header className="no-print sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-white/90 px-4 backdrop-blur-md sm:px-6">
        <button type="button" onClick={() => setMobileOpen(true)} className="rounded-lg p-2 text-ink hover:bg-slate-100 lg:hidden" aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>
        {can(user, 'staff') ? <GlobalSearch /> : <div className="flex-1" />}
        <ProfileMenu onSignOut={signOut} />
      </header>

      {can(user, 'owners') && school?.verification_status && school.verification_status !== 'verified' && (
        <div className={cx('no-print border-b px-4 py-2 text-center text-xs font-medium sm:px-6', school.verification_status === 'rejected' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-sky-200 bg-sky-50 text-sky-800')}>
          {school.verification_status === 'rejected'
            ? `We couldn’t verify your school yet${school.verification_notes ? `: ${school.verification_notes}` : '.'} `
            : 'We’re verifying your school’s registration details — usually within one working day. Online admissions and bulk SMS unlock once verified. '}
          <Link to="/app/school" className="font-semibold underline">
            {school.verification_status === 'rejected' ? 'Update school details' : 'View school profile'}
          </Link>
        </div>
      )}
      {config?.preview && (
        <div className="no-print border-b border-gold-200 bg-gold-50 px-4 py-2 text-center text-xs font-medium text-gold-600 sm:px-6">
          Demo preview: you’re exploring sample data. Changes may reset when the server restarts.
        </div>
      )}
      <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      {user?.must_change_password && <ForcePasswordChange />}
    </div>
  );
}

function GlobalSearch() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const debounced = useDebounced(query, 250);
  const navigate = useNavigate();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (debounced.trim().length < 2) {
      setResults([]);
      return;
    }
    api
      .get(`/search?q=${encodeURIComponent(debounced.trim())}`)
      .then((d) => setResults(d.results))
      .catch(() => setResults([]));
  }, [debounced]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  return (
    <div ref={box} className="relative max-w-md flex-1">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        ref={input}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder="Search students, staff, parents…"
        aria-label="Search the school"
        className="h-10 w-full rounded-lg border border-line bg-paper pl-9 pr-14 text-sm outline-none transition focus:border-brand-300 focus:bg-white focus:ring-2 focus:ring-brand-100"
      />
      <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-line bg-white px-1.5 text-[10px] font-medium text-muted sm:block">Ctrl K</kbd>
      {open && query.trim().length >= 2 && (
        <div className="absolute left-0 right-0 top-12 z-30 overflow-hidden rounded-xl border border-line bg-white shadow-pop">
          {results.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted">No matches for “{query}”.</p>
          ) : (
            <ul className="max-h-80 overflow-y-auto py-1">
              {results.map((r) => (
                <li key={`${r.type}-${r.id}`}>
                  <button
                    type="button"
                    onClick={() => {
                      navigate(r.link);
                      setOpen(false);
                      setQuery('');
                    }}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-brand-50/60"
                  >
                    <Avatar name={r.title} size={28} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-ink">{r.title}</span>
                      <span className="block truncate text-xs text-muted">{r.subtitle}</span>
                    </span>
                    <Badge>{r.type}</Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function ProfileMenu({ onSignOut }: { onSignOut: () => void }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  useEffect(() => {
    const onClick = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);
  return (
    <div ref={ref} className="relative ml-auto">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-2.5 rounded-lg p-1.5 hover:bg-slate-100" aria-expanded={open} aria-haspopup="menu">
        <Avatar name={user?.name} size={34} />
        <span className="hidden text-left sm:block">
          <span className="block max-w-40 truncate text-sm font-semibold text-ink">{user?.name}</span>
          <span className="block text-[11px] text-muted">{user && ROLE_LABELS[user.role]}</span>
        </span>
        <ChevronDown className="hidden h-4 w-4 text-muted sm:block" />
      </button>
      {open && (
        <div className="animate-rise absolute right-0 top-12 z-30 w-60 overflow-hidden rounded-xl border border-line bg-white shadow-pop" role="menu">
          <div className="border-b border-line px-4 py-3">
            <p className="truncate text-sm font-semibold text-ink">{user?.name}</p>
            <p className="truncate text-xs text-muted">{user?.email}</p>
          </div>
          <button type="button" role="menuitem" onClick={() => { setOpen(false); navigate('/app/account'); }} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-ink hover:bg-slate-50">
            <User className="h-4 w-4 text-muted" /> My account
          </button>
          <Link to="/" role="menuitem" className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-ink hover:bg-slate-50">
            <GraduationCap className="h-4 w-4 text-muted" /> {BRAND.name} home
          </Link>
          <button type="button" role="menuitem" onClick={onSignOut} className="flex w-full items-center gap-2.5 border-t border-line px-4 py-2.5 text-sm text-rose-700 hover:bg-rose-50">
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/** Invited users must replace their temporary password before using the app. */
function ForcePasswordChange() {
  const { refresh, signOut } = useAuth();
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (next !== confirm) return setError('The new passwords do not match.');
    setSaving(true);
    setError('');
    try {
      await api.post('/auth/change-password', { current_password: current, new_password: next });
      toast('Password updated. Welcome aboard!');
      await refresh();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={() => undefined} title="Set your own password" description="You signed in with a temporary password. Choose a new one to continue." size="sm">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Temporary password">
          <Input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} required autoComplete="current-password" />
        </Field>
        <Field label="New password" hint="At least 10 characters, with letters and numbers.">
          <Input type="password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={10} autoComplete="new-password" />
        </Field>
        <Field label="Confirm new password">
          <Input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required autoComplete="new-password" />
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-between gap-2">
          <Button variant="ghost" onClick={signOut}>
            Sign out
          </Button>
          <Button type="submit" loading={saving}>
            Save password
          </Button>
        </div>
      </form>
    </Modal>
  );
}
