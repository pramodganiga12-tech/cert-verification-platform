import React, { useState } from 'react';
import { VerifierLayout } from '../components/VerifierLayout';
import { QrScannerPanel } from '../components/QrScannerPanel';
import { VerificationResultCard } from '../components/VerificationResultCard';
import { AuditTrailAccordion } from '../components/AuditTrailAccordion';
import { VerificationReport } from '../types/verification';
import { QrCode, AlertCircle, X } from 'lucide-react';

interface VerifierHistoryEntry {
  id: string;
  certificateId: string;
  studentName: string;
  institutionName: string;
  status: string;
  timestamp: string;
  txHash: string;
  canonicalHash: string;
}

export const VerifierQRScannerPage: React.FC = () => {
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [report, setReport] = useState<VerificationReport | null>(null);

  const handleStart = () => {
    setIsLoading(true);
    setErrorMsg(null);
    setReport(null);
  };

  const handleComplete = (rep: VerificationReport) => {
    setReport(rep);
    setIsLoading(false);

    try {
      const existingRaw = localStorage.getItem('cert_verifier_history');
      let existing: VerifierHistoryEntry[] = [];
      if (existingRaw) {
        try {
          const parsed: unknown = JSON.parse(existingRaw);
          if (Array.isArray(parsed)) existing = parsed as VerifierHistoryEntry[];
        } catch {
          existing = [];
        }
      }
      const certId = rep.certificateNumber || rep.certificateId || 'UNKNOWN';
      const newEntry: VerifierHistoryEntry = {
        id: `audit-${Date.now()}`,
        certificateId: certId,
        studentName: rep.studentDetails?.studentName || 'Unknown',
        institutionName: rep.issuerDetails?.institutionName || 'Unknown',
        status: rep.finalStatus,
        timestamp: new Date().toISOString(),
        txHash: rep.onChainTxHash || '',
        canonicalHash: rep.canonicalHash || '',
      };
      const updated = [newEntry, ...existing.filter((item) => item.certificateId !== certId)].slice(0, 50);
      localStorage.setItem('cert_verifier_history', JSON.stringify(updated));
    } catch {
      // Ignore storage quota or private-mode errors
    }
  };

  const handleError = (msg: string) => {
    setErrorMsg(msg);
    setIsLoading(false);
  };

  const handleReset = () => {
    setReport(null);
    setErrorMsg(null);
    setIsLoading(false);
  };

  return (
    <VerifierLayout activeTab="qr">
      <div className="space-y-8 max-w-5xl mx-auto font-sans">
        {/* Header */}
        <div className="p-6 bg-glass-card border border-emerald-500/30 rounded-3xl backdrop-blur-xl shadow-xl flex items-center justify-between">
          <div className="space-y-1">
            <div className="inline-flex items-center space-x-2 px-3 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 text-[11px] font-mono-custom font-semibold border border-emerald-500/20">
              <QrCode className="w-3.5 h-3.5" />
              <span>Verifier Portal &bull; QR Optical Verification</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-heading font-extrabold text-white">
              QR Code Scanner Engine
            </h1>
            <p className="text-xs text-slate-400 font-mono-custom">
              Scan live camera feeds, upload QR images, extract QR codes from PDFs, or verify tokens manually.
            </p>
          </div>
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <div className="p-4 bg-rose-500/10 border border-rose-500/30 rounded-2xl flex items-center justify-between text-rose-300 text-xs font-mono-custom">
            <div className="flex items-center space-x-3">
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="p-1 hover:bg-rose-500/20 rounded-lg text-rose-400"
              aria-label="Dismiss error"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Shared Scanner Component */}
        <div className="p-6 bg-glass-card border border-glass rounded-3xl shadow-2xl">
          <QrScannerPanel
            onVerificationStart={handleStart}
            onVerificationComplete={handleComplete}
            onError={handleError}
            isLoading={isLoading}
          />
        </div>

        {/* Verification Result */}
        {report && (
          <div className="space-y-6 animate-fadeIn pt-2">
            <VerificationResultCard report={report} onReset={handleReset} />
            <div className="p-6 bg-glass-card border border-glass rounded-3xl">
              <h3 className="text-sm font-heading font-bold text-white mb-4">Verification Proof Stages</h3>
              <AuditTrailAccordion steps={report.steps} />
            </div>
          </div>
        )}
      </div>
    </VerifierLayout>
  );
};
