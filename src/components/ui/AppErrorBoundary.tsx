import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { RepzLogo } from './RepzLogo';

interface AppErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred while loading this view.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Repz Application ErrorBoundary:', error, info);
  }

  handleReload = (): void => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isChunkError =
      /dynamically imported module|loading chunk|failed to fetch/i.test(
        this.state.message
      );

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F3F6FA] px-4 py-8 text-slate-900 dark:bg-[#0B111A] dark:text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-lg dark:border-slate-800 dark:bg-[#111B27]">
          <div className="mx-auto flex justify-center">
            <RepzLogo variant="splash" alt="Repz Official Logo" />
          </div>
          <div className="mx-auto mt-4 flex h-11 w-11 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h1 className="mt-3 font-display text-lg font-bold">
            {isChunkError ? 'App Update or Connection Needed' : 'Something went wrong'}
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {isChunkError
              ? 'A newer version of Repz was deployed or your network connection dropped. Reload to restore the latest view.'
              : this.state.message}
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            className="mt-5 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#0878D1] px-4 text-xs font-bold text-white transition-colors hover:bg-[#005A9E] cursor-pointer"
          >
            <RefreshCw className="h-4 w-4" />
            Reload Repz
          </button>
        </div>
      </div>
    );
  }
}
