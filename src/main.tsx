import React, { Component, ErrorInfo, ReactNode } from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './index.css';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    error: null,
    errorInfo: null,
  };

  public static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[AllyDeck Uncaught React Error]', error, errorInfo);
    this.setState({ errorInfo });
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="h-screen w-screen bg-[#07080a] text-white flex flex-col items-center justify-center p-8 space-y-4 select-none">
          <div className="w-16 h-16 rounded-2xl bg-red-500/20 border border-red-500/30 flex items-center justify-center text-red-400 text-2xl font-bold">
            !
          </div>
          <h1 className="text-xl font-bold">AllyDeck Encountered an Error</h1>
          <div className="text-xs text-white/80 max-w-2xl w-full text-left font-mono bg-white/5 p-4 rounded-xl border border-white/10 overflow-auto max-h-60 space-y-2">
            <div className="font-bold text-red-300">{this.state.error?.name}: {this.state.error?.message}</div>
            {this.state.error?.stack && (
              <pre className="text-[11px] text-white/60 whitespace-pre-wrap">{this.state.error.stack}</pre>
            )}
            {this.state.errorInfo?.componentStack && (
              <pre className="text-[10px] text-white/40 whitespace-pre-wrap border-t border-white/10 pt-2">{this.state.errorInfo.componentStack}</pre>
            )}
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                window.location.reload();
              }}
              className="console-btn-primary py-2 px-6 text-xs font-bold uppercase tracking-wider"
            >
              Restart Launcher
            </button>
            <button
              onClick={() => {
                localStorage.clear();
                window.location.reload();
              }}
              className="console-btn-secondary py-2 px-6 text-xs font-semibold"
            >
              Clear Cache & Reset
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
