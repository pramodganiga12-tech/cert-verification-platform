import React, { useState } from 'react';
import { VerifierLayout } from '../components/VerifierLayout';
import { VerificationInputCard } from '../components/VerificationInputCard';
import { VerificationResultCard } from '../components/VerificationResultCard';
import { AuditTrailAccordion } from '../components/AuditTrailAccordion';
import { CertificateCard3D } from '../components/3d/CertificateCard3D';
import { VerificationReport } from '../types/verification';
import { FileSearch, Sparkles, Cpu, Layers } from 'lucide-react';

export const VerifierSearchPage: React.FC = () => {
  const [report, setReport] = useState<VerificationReport | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleStart = () => {
    setIsLoading(true);
    setErrorMsg(null);
    setReport(null);
  };

  const handleComplete = (rep: VerificationReport) => {
    setReport(rep);
    setIsLoading(false);

    try {
      const existing = JSON.parse(localStorage.getItem('cert_verifier_history') || '[]');
      const certId = rep.certificateId || rep.certificateNumber || 'CERT-2026-UNKNOWN';
      const newEntry = {
        id: `audit-${Date.now()}`,
        certificateId: certId,
        studentName: rep.studentDetails?.studentName || 'Student',
        institutionName: rep.issuerDetails?.institutionName || 'Institution',
        status: rep.finalStatus,
        timestamp: new Date().toISOString(),
        txHash: rep.onChainTxHash || '0x...',
        canonicalHash: rep.canonicalHash || '...',
      };
      const updated = [newEntry, ...existing.filter((item: any) => item.certificateId !== certId)].slice(0, 50);
      localStorage.setItem('cert_verifier_history', JSON.stringify(updated));
    } catch {
      // Ignore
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
    <VerifierLayout activeTab="verify">
      <div className="space-y-8 max-w-6xl mx-auto font-sans">
        {/* Header */}
        <div className="p-6 bg-glass-card border border-emerald-500/30 rounded-3xl backdrop-blur-xl shadow-xl flex items-center justify-between">
          <div className="space-y-1">
            <div className="inline-flex items-center space-x-2 px-3 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 text-[11px] font-mono-custom font-semibold border border-emerald-500/20">
              <FileSearch className="w-3.5 h-3.5" />
              <span>Verifier Portal &bull; ID & File Cryptographic Engine</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-heading font-extrabold text-white">
              ID / File / Hash Verification
            </h1>
            <p className="text-xs text-slate-400 font-mono-custom">
              Submit certificate numbers, raw SHA-256 hashes, JSON credential trees, or PDF documents to inspect authenticity.
            </p>
          </div>

          {report && (
            <button
              onClick={handleReset}
              className="px-3.5 py-1.5 bg-glass hover:bg-white/10 text-xs font-mono-custom text-slate-300 rounded-xl border border-glass transition-colors shrink-0"
            >
              Verify Another
            </button>
          )}
        </div>

        {errorMsg && (
          <div className="p-4 bg-rose-500/10 border border-rose-500/30 rounded-2xl text-rose-300 text-xs font-mono-custom">
            {errorMsg}
          </div>
        )}

        {/* Verification Card */}
        <VerificationInputCard
          onVerificationStart={handleStart}
          onVerificationComplete={handleComplete}
          onError={handleError}
          isLoading={isLoading}
        />

        {/* Results */}
        {report && (
          <div className="space-y-8 animate-fadeIn pt-4">
            <VerificationResultCard report={report} onReset={handleReset} />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
              <CertificateCard3D isScanning={isLoading} />
              <div className="space-y-4">
                <h3 className="text-sm font-heading font-bold text-white">Cryptographic Verification Stages</h3>
                <AuditTrailAccordion steps={report.steps} />
              </div>
            </div>
          </div>
        )}
      </div>
    </VerifierLayout>
  );
};
