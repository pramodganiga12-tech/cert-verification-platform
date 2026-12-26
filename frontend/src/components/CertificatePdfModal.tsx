import React, { useEffect, useRef, useState } from 'react';
import { X, Printer, Download, Award, Loader2, AlertCircle, FileCheck2, ExternalLink } from 'lucide-react';
import { CertificateRecordUI } from '../services/adminApi';

interface CertificatePdfModalProps {
  certificate: CertificateRecordUI | null;
  isOpen: boolean;
  onClose: () => void;
}

export const CertificatePdfModal: React.FC<CertificatePdfModalProps> = ({ certificate, isOpen, onClose }) => {
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [pdfSha256, setPdfSha256] = useState<string | null>(null);
  const [pdfSizeKb, setPdfSizeKb] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!isOpen || !certificate?.id) {
      return;
    }

    let active = true;
    let createdUrl: string | null = null;

    setIsLoading(true);
    setErrorMsg(null);
    setPdfBlobUrl(null);
    setPdfSha256(null);
    setPdfSizeKb(null);

    const previewEndpoint = `/api/certificates/${encodeURIComponent(certificate.id)}/preview-pdf`;

    fetch(previewEndpoint, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) {
          let message = `Failed to load certificate PDF (HTTP ${res.status})`;
          try {
            const payload = await res.json();
            if (payload?.message) message = payload.message;
          } catch {
            // Keep default HTTP status message
          }
          throw new Error(message);
        }

        const headerHash = res.headers.get('X-PDF-SHA256');
        const blob = await res.blob();
        if (blob.type && blob.type !== 'application/pdf') {
          throw new Error('Server returned an unexpected non-PDF response');
        }

        let computedHash = headerHash;
        if (!computedHash) {
          const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
          computedHash = Array.from(new Uint8Array(digest))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
        }

        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setPdfBlobUrl(createdUrl);
        setPdfSha256(computedHash);
        setPdfSizeKb(Number((blob.size / 1024).toFixed(1)));
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        const message = err instanceof Error ? err.message : 'Unable to generate PDF preview';
        setErrorMsg(message);
        setIsLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [isOpen, certificate?.id]);

  if (!isOpen || !certificate) return null;

  const handleDownloadExactPdf = () => {
    if (!pdfBlobUrl) return;
    const link = document.createElement('a');
    link.href = pdfBlobUrl;
    link.download = `${certificate.certificate_number}.pdf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrintPdf = () => {
    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.focus();
      iframeRef.current.contentWindow.print();
    } else if (pdfBlobUrl) {
      window.open(pdfBlobUrl, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#05070d]/80 backdrop-blur-xl animate-in fade-in duration-200 overflow-y-auto">
      <div className="w-full max-w-6xl bg-glass-elevated border border-glass-light rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 relative font-sans my-4">
        {/* Action Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-gradient-to-tr from-cyan-500 via-sky-500 to-violet-600 rounded-xl text-white shadow-lg shadow-cyan-500/20">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-50">
                Official Certificate PDF Preview (A4 Landscape)
              </h3>
              <p className="text-xs text-slate-400 font-mono">
                {certificate.certificate_number} • Preview matches downloaded file byte-for-byte
              </p>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2">
            {pdfBlobUrl && (
              <>
                <button
                  type="button"
                  onClick={handlePrintPdf}
                  className="px-3.5 py-2 btn-glass text-slate-200 text-xs font-semibold rounded-xl flex items-center space-x-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
                <a
                  href={pdfBlobUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 btn-glass text-slate-200 text-xs font-semibold rounded-xl flex items-center space-x-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Tab</span>
                </a>
                <button
                  type="button"
                  onClick={handleDownloadExactPdf}
                  className="px-4 py-2 btn-futuristic text-xs rounded-xl flex items-center space-x-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download PDF</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded-xl"
              aria-label="Close preview"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Exact PDF Viewport */}
        <div className="w-full rounded-2xl border border-slate-800 bg-slate-950/90 overflow-hidden">
          {isLoading && (
            <div className="h-[68vh] flex flex-col items-center justify-center space-y-3 text-slate-300">
              <Loader2 className="w-8 h-8 animate-spin text-cyan-400" />
              <p className="text-xs font-mono">Rendering finalized A4 landscape PDF certificate...</p>
            </div>
          )}

          {errorMsg && !isLoading && (
            <div className="h-[40vh] flex flex-col items-center justify-center space-y-3 p-6 text-center">
              <AlertCircle className="w-9 h-9 text-rose-400" />
              <p className="text-sm font-semibold text-rose-300">PDF Preview Unavailable</p>
              <p className="text-xs text-slate-400 max-w-md font-mono">{errorMsg}</p>
            </div>
          )}

          {pdfBlobUrl && !isLoading && !errorMsg && (
            <iframe
              ref={iframeRef}
              src={`${pdfBlobUrl}#view=Fit`}
              title={`Certificate PDF ${certificate.certificate_number}`}
              className="w-full h-[68vh] bg-slate-900 border-0"
            />
          )}
        </div>

        {/* Verified Artifact Metadata Footer */}
        <div className="p-3.5 bg-slate-900/90 rounded-2xl border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] font-mono">
          <div className="flex items-center space-x-2 text-emerald-400 min-w-0">
            <FileCheck2 className="w-4 h-4 shrink-0" />
            <span className="truncate">
              PDF SHA-256: <strong className="text-slate-200">{pdfSha256 || 'Pending'}</strong>
            </span>
          </div>
          <div className="text-slate-400 shrink-0">
            {pdfSizeKb !== null ? `${pdfSizeKb} KB • A4 Landscape (297 × 210 mm)` : 'A4 Landscape (297 × 210 mm)'}
          </div>
        </div>
      </div>
    </div>
  );
};
