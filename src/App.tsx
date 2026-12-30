import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { queryClient } from './lib/queryClient';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RepzLogo } from './components/ui/RepzLogo';
import { isPersistedSessionExpiredNow } from './utils/sessionWindow';
import { ThemeProvider } from './context/ThemeContext';
import { AppErrorBoundary } from './components/ui/AppErrorBoundary';
import { PwaStatusBar } from './components/ui/PwaStatusBar';
import { AppShell } from './components/layout/AppShell';
import { AttendancePage } from './pages/AttendancePage';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';

// Lazy-load secondary & heavy-dependency routes (PDF.js, Tesseract OCR, XLSX)
// so initial navigation to Dashboard and Attendance stays instant.
const AcademicSchedulePage = lazy(() =>
  import('./pages/AcademicSchedulePage').then((m) => ({ default: m.AcademicSchedulePage }))
);
const TimetableSetupPage = lazy(() =>
  import('./pages/TimetableSetupPage').then((m) => ({ default: m.TimetableSetupPage }))
);
const AcademicCalendarPage = lazy(() =>
  import('./pages/AcademicCalendarPage').then((m) => ({ default: m.AcademicCalendarPage }))
);
const StudentDetailsPage = lazy(() =>
  import('./pages/StudentDetailsPage').then((m) => ({ default: m.StudentDetailsPage }))
);
const StudentTrackerPage = lazy(() =>
  import('./pages/StudentTrackerPage').then((m) => ({ default: m.StudentTrackerPage }))
);
const AttendanceHistoryPage = lazy(() =>
  import('./pages/AttendanceHistoryPage').then((m) => ({ default: m.AttendanceHistoryPage }))
);
const RemindersPage = lazy(() =>
  import('./pages/RemindersPage').then((m) => ({ default: m.RemindersPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const AdminDashboardPage = lazy(() =>
  import('./pages/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage }))
);

const RouteContentFallback: React.FC = () => (
  <div className="space-y-4 py-2">
    <div className="h-24 animate-pulse rounded-2xl border border-slate-200/70 bg-white/80 dark:border-slate-800 dark:bg-[#111B27]" />
    <div className="h-48 animate-pulse rounded-2xl border border-slate-200/70 bg-white/80 dark:border-slate-800 dark:bg-[#111B27]" />
  </div>
);

const RepProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isRepAuthenticated, isAdminAuthenticated, isLoading, checkSessionExpiry } = useAuth();
  const location = useLocation();
  const sessionExpired = isRepAuthenticated && isPersistedSessionExpiredNow();

  useEffect(() => {
    if (isRepAuthenticated) {
      checkSessionExpiry();
    }
  }, [location.pathname, isRepAuthenticated, checkSessionExpiry]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F3F6FA] dark:bg-[#0B111A]">
        <div className="flex flex-col items-center gap-3">
          <RepzLogo variant="splash" alt="Repz Official Logo" />
          <Loader2 className="h-6 w-6 animate-spin text-[#0878D1]" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
            Verifying representative credentials...
          </p>
        </div>
      </div>
    );
  }

  if (isAdminAuthenticated) {
    return <Navigate to="/admin" replace />;
  }

  if (!isRepAuthenticated || sessionExpired) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

const AdminProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAdminAuthenticated, isRepAuthenticated, isLoading, checkSessionExpiry } = useAuth();
  const location = useLocation();
  const sessionExpired = isAdminAuthenticated && isPersistedSessionExpiredNow();

  useEffect(() => {
    if (isAdminAuthenticated) {
      checkSessionExpiry();
    }
  }, [location.pathname, isAdminAuthenticated, checkSessionExpiry]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F3F6FA] dark:bg-[#0B111A]">
        <div className="flex flex-col items-center gap-3">
          <RepzLogo variant="splash" alt="Repz Official Logo" />
          <Loader2 className="h-6 w-6 animate-spin text-[#0878D1]" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
            Verifying administrator credentials...
          </p>
        </div>
      </div>
    );
  }

  if (isRepAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  if (!isAdminAuthenticated || sessionExpired) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

const PublicLoginRoute: React.FC = () => {
  const { isRepAuthenticated, isAdminAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F3F6FA] dark:bg-[#0B111A]">
        <div className="flex flex-col items-center gap-3">
          <RepzLogo variant="splash" alt="Repz Official Logo" />
          <Loader2 className="h-6 w-6 animate-spin text-[#0878D1]" />
        </div>
      </div>
    );
  }

  if (isAdminAuthenticated) {
    return <Navigate to="/admin" replace />;
  }

  if (isRepAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  return <LoginPage />;
};

export function App() {
  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <AuthProvider>
            <PwaStatusBar />
            <BrowserRouter>
            <Routes>
              <Route path="/login" element={<PublicLoginRoute />} />
              <Route
                path="/admin"
                element={
                  <AdminProtectedRoute>
                    <Suspense fallback={<RouteContentFallback />}>
                      <AdminDashboardPage />
                    </Suspense>
                  </AdminProtectedRoute>
                }
              />
              <Route
                element={
                  <RepProtectedRoute>
                    <AppShell />
                  </RepProtectedRoute>
                }
              >
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/attendance" element={<AttendancePage />} />
                <Route
                  path="/schedule"
                  element={
                    <Suspense fallback={<RouteContentFallback />}>
                      <AcademicSchedulePage />
                    </Suspense>
                  }
                />
                <Route
                  path="/timetable"
                  element={
                    <Suspense fallback={<RouteContentFallback />}>
                      <TimetableSetupPage />
                    </Suspense>
                  }
                />
                <Route
                  path="/calendar"
                  element={
                    <Suspense fallback={<RouteContentFallback />}>
                      <AcademicCalendarPage />
                    </Suspense>
                  }
                />
                <Route
                  path="/students"
                  element={
                    <Suspense fallback={<RouteContentFallback />}>
                      <StudentDetailsPage />
                    </Suspense>
                  }
                />
                <Route
                  path="/tracker"
                  element={
                    <Suspense fallback={<RouteContentFallback />}>
                      <StudentTrackerPage />
                    </Suspense>
                  }
                />
                <Route
                  path="/history"
                  element={
                    <Suspense fallback={<RouteContentFallback />}>
                      <AttendanceHistoryPage />
                    </Suspense>
                  }
                />
                <Route
                  path="/reminders"
                  element={
                    <Suspense fallback={<RouteContentFallback />}>
                      <RemindersPage />
                    </Suspense>
                  }
                />
                <Route
                  path="/settings"
                  element={
                    <Suspense fallback={<RouteContentFallback />}>
                      <SettingsPage />
                    </Suspense>
                  }
                />
              </Route>
              <Route path="*" element={<Navigate to="/login" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
    </AppErrorBoundary>
  );
}

export default App;
