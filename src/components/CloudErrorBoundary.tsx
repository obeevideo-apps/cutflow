import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class CloudErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): State {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Terjadi gangguan pada aplikasi.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('App ErrorBoundary caught:', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <div className="min-h-screen w-full bg-[#0B0E14] text-[#F1F5F9] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-xl border border-[#242E3F] bg-[#11161F] p-5 text-center space-y-3">
          <h1 className="text-base font-semibold text-white">Ada kendala saat memuat studio</h1>
          <p className="text-xs text-[#94A3B8] leading-relaxed">
            Perubahan lokal Anda tetap tersimpan di browser. Silakan muat ulang halaman untuk melanjutkan.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-lg bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white cursor-pointer"
          >
            Muat Ulang Halaman
          </button>
        </div>
      </div>
    );
  }
}
