import React from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useClassRealtimeSync } from '../../hooks/useRepzQueries';
import { DesktopSidebar } from './DesktopSidebar';
import { MobileBottomNav } from './MobileBottomNav';
import { getPageHeaderMeta } from './navConfig';
import { TopAppBar } from './TopAppBar';

export const AppShell: React.FC = () => {
  const location = useLocation();
  const { classProfile } = useAuth();
  const headerMeta = getPageHeaderMeta(location.pathname);

  // Mount single shared Supabase Realtime sync channel across all pages
  useClassRealtimeSync(classProfile.id);

  return (
    <div className="flex min-h-screen bg-[#F3F6FA] text-slate-900 dark:bg-[#0B111A] dark:text-slate-100">
      <DesktopSidebar />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopAppBar title={headerMeta.title} subtitle={headerMeta.subtitle} />

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-5 pb-24 sm:px-6 lg:px-8 lg:pb-8">
          <Outlet />
        </main>
      </div>

      <MobileBottomNav />
    </div>
  );
};
