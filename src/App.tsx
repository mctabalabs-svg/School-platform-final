import { ReactNode, lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Capability, ROLE_GROUPS, Role, useAuth } from './lib/auth';
import { Loading } from './ui';
import { LandingPage } from './marketing/LandingPage';
import { ApplyPage, LoginPage, SignupPage } from './marketing/AuthPages';
import { AcceptInvitePage, ForgotPasswordPage, PrivacyPage, TermsPage } from './marketing/AccountPages';
import { AppShell } from './app/AppShell';

// Workspace pages are split into their own chunks so the marketing site stays fast.
const Dashboard = lazy(() => import('./app/pages/Dashboard'));
const Students = lazy(() => import('./app/pages/Students'));
const StudentProfile = lazy(() => import('./app/pages/StudentProfile'));
const Admissions = lazy(() => import('./app/pages/People').then((m) => ({ default: m.Admissions })));
const Guardians = lazy(() => import('./app/pages/People').then((m) => ({ default: m.Guardians })));
const Staff = lazy(() => import('./app/pages/People').then((m) => ({ default: m.Staff })));
const StaffProfile = lazy(() => import('./app/pages/People').then((m) => ({ default: m.StaffProfile })));
const Classes = lazy(() => import('./app/pages/Academics').then((m) => ({ default: m.Classes })));
const ClassDetail = lazy(() => import('./app/pages/Academics').then((m) => ({ default: m.ClassDetail })));
const Timetable = lazy(() => import('./app/pages/Academics').then((m) => ({ default: m.Timetable })));
const Attendance = lazy(() => import('./app/pages/Attendance'));
const Gradebook = lazy(() => import('./app/pages/Gradebook'));
const Reports = lazy(() => import('./app/pages/Reports'));
const Finance = lazy(() => import('./app/pages/Finance'));
const Receipt = lazy(() => import('./app/pages/Finance').then((m) => ({ default: m.ReceiptPage })));
const Statement = lazy(() => import('./app/pages/Finance').then((m) => ({ default: m.StatementPage })));
const Fees = lazy(() => import('./app/pages/Portal').then((m) => ({ default: m.Fees })));
const Homework = lazy(() => import('./app/pages/Portal').then((m) => ({ default: m.Homework })));
const Announcements = lazy(() => import('./app/pages/Community').then((m) => ({ default: m.Announcements })));
const Messages = lazy(() => import('./app/pages/Community').then((m) => ({ default: m.Messages })));
const Calendar = lazy(() => import('./app/pages/Community').then((m) => ({ default: m.Calendar })));
const Library = lazy(() => import('./app/pages/Operations').then((m) => ({ default: m.Library })));
const Transport = lazy(() => import('./app/pages/Operations').then((m) => ({ default: m.Transport })));
const Welfare = lazy(() => import('./app/pages/Operations').then((m) => ({ default: m.Welfare })));
const Settings = lazy(() => import('./app/pages/Settings'));
const SchoolProfile = lazy(() => import('./app/pages/SchoolProfile'));
const Departments = lazy(() => import('./app/pages/Departments'));
const Account = lazy(() => import('./app/pages/Settings').then((m) => ({ default: m.Account })));
const PlatformConsole = lazy(() => import('./platform/PlatformConsole'));

const portal: Role[] = ['parent', 'student'];
const board: Role[] = ['board'];

function RequireAuth({ children, roles, caps, platform = false }: { children: ReactNode; roles?: Role[]; caps?: Capability[]; platform?: boolean }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading label="Opening your workspace…" className="min-h-screen" />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (platform !== (user.role === 'platform_admin')) return <Navigate to={user.role === 'platform_admin' ? '/platform' : '/app'} replace />;
  if (roles && !roles.includes(user.role) && !caps?.some((c) => user.capabilities?.includes(c))) return <Navigate to="/app" replace />;
  return <>{children}</>;
}

function Workspace({ children, roles, caps }: { children: ReactNode; roles?: Role[]; caps?: Capability[] }) {
  return (
    <RequireAuth roles={roles} caps={caps}>
      <AppShell>
        <Suspense fallback={<Loading />}>{children}</Suspense>
      </AppShell>
    </RequireAuth>
  );
}

export default function App() {
  const g = ROLE_GROUPS;
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route path="/apply/:slug" element={<ApplyPage />} />
      <Route path="/invite/:token" element={<AcceptInvitePage mode="invite" />} />
      <Route path="/reset/:token" element={<AcceptInvitePage mode="reset" />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />

      <Route
        path="/platform"
        element={
          <RequireAuth platform>
            <Suspense fallback={<Loading className="min-h-screen" />}>
              <PlatformConsole />
            </Suspense>
          </RequireAuth>
        }
      />

      <Route path="/app" element={<Workspace><Dashboard /></Workspace>} />
      <Route path="/app/school" element={<Workspace roles={[...g.leadership, 'accountant', ...board]}><SchoolProfile /></Workspace>} />
      <Route path="/app/students" element={<Workspace roles={[...g.staff, ...board, 'parent']}><Students /></Workspace>} />
      <Route path="/app/students/:id" element={<Workspace><StudentProfile /></Workspace>} />
      <Route path="/app/admissions" element={<Workspace roles={g.leadership} caps={['admissions']}><Admissions /></Workspace>} />
      <Route path="/app/departments" element={<Workspace roles={[...g.staff, ...board]}><Departments /></Workspace>} />
      <Route path="/app/guardians" element={<Workspace roles={g.staff}><Guardians /></Workspace>} />
      <Route path="/app/staff" element={<Workspace roles={[...g.staff, ...board]}><Staff /></Workspace>} />
      <Route path="/app/staff/:id" element={<Workspace roles={[...g.staff, ...board]}><StaffProfile /></Workspace>} />
      <Route path="/app/classes" element={<Workspace roles={[...g.academic, ...board]}><Classes /></Workspace>} />
      <Route path="/app/classes/:id" element={<Workspace roles={[...g.staff, ...board]}><ClassDetail /></Workspace>} />
      <Route path="/app/timetable" element={<Workspace><Timetable /></Workspace>} />
      <Route path="/app/attendance" element={<Workspace roles={[...g.academic, ...board]}><Attendance /></Workspace>} />
      <Route path="/app/gradebook" element={<Workspace roles={g.academic}><Gradebook /></Workspace>} />
      <Route path="/app/reports" element={<Workspace roles={[...g.academic, ...board, ...portal]}><Reports /></Workspace>} />
      <Route path="/app/finance" element={<Workspace roles={[...g.finance, ...board]}><Finance /></Workspace>} />
      <Route path="/app/receipts/:id" element={<Workspace><Receipt /></Workspace>} />
      <Route path="/app/statements/:id" element={<Workspace><Statement /></Workspace>} />
      <Route path="/app/fees" element={<Workspace roles={portal}><Fees /></Workspace>} />
      <Route path="/app/homework" element={<Workspace roles={portal}><Homework /></Workspace>} />
      <Route path="/app/announcements" element={<Workspace><Announcements /></Workspace>} />
      <Route path="/app/messages" element={<Workspace roles={[...g.leadership, 'accountant']}><Messages /></Workspace>} />
      <Route path="/app/calendar" element={<Workspace><Calendar /></Workspace>} />
      <Route path="/app/library" element={<Workspace roles={g.library}><Library /></Workspace>} />
      <Route path="/app/transport" element={<Workspace roles={g.staff}><Transport /></Workspace>} />
      <Route path="/app/welfare" element={<Workspace roles={g.welfare} caps={['discipline', 'welfare']}><Welfare /></Workspace>} />
      <Route path="/app/settings" element={<Workspace roles={g.owners}><Settings /></Workspace>} />
      <Route path="/app/account" element={<Workspace><Account /></Workspace>} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-paper p-6 text-center">
      <p className="font-display text-6xl font-semibold text-brand-800">404</p>
      <h1 className="mt-3 text-lg font-semibold text-ink">This page doesn’t exist.</h1>
      <a href="/" className="mt-6 text-sm font-semibold text-brand-700">
        Go home
      </a>
    </div>
  );
}
