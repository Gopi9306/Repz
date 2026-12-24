import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, CalendarClock, CalendarDays } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

export const AcademicSchedulePage: React.FC = () => {
  const navigate = useNavigate();

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:gap-5">
        {/* Card 1: Timetable */}
        <Card className="flex flex-col justify-between gap-4 border-slate-200/80 transition-colors hover:border-[#0878D1]/35">
          <div className="space-y-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
              <CalendarClock className="h-5.5 w-5.5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 sm:text-lg dark:text-white">
                Timetable
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-300">
                Manage semester day orders (A–F), daily period slots, subjects, faculty allocations, and Excel timetable imports.
              </p>
            </div>
          </div>

          <div className="pt-1">
            <Button
              variant="primary"
              size="md"
              onClick={() => navigate('/timetable')}
              rightIcon={<ArrowRight className="h-4 w-4" />}
              className="w-full sm:w-auto"
            >
              View
            </Button>
          </div>
        </Card>

        {/* Card 2: College Calendar */}
        <Card className="flex flex-col justify-between gap-4 border-slate-200/80 transition-colors hover:border-[#0878D1]/35">
          <div className="space-y-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
              <CalendarDays className="h-5.5 w-5.5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 sm:text-lg dark:text-white">
                College Calendar
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-300">
                Import academic year calendars, verify automatic day orders, manage declared holidays, and apply date overrides.
              </p>
            </div>
          </div>

          <div className="pt-1">
            <Button
              variant="primary"
              size="md"
              onClick={() => navigate('/calendar')}
              rightIcon={<ArrowRight className="h-4 w-4" />}
              className="w-full sm:w-auto"
            >
              View
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
};
