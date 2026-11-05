import React, { useState } from 'react';
import { VerifierLayout } from '../components/VerifierLayout';
import { VerificationResultCard } from '../components/VerificationResultCard';
import { AuditTrailAccordion } from '../components/AuditTrailAccordion';
import { VerificationReport } from '../types/verification';
import { VerificationApiService } from '../services/api';
import {
  QrCode,
  Camera,
  UploadCloud,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  RotateCw,
} from 'lucide-react';

export const VerifierQRScannerPage: React.FC = () => {
  const [qrInput, setQrInput] = useState<string>('');
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [report, setReport] = useState<VerificationReport | null>(null);

  const sampleQRPayloads = [
    {
      label: 'Rahul Verma (B.E. Computer Science)',
      code: 'CERT-2026-VUNIV-A1667359',
    },
    {
      label: 'Sample Certificate #0001',
      code: 'CERT-2026-0001',
    },
    {
      label: 'Canonical SHA-256 Hash QR',
      code: '5f604d1fa9f54748911b1509c1f949ef036db653cec54538ac1ebd2076ff4014',
    },
  ];

  const handleVerify = async (codeToVerify?: string) => {
    const targetCode = (codeToVerify || qrInput).trim();
    if (!targetCode) {
      setErrorMsg('Please scan, upload, or paste a valid QR code payload.');
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);
    setReport(null);

    try {
      let rep: VerificationReport;
      if (targetCode.length === 64 && /^[0-9a-fA-F]+$/.test(targetCode)) {
        rep = await VerificationApiService.verifyByHash(targetCode);
      } else {
        rep = await VerificationApiService.verifyById(targetCode);
      }
      setReport(rep);
      setIsLoading(false);

      // Save to history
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
        // Ignore storage error
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'QR verification failed. Target credential could not be validated.');
      setIsLoading(false);
    }
  };

  const handleSimulateCameraScan = (code: string) => {
    setIsScanning(true);
    setQrInput('');
    setErrorMsg(null);
    setTimeout(() => {
      setIsScanning(false);
      setQrInput(code);
      handleVerify(code);
    }, 1200);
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
              Scan physical degree paper QR codes or digital credential images with instantaneous smart contract lookup.
            </p>
          </div>
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <div className="p-4 bg-rose-500/10 border border-rose-500/30 rounded-2xl flex items-center space-x-3 text-rose-300 text-xs font-mono-custom">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
          {/* Scanner Viewport Card */}
          <div className="p-6 bg-glass-card border border-glass rounded-3xl space-y-5">
            <h2 className="text-sm font-heading font-bold text-white flex items-center space-x-2">
              <Camera className="w-4 h-4 text-emerald-400" />
              <span>Camera Optical Scanner Viewfinder</span>
            </h2>

            {/* Viewfinder Screen */}
            <div className="relative aspect-square w-full max-w-sm mx-auto bg-slate-950/80 rounded-2xl border-2 border-dashed border-emerald-500/40 flex flex-col items-center justify-center p-6 overflow-hidden group">
              {/* Corner crosshairs */}
              <div className="absolute top-3 left-3 w-6 h-6 border-t-2 border-l-2 border-emerald-400" />
              <div className="absolute top-3 right-3 w-6 h-6 border-t-2 border-r-2 border-emerald-400" />
              <div className="absolute bottom-3 left-3 w-6 h-6 border-b-2 border-l-2 border-emerald-400" />
              <div className="absolute bottom-3 right-3 w-6 h-6 border-b-2 border-r-2 border-emerald-400" />

              {/* Laser scan line */}
              {isScanning && (
                <div className="absolute left-0 right-0 h-1 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_15px_#10b981] animate-bounce" />
              )}

              <QrCode className="w-20 h-20 text-emerald-400/40 mb-3 group-hover:text-emerald-400/70 transition-colors" />

              <p className="text-center text-xs text-slate-300 font-mono-custom">
                {isScanning ? 'Decoding QR Data Matrix...' : 'Align Certificate QR Code Within Frame'}
              </p>
              <p className="text-center text-[10px] text-slate-500 font-mono-custom mt-1">
                Supports standard ISO/IEC 18004 QR and Micro QR formats
              </p>
            </div>

            {/* Quick Simulation Buttons */}
            <div className="space-y-2">
              <span className="text-[11px] font-mono-custom text-slate-400 block font-semibold">
                Simulate Camera Scan with Sample Credentials:
              </span>
              <div className="space-y-1.5">
                {sampleQRPayloads.map((sample, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSimulateCameraScan(sample.code)}
                    disabled={isScanning || isLoading}
                    className="w-full text-left p-2.5 rounded-xl bg-glass border border-glass hover:border-emerald-500/40 text-xs font-mono-custom flex items-center justify-between text-slate-300 hover:text-emerald-300 transition-all"
                  >
                    <span className="truncate">{sample.label}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 font-bold shrink-0 ml-2">
                      Scan Sample
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Manual QR Text Input */}
          <div className="p-6 bg-glass-card border border-glass rounded-3xl space-y-5">
            <h2 className="text-sm font-heading font-bold text-white flex items-center space-x-2">
              <QrCode className="w-4 h-4 text-emerald-400" />
              <span>Or Paste Raw QR String / Scanned Payload</span>
            </h2>

            <div className="space-y-2">
              <label className="text-xs text-slate-300 font-medium block">
                QR Code Data Payload
              </label>
              <textarea
                rows={5}
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                placeholder="Paste decrypted QR data string, Certificate Number, or SHA-256 hash here..."
                className="w-full bg-glass-input border border-glass focus:border-emerald-500 rounded-xl p-3 text-xs text-slate-100 placeholder-slate-500 font-mono-custom transition-all focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>

            <button
              type="button"
              onClick={() => handleVerify()}
              disabled={isLoading || isScanning || !qrInput.trim()}
              className="w-full py-3 bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-600 hover:from-emerald-400 hover:to-cyan-500 text-black font-bold font-heading rounded-xl text-xs flex items-center justify-center space-x-2 disabled:opacity-50 shadow-lg glow-emerald transition-all"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-black" />
                  <span>Querying Blockchain & IPFS...</span>
                </>
              ) : (
                <>
                  <span>Verify Scanned Payload</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <div className="p-4 rounded-2xl bg-emerald-950/20 border border-emerald-500/20 space-y-2">
              <div className="flex items-center space-x-2 text-xs font-semibold text-emerald-300">
                <ShieldCheck className="w-4 h-4" />
                <span>Zero Trust Verification Guarantee</span>
              </div>
              <p className="text-[11px] text-slate-400 font-mono-custom leading-relaxed">
                When a QR is scanned, the embedded canonical hash is cross-referenced with the Ethereum Smart Contract
                in a single transaction query. If a single pixel or grade was modified, verification immediately rejects.
              </p>
            </div>
          </div>
        </div>

        {/* Verification Result */}
        {report && (
          <div className="space-y-6 animate-fadeIn pt-4">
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
