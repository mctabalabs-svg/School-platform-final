import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, setUnauthorizedHandler, tokenStore } from './api';

export type Role =
  | 'platform_admin'
  | 'admin'
  | 'super_admin'
  | 'principal'
  | 'deputy_principal'
  | 'teacher'
  | 'accountant'
  | 'librarian'
  | 'nurse'
  | 'staff'
  | 'board'
  | 'parent'
  | 'student';

export interface SessionUser {
  id: string;
  school_id: string;
  role: Role;
  profile_id: string | null;
  name: string;
  email: string;
  first_name?: string;
  last_name?: string;
  phone?: string | null;
  school_name?: string;
  must_change_password?: boolean;
  staff_id?: string | null;
  /** Extra powers from responsibilities (Director of Studies, Deputy – Discipline, HOD…). */
  capabilities?: Capability[];
  positions?: Array<{ id: string; label: string }>;
  departments_led?: string[];
}

export type Capability = 'academics' | 'discipline' | 'welfare' | 'boarding' | 'admissions' | 'events' | 'communications';

/** Whether the person holds a responsibility that grants this capability. */
export const hasCap = (user: SessionUser | null, cap: Capability) => Boolean(user?.capabilities?.includes(cap));
/** Role group OR capability. */
export const canDo = (user: SessionUser | null, group: keyof typeof ROLE_GROUPS, cap?: Capability) => can(user, group) || (cap ? hasCap(user, cap) : false);

export interface SchoolInfo {
  id: string;
  name: string;
  slug: string | null;
  plan: string;
  trial_ends_at: string | null;
  onboarding_completed: boolean;
  verification_status?: 'pending' | 'verified' | 'rejected';
  verification_notes?: string | null;
}

export interface SchoolSettingsLite {
  currency: string;
  motto?: string;
  logo_url?: string | null;
  primary_color?: string;
  curriculum?: string;
}

interface AuthState {
  user: SessionUser | null;
  school: SchoolInfo | null;
  settings: SchoolSettingsLite;
  loading: boolean;
  signIn: (token: string, user: SessionUser) => Promise<void>;
  signOut: () => void;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

const DEFAULT_SETTINGS: SchoolSettingsLite = { currency: 'KES' };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [school, setSchool] = useState<SchoolInfo | null>(null);
  const [settings, setSettings] = useState<SchoolSettingsLite>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);

  const signOut = useCallback(() => {
    tokenStore.clear();
    setUser(null);
    setSchool(null);
    setSettings(DEFAULT_SETTINGS);
  }, []);

  const refresh = useCallback(async () => {
    if (!tokenStore.get()) {
      setLoading(false);
      return;
    }
    try {
      const data = await api.get('/auth/profile');
      setUser(data.user);
      setSchool(data.school || null);
      setSettings({ ...DEFAULT_SETTINGS, ...(data.settings || {}) });
    } catch {
      signOut();
    } finally {
      setLoading(false);
    }
  }, [signOut]);

  useEffect(() => {
    setUnauthorizedHandler(signOut);
    void refresh();
  }, [refresh, signOut]);

  // Re-validate periodically so suspended accounts are signed out.
  useEffect(() => {
    if (!user) return;
    const timer = window.setInterval(() => void refresh(), 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [user, refresh]);

  const signIn = useCallback(
    async (token: string, sessionUser: SessionUser) => {
      tokenStore.set(token);
      setUser(sessionUser);
      await refresh();
    },
    [refresh]
  );

  const value = useMemo(
    () => ({ user, school, settings, loading, signIn, signOut, refresh }),
    [user, school, settings, loading, signIn, signOut, refresh]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/* Role groups mirror the server's ROLES map. */
export const ROLE_GROUPS = {
  leadership: ['admin', 'super_admin', 'principal', 'deputy_principal'] as Role[],
  staff: ['admin', 'super_admin', 'principal', 'deputy_principal', 'teacher', 'accountant', 'librarian', 'nurse', 'staff'] as Role[],
  academic: ['admin', 'super_admin', 'principal', 'deputy_principal', 'teacher'] as Role[],
  finance: ['admin', 'super_admin', 'principal', 'accountant'] as Role[],
  library: ['admin', 'super_admin', 'principal', 'deputy_principal', 'librarian'] as Role[],
  welfare: ['admin', 'super_admin', 'principal', 'deputy_principal', 'teacher', 'nurse'] as Role[],
  owners: ['admin', 'super_admin', 'principal'] as Role[],
  /** Board of Management: view-only access to the whole school. */
  board: ['board'] as Role[],
};

export const can = (user: SessionUser | null, group: keyof typeof ROLE_GROUPS) =>
  Boolean(user && ROLE_GROUPS[group].includes(user.role));

export const ROLE_LABELS: Record<Role, string> = {
  platform_admin: 'Platform owner',
  admin: 'School administrator',
  super_admin: 'Super administrator',
  principal: 'Principal',
  deputy_principal: 'Deputy principal',
  teacher: 'Teacher',
  accountant: 'Bursar',
  librarian: 'Librarian',
  nurse: 'School nurse',
  staff: 'Staff',
  board: 'Board member',
  parent: 'Parent',
  student: 'Student',
};

/** Board of Management members see everything but change nothing. */
export const useReadOnly = () => useAuth().user?.role === 'board';
