import { ReactNode, useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { GraduationCap, Menu, X } from 'lucide-react';
import { BRAND } from '../lib/brand';
import { useAuth } from '../lib/auth';
import { LinkButton, cx } from '../ui';

export function Logo({ light = false, className }: { light?: boolean; className?: string }) {
  return (
    <Link to="/" className={cx('flex items-center gap-2.5', className)} aria-label={`${BRAND.name} home`}>
      <span className={cx('flex h-9 w-9 items-center justify-center rounded-xl', light ? 'bg-white/10 ring-1 ring-white/15' : 'bg-brand-800')}>
        <GraduationCap className="h-5 w-5 text-gold-400" />
      </span>
      <span className={cx('font-display text-xl font-semibold', light ? 'text-white' : 'text-brand-900')}>{BRAND.name}</span>
    </Link>
  );
}

const links = [
  { to: '/#features', label: 'Features' },
  { to: '/#portals', label: 'For your community' },
  { to: '/#pricing', label: 'Pricing' },
  { to: '/#faq', label: 'FAQ' },
];

export function MarketingLayout({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { user } = useAuth();
  const location = useLocation();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setOpen(false);
    if (location.hash) {
      window.setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'smooth' }), 50);
    }
  }, [location]);

  const light = dark && !scrolled;
  return (
    <div className="min-h-screen bg-paper">
      <header
        className={cx(
          'fixed inset-x-0 top-0 z-40 transition-colors duration-200',
          scrolled ? 'border-b border-line bg-white/90 backdrop-blur-md' : dark ? 'bg-transparent' : 'bg-paper'
        )}
      >
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Logo light={light} />
          <nav className="hidden items-center gap-7 md:flex" aria-label="Main">
            {links.map((l) => (
              <a key={l.to} href={l.to} className={cx('text-sm font-medium transition-colors', light ? 'text-white/80 hover:text-white' : 'text-muted hover:text-ink')}>
                {l.label}
              </a>
            ))}
          </nav>
          <div className="hidden items-center gap-2 md:flex">
            {user ? (
              <LinkButton to={user.role === 'platform_admin' ? '/platform' : '/app'} variant={light ? 'gold' : 'primary'}>
                Open dashboard
              </LinkButton>
            ) : (
              <>
                <NavLink to="/login" className={cx('rounded-lg px-3 py-2 text-sm font-semibold', light ? 'text-white hover:bg-white/10' : 'text-ink hover:bg-black/5')}>
                  Sign in
                </NavLink>
                <LinkButton to="/signup" variant={light ? 'gold' : 'primary'}>
                  Start free trial
                </LinkButton>
              </>
            )}
          </div>
          <button
            type="button"
            className={cx('rounded-lg p-2 md:hidden', light ? 'text-white' : 'text-ink')}
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
          >
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
        {open && (
          <div className="border-t border-line bg-white px-4 pb-5 pt-3 md:hidden">
            {links.map((l) => (
              <a key={l.to} href={l.to} className="block rounded-lg px-2 py-2.5 text-sm font-medium text-ink hover:bg-slate-50">
                {l.label}
              </a>
            ))}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <LinkButton to="/login" variant="secondary">
                Sign in
              </LinkButton>
              <LinkButton to="/signup">Start free trial</LinkButton>
            </div>
          </div>
        )}
      </header>
      <main>{children}</main>
      <MarketingFooter />
    </div>
  );
}

function MarketingFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="border-t border-line bg-white">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr_1fr] lg:px-8">
        <div>
          <Logo />
          <p className="mt-4 max-w-xs text-sm text-muted">The school management platform built for how African schools actually run — from admissions to M-Pesa fee collection.</p>
        </div>
        <div>
          <h4 className="text-sm font-semibold text-ink">Product</h4>
          <ul className="mt-3 space-y-2 text-sm text-muted">
            <li><a href="/#features" className="hover:text-ink">Features</a></li>
            <li><a href="/#pricing" className="hover:text-ink">Pricing</a></li>
            <li><a href="/#security" className="hover:text-ink">Security</a></li>
            <li><Link to="/login?demo=1" className="hover:text-ink">Live demo</Link></li>
          </ul>
        </div>
        <div>
          <h4 className="text-sm font-semibold text-ink">Get started</h4>
          <ul className="mt-3 space-y-2 text-sm text-muted">
            <li><Link to="/signup" className="hover:text-ink">Create your school</Link></li>
            <li><a href="/#demo" className="hover:text-ink">Book a walkthrough</a></li>
            <li><Link to="/login" className="hover:text-ink">Sign in</Link></li>
          </ul>
        </div>
        <div>
          <h4 className="text-sm font-semibold text-ink">Contact</h4>
          <ul className="mt-3 space-y-2 text-sm text-muted">
            <li><a href={`mailto:${BRAND.supportEmail}`} className="hover:text-ink">{BRAND.supportEmail}</a></li>
            <li>{BRAND.supportPhone}</li>
          </ul>
        </div>
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-5 text-xs text-muted sm:flex-row sm:justify-between sm:px-6 lg:px-8">
          <span>© {year} {BRAND.name}. All rights reserved.</span>
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            <Link to="/terms" className="hover:text-ink">Terms of Service</Link>
            <Link to="/privacy" className="hover:text-ink">Privacy Policy</Link>
            <span>Each school’s data is kept in its own isolated database.</span>
          </span>
        </div>
      </div>
    </footer>
  );
}
