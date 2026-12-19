import {
  AttendanceRecordSummary,
  ClassProfile,
  ReminderItem,
  Student,
  TimetablePeriod,
} from '../types';

export const CLASS_PROFILE: ClassProfile = {
  id: 'a0000000-0000-0000-0000-000000000001',
  classCode: 'CSE-3A',
  department: 'Computer Science & Engineering',
  semester: 'Semester 5',
  section: 'Section A',
  academicYear: '2026–2027',
  totalStudents: 0,
  classJoinCode: 'REPZ-CSE3A-26',
  representatives: [
    {
      id: 'rep-primary',
      username: 'primary.rep',
      fullName: 'Primary Representative',
      rollNumber: '—',
      email: '',
      phone: '',
      slot: 'Primary Rep',
      avatarInitials: 'PR',
      lastActive: 'Offline preview',
      isOnline: false,
    },
    {
      id: 'unassigned-corep',
      username: '',
      fullName: 'Unassigned (Awaiting Co-Rep)',
      rollNumber: '—',
      email: '',
      phone: '',
      slot: 'Co-Rep',
      avatarInitials: 'CR',
      lastActive: 'Not assigned yet',
      isOnline: false,
    },
  ],
};

// All mock and demo data arrays are clean and empty.
// Repz operates strictly on genuine database records.
export const MOCK_STUDENTS: Student[] = [];
export const MOCK_TIMETABLE: TimetablePeriod[] = [];
export const MOCK_ATTENDANCE_HISTORY: AttendanceRecordSummary[] = [];
export const MOCK_REMINDERS: ReminderItem[] = [];
