import React, { useEffect, useState } from 'react';
import { Download, Monitor, Share, Smartphone, Tablet, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  useEffect(() => {
    if (!showGuideModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowGuideModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showGuideModal]);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        return;
      }
      return;
    }
    setShowGuideModal(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title="Install CutFlow Studio ke PC, Laptop, Tablet, atau HP"
        className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg border border-[#242E3F] bg-[#11161F] hover:border-[#EA580C] text-xs font-medium text-[#E2E8F0] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 text-[#EA580C]" />
        <span className="sm:hidden">Install</span>
        <span className="hidden sm:inline">Install App</span>
      </button>

      {showGuideModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
          onClick={() => setShowGuideModal(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-xl border border-[#242E3F] bg-[#11161F] shadow-2xl overflow-hidden"
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#1F2735] bg-[#0E131B] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Download className="w-4 h-4 text-[#EA580C]" />
                <h2 id="pwa-install-title" className="text-sm font-semibold text-white">
                  Install CutFlow Studio
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="Tutup panduan install"
                className="p-1.5 rounded-md text-[#94A3B8] hover:text-white hover:bg-[#1D2534] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-3.5 text-xs text-[#CBD5E1] leading-relaxed">
              {isInIframe && (
                <div className="rounded-lg border border-[#854D0E] bg-[#241B08] px-3 py-2.5 text-[#FDE68A]">
                  Aplikasi sedang dibuka di dalam frame pratinjau. Buka URL aplikasi langsung di tab browser (Chrome, Edge, atau Safari) agar tombol install otomatis muncul.
                </div>
              )}

              {isIOS ? (
                <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3.5 space-y-2">
                  <div className="flex items-center gap-2 text-white font-semibold">
                    <Smartphone className="w-4 h-4 text-[#EA580C]" />
                    iPhone &amp; iPad (Safari)
                  </div>
                  <ol className="list-decimal list-inside space-y-1.5 text-[#CBD5E1]">
                    <li>
                      Ketuk tombol <strong className="text-white inline-flex items-center gap-1"><Share className="w-3 h-3" /> Bagikan (Share)</strong> di bilah Safari.
                    </li>
                    <li>
                      Gulir ke bawah lalu pilih <strong className="text-white">Tambah ke Layar Utama (Add to Home Screen)</strong>.
                    </li>
                    <li>
                      Ketuk <strong className="text-white">Tambah</strong> untuk memasang aplikasi.
                    </li>
                  </ol>
                </div>
              ) : (
                <>
                  <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3.5 space-y-1.5">
                    <div className="flex items-center gap-2 text-white font-semibold">
                      <Monitor className="w-4 h-4 text-[#38BDF8]" />
                      PC &amp; Laptop (Chrome / Edge)
                    </div>
                    <p>
                      Klik ikon <strong className="text-white">Install</strong> di sebelah kanan kolom URL browser, atau buka menu <strong className="text-white">⋮ → Cast, save, and share → Install CutFlow Studio</strong>.
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3.5 space-y-1.5">
                    <div className="flex items-center gap-2 text-white font-semibold">
                      <Tablet className="w-4 h-4 text-[#22C55E]" />
                      HP &amp; Tablet Android / iPadOS
                    </div>
                    <p>
                      Di Chrome Android, ketuk menu <strong className="text-white">⋮ → Tambahkan ke layar utama / Install app</strong>. Di iPad/iPhone Safari, ketuk <strong className="text-white">Bagikan → Tambah ke Layar Utama</strong>.
                    </p>
                  </div>
                </>
              )}
            </div>

            <div className="px-4 sm:px-5 py-3 border-t border-[#1F2735] bg-[#0E131B] flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="px-4 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                Mengerti
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
