import {
  Bell,
  Building2,
  BookOpen,
  Bus,
  CalendarDays,
  CalendarRange,
  ClipboardCheck,
  FileSpreadsheet,
  GraduationCap,
  HeartPulse,
  Home,
  LucideIcon,
  MessageSquare,
  Network,
  NotebookPen,
  School,
  Settings,
  UserPlus,
  Users,
  UsersRound,
  Wallet,
} from 'lucide-react';
import { Capability, ROLE_GROUPS, Role } from '../lib/auth';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  roles: Role[];
  /** Responsibilities that also show this item (e.g. secretary → Admissions). */
  caps?: Capability[];
  /** Label override per role, e.g. "My children" for parents. */
  labelFor?: Partial<Record<Role, string>>;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

const portal: Role[] = ['parent', 'student'];
const board: Role[] = ['board'];
const everyone: Role[] = [...ROLE_GROUPS.staff, ...board, ...portal];

export const NAV: NavGroup[] = [
  {
    label: '',
    items: [
      { to: '/app', label: 'Dashboard', icon: Home, roles: everyone },
      { to: '/app/school', label: 'School profile', icon: Building2, roles: [...ROLE_GROUPS.leadership, 'accountant', ...board] },
    ],
  },
  {
    label: 'People',
    items: [
      { to: '/app/students', label: 'Students', icon: GraduationCap, roles: [...ROLE_GROUPS.staff, ...board, 'parent'], labelFor: { parent: 'My children' } },
      { to: '/app/admissions', label: 'Admissions', icon: UserPlus, roles: ROLE_GROUPS.leadership, caps: ['admissions'] },
      { to: '/app/guardians', label: 'Parents & guardians', icon: UsersRound, roles: ROLE_GROUPS.staff },
      { to: '/app/staff', label: 'Staff', icon: Users, roles: [...ROLE_GROUPS.staff, ...board] },
      { to: '/app/departments', label: 'Departments & roles', icon: Network, roles: [...ROLE_GROUPS.staff, ...board] },
    ],
  },
  {
    label: 'Academics',
    items: [
      { to: '/app/classes', label: 'Classes & subjects', icon: School, roles: [...ROLE_GROUPS.academic, ...board], labelFor: { teacher: 'My classes' } },
      { to: '/app/timetable', label: 'Timetable', icon: CalendarRange, roles: everyone },
      { to: '/app/attendance', label: 'Attendance', icon: ClipboardCheck, roles: [...ROLE_GROUPS.academic, ...board] },
      { to: '/app/gradebook', label: 'Gradebook', icon: NotebookPen, roles: ROLE_GROUPS.academic },
      { to: '/app/homework', label: 'Homework', icon: NotebookPen, roles: portal },
      { to: '/app/reports', label: 'Report cards', icon: FileSpreadsheet, roles: [...ROLE_GROUPS.academic, ...board, ...portal] },
    ],
  },
  {
    label: 'Finance',
    items: [
      { to: '/app/finance', label: 'Fees & finance', icon: Wallet, roles: [...ROLE_GROUPS.finance, ...board] },
      { to: '/app/fees', label: 'Fees & payments', icon: Wallet, roles: portal },
    ],
  },
  {
    label: 'School life',
    items: [
      { to: '/app/announcements', label: 'Announcements', icon: Bell, roles: everyone },
      { to: '/app/messages', label: 'SMS & email', icon: MessageSquare, roles: [...ROLE_GROUPS.leadership, 'accountant'] },
      { to: '/app/calendar', label: 'Calendar', icon: CalendarDays, roles: everyone },
      { to: '/app/library', label: 'Library', icon: BookOpen, roles: ROLE_GROUPS.library },
      { to: '/app/transport', label: 'Transport & boarding', icon: Bus, roles: ROLE_GROUPS.staff },
      { to: '/app/welfare', label: 'Discipline & health', icon: HeartPulse, roles: ROLE_GROUPS.welfare, caps: ['discipline', 'welfare'] },
    ],
  },
  {
    label: 'Administration',
    items: [{ to: '/app/settings', label: 'Settings', icon: Settings, roles: ROLE_GROUPS.owners }],
  },
];

export function navFor(role: Role, caps: Capability[] = []): NavGroup[] {
  return NAV.map((group) => ({
    ...group,
    items: group.items.filter((i) => i.roles.includes(role) || Boolean(i.caps?.some((c) => caps.includes(c)))).map((i) => ({ ...i, label: i.labelFor?.[role] || i.label })),
  })).filter((g) => g.items.length);
}
