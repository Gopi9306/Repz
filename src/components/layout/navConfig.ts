import {
  Bell,
  CalendarDays,
  CheckSquare,
  History,
  LayoutDashboard,
  Settings,
  Table2,
  Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface NavItem {
  path: string;
  label: string;
  shortLabel: string;
  title: string;
  subtitle: string;
  icon: LucideIcon;
  badge?: string;
  activeMatchPaths?: string[];
}

export const NAV_ITEMS: NavItem[] = [
  {
    path: '/dashboard',
    label: 'Dashboard',
    shortLabel: 'Home',
    title: 'Class Overview',
    subtitle: 'Today’s schedule & shared rep status',
    icon: LayoutDashboard,
  },
  {
    path: '/schedule',
    label: 'Academic Schedule',
    shortLabel: 'Schedule',
    title: 'Academic Schedule',
    subtitle: 'Timetable & college calendar management',
    icon: CalendarDays,
    activeMatchPaths: ['/schedule', '/timetable', '/calendar'],
  },
  {
    path: '/attendance',
    label: 'Attendance',
    shortLabel: 'Mark',
    title: 'Mark Attendance',
    subtitle: 'Tap students to mark present or absent',
    icon: CheckSquare,
  },
  {
    path: '/students',
    label: 'Student Details',
    shortLabel: 'Students',
    title: 'Student Directory',
    subtitle: 'Class roster & individual attendance records',
    icon: Users,
  },
  {
    path: '/tracker',
    label: 'Student Tracker',
    shortLabel: 'Tracker',
    title: 'Student Tracker',
    subtitle: 'Customizable spreadsheet for class activities',
    icon: Table2,
  },
  {
    path: '/history',
    label: 'Attendance History',
    shortLabel: 'History',
    title: 'Attendance History',
    subtitle: 'Submitted period logs across both reps',
    icon: History,
  },
  {
    path: '/reminders',
    label: 'Reminders',
    shortLabel: 'Reminders',
    title: 'Rep Reminders',
    subtitle: 'Period alerts & follow-up tasks',
    icon: Bell,
  },
  {
    path: '/settings',
    label: 'Settings',
    shortLabel: 'Settings',
    title: 'Class & Rep Settings',
    subtitle: 'Co-rep pairing, theme & preferences',
    icon: Settings,
  },
];

export const PRIMARY_MOBILE_PATHS = ['/dashboard', '/attendance', '/reminders', '/history'];

export function isNavItemActive(item: NavItem, pathname: string): boolean {
  const candidates = item.activeMatchPaths || [item.path];
  return candidates.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function getPageHeaderMeta(pathname: string): { title: string; subtitle: string } {
  if (pathname.startsWith('/timetable')) {
    return {
      title: 'Timetable Setup',
      subtitle: 'Manage weekly class periods & rooms',
    };
  }
  if (pathname.startsWith('/calendar')) {
    return {
      title: 'College Calendar',
      subtitle: 'Import college calendars, verify day orders & overrides',
    };
  }
  const matched = NAV_ITEMS.find((item) => isNavItemActive(item, pathname)) ?? NAV_ITEMS[0];
  return { title: matched.title, subtitle: matched.subtitle };
}
