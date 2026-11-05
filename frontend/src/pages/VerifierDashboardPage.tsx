import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { VerifierLayout } from '../components/VerifierLayout';
import { VerificationInputCard } from '../components/VerificationInputCard';
import { VerificationResultCard } from '../components/VerificationResultCard';
import { AuditTrailAccordion } from '../components/AuditTrailAccordion';
import { CertificateCard3D } from '../components/3d/CertificateCard3D';
import { VerificationReport } from '../types/verification';
import {
  CheckCircle2,
  QrCode,
  FileSearch,
  History,
  ShieldCheck,
  AlertTriangle,
  Clock,
  Sparkles,
  ArrowRight,
  Download,
  Activity,
  Layers,
  Cpu,
} from 'lucide-react';

export const VerifierDashboardPage: React.FC = () => {
  const [report, setReport] = useState<VerificationReport | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [historyCount, setHistoryCount] = useState<number>(0);

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('cert_verifier_history') || '[]');
      setHistoryCount(stored.length);
    } catch {
      setHistoryCount(0);
    }
  }, []);

  const handleStart = () => {
    setIsLoading(true);
    setErrorMsg(null);
    setReport(null);
  };

  const handleComplete = (rep: VerificationReport) => {
    setReport(rep);
    setIsLoading(false);

    // Save to Verifier History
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
      setHistoryCount(updated.length);
    } catch {
      // Ignore storage errors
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
    <VerifierLayout activeTab="dashboard">
      <div className="space-y-8 max-w-7xl mx-auto">
        {/* Top Header Banner */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 p-6 bg-glass-card border border-emerald-500/30 rounded-3xl backdrop-blur-xl shadow-xl relative overflow-hidden">
          <div className="space-y-1 relative z-10">
            <div className="inline-flex items-center space-x-2 px-3 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 text-[11px] font-mono-custom font-semibold border border-emerald-500/20">
              <Cpu className="w-3.5 h-3.5" />
              <span>Independent Verification Suite • Node Connected</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-heading font-extrabold text-white tracking-tight">
              Verifier Command Center
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 font-mono-custom">
              Execute live cryptographic queries against the AcademicCertificate EVM Smart Contract & IPFS.
            </p>
          </div>

          <div className="flex items-center space-x-3 shrink-0 relative z-10">
            <Link
              to="/verifier/qr"
              className="px-4 py-2.5 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 rounded-xl text-xs font-semibold flex items-center space-x-2 transition-all glow-emerald"
            >
              <QrCode className="w-4 h-4 text-emerald-400" />
              <span>Launch QR Scanner</span>
            </Link>
            <Link
              to="/verifier/history"
              className="px-4 py-2.5 bg-glass-card hover:bg-white/10 border border-glass text-slate-200 rounded-xl text-xs font-semibold flex items-center space-x-2 transition-all"
            >
              <History className="w-4 h-4 text-slate-400" />
              <span>Audit History ({historyCount})</span>
            </Link>
          </div>
        </div>

        {/* 4 Stat Overview Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 bg-glass-card border border-glass rounded-2xl space-y-1">
            <div className="flex items-center justify-between text-slate-400 text-xs font-mono-custom">
              <span>Total Verified</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-2xl font-bold font-heading text-white">1,482</div>
            <p className="text-[10px] text-emerald-400 font-mono-custom">+12 today</p>
          </div>

          <div className="p-4 bg-glass-card border border-glass rounded-2xl space-y-1">
            <div className="flex items-center justify-between text-slate-400 text-xs font-mono-custom">
              <span>Authenticity Rate</span>
              <ShieldCheck className="w-4 h-4 text-cyan-400" />
            </div>
            <div className="text-2xl font-bold font-heading text-cyan-300">99.8%</div>
            <p className="text-[10px] text-slate-400 font-mono-custom">0 fraudulent bypasses</p>
          </div>

          <div className="p-4 bg-glass-card border border-glass rounded-2xl space-y-1">
            <div className="flex items-center justify-between text-slate-400 text-xs font-mono-custom">
              <span>Flagged / Revoked</span>
              <AlertTriangle className="w-4 h-4 text-amber-400" />
            </div>
            <div className="text-2xl font-bold font-heading text-amber-300">2</div>
            <p className="text-[10px] text-slate-400 font-mono-custom">Revoked on-chain</p>
          </div>

          <div className="p-4 bg-glass-card border border-glass rounded-2xl space-y-1">
            <div className="flex items-center justify-between text-slate-400 text-xs font-mono-custom">
              <span>Avg Latency</span>
              <Clock className="w-4 h-4 text-violet-400" />
            </div>
            <div className="text-2xl font-bold font-heading text-violet-300">14ms</div>
            <p className="text-[10px] text-violet-400 font-mono-custom">Local node response</p>
          </div>
        </div>

        {/* 3 Verification Submodule Cards (from Diagram: QR | ID/File | History) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Link
            to="/verifier/qr"
            className="p-5 bg-glass-card hover:bg-glass-elevated border border-emerald-500/20 hover:border-emerald-500/50 rounded-2xl space-y-3 transition-all group shadow-lg"
          >
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center group-hover:scale-110 transition-transform">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-heading font-bold text-white group-hover:text-emerald-300 transition-colors">
                QR Scanner Verification
              </h3>
              <p className="text-xs text-slate-400 font-mono-custom mt-1">
                Scan certificate QR codes from paper degrees or digital screens with automatic hash decoding.
              </p>
            </div>
            <div className="inline-flex items-center space-x-1 text-xs text-emerald-400 font-mono-custom">
              <span>Open Scanner</span>
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
            </div>
          </Link>

          <Link
            to="/verifier/verify"
            className="p-5 bg-glass-card hover:bg-glass-elevated border border-cyan-500/20 hover:border-cyan-500/50 rounded-2xl space-y-3 transition-all group shadow-lg"
          >
            <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-500/40 text-cyan-400 flex items-center justify-center group-hover:scale-110 transition-transform">
              <FileSearch className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-heading font-bold text-white group-hover:text-cyan-300 transition-colors">
                ID / File / Hash Search
              </h3>
              <p className="text-xs text-slate-400 font-mono-custom mt-1">
                Verify by Certificate ID, SHA-256 canonical hash, JSON metadata payload, or PDF drag-and-drop.
              </p>
            </div>
            <div className="inline-flex items-center space-x-1 text-xs text-cyan-400 font-mono-custom">
              <span>Open ID & File Engine</span>
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
            </div>
          </Link>

          <Link
            to="/verifier/history"
            className="p-5 bg-glass-card hover:bg-glass-elevated border border-violet-500/20 hover:border-violet-500/50 rounded-2xl space-y-3 transition-all group shadow-lg"
          >
            <div className="w-10 h-10 rounded-xl bg-violet-500/20 border border-violet-500/40 text-violet-400 flex items-center justify-center group-hover:scale-110 transition-transform">
              <History className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-heading font-bold text-white group-hover:text-violet-300 transition-colors">
                Verification History & Log
              </h3>
              <p className="text-xs text-slate-400 font-mono-custom mt-1">
                Inspect audit trail of past credential lookups, export official verification receipts to PDF.
              </p>
            </div>
            <div className="inline-flex items-center space-x-1 text-xs text-violet-400 font-mono-custom">
              <span>View Log Records</span>
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
            </div>
          </Link>
        </div>

        {/* Live Integrated Verification Engine Console */}
        <div id="verifier-engine" className="space-y-6 pt-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div>
              <h2 className="text-lg font-heading font-bold text-white flex items-center space-x-2">
                <Cpu className="w-5 h-5 text-emerald-400" />
                <span>Live Verification Engine</span>
              </h2>
              <p className="text-xs text-slate-400 font-mono-custom">
                Enter credential identifiers below to verify authenticity on-chain.
              </p>
            </div>

            {report && (
              <button
                onClick={handleReset}
                className="px-3 py-1.5 bg-glass hover:bg-white/10 text-xs font-mono-custom text-slate-300 rounded-xl border border-glass transition-colors"
              >
                Reset / Check Another
              </button>
            )}
          </div>

          {errorMsg && (
            <div className="p-4 bg-rose-500/10 border border-rose-500/30 rounded-2xl text-rose-300 text-xs font-mono-custom">
              {errorMsg}
            </div>
          )}

          {/* Verification Input Tool */}
          <VerificationInputCard
            onVerificationStart={handleStart}
            onVerificationComplete={handleComplete}
            onError={handleError}
            isLoading={isLoading}
          />

          {/* Verification Results Showcase */}
          {report && (
            <div className="space-y-8 animate-fadeIn">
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
      </div>
    </VerifierLayout>
  );
};
