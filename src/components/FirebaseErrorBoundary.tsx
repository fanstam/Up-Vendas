import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class FirebaseErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let message = error.message || 'Erro inesperado na aplicação.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string; path?: string };
      if (parsed && typeof parsed.error === 'string') {
        message = parsed.error.includes('Missing or insufficient permissions')
          ? `Permissão insuficiente no Firestore (${parsed.operationType || 'operação'} em ${parsed.path || 'recurso'}).`
          : parsed.error;
      }
    } catch {
      // Non-JSON error message
    }
    return { hasError: true, message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#F8FAFC] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100">
          <div className="max-w-md w-full p-6 rounded-xl border border-red-300 dark:border-red-900/50 bg-white dark:bg-slate-900 space-y-4 shadow-sm">
            <h2 className="font-display text-lg font-extrabold text-red-700 dark:text-red-400">
              Erro de Permissão ou Conexão
            </h2>
            <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-300 leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white text-xs sm:text-sm font-bold cursor-pointer"
            >
              Tentar novamente
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
