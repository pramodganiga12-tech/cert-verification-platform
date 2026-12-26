import React, { useState } from 'react';
import {
  X,
  FileUp,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  QrCode,
  FileCheck2,
  AlertCircle,
  ScanText,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface PdfRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

interface InspectionResponse {
  registration: {
    id: string;
    original_filename: string;
    original_pdf_hash: string;
    original_size_bytes: number;
    status: string;
    qr_detected: number;
    detected_qr_payload: string | null;
    ocr_used: number;
    ocr_status: string;
    is_duplicate: number;
  };
  extractedFields: {
    studentName?: string;
    studentIdentifier?: string;
    programName?: string;
    degree?: string;
    grade?: string;
    issueDate?: string;
    textPreview?: string;
  };
  existingSignature: {
    hasSignature: boolean;
    isValid: boolean;
    signerCommonName: string | null;
    reason: string;
  };
  ocrStatus: string;
  ocrWarning?: string;
  requiresManualConfirmation: boolean;
}

export const PdfRegistrationModal: React.FC<PdfRegistrationModalProps> = ({ isOpen, onClose, onSuccess }) => {
  const { token } = useAuth();
  const [staged, setStaged] = useState<InspectionResponse | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [studentName, setStudentName] = useState('');
  const [studentIdentifier, setStudentIdentifier] = useState('');
  const [programName, setProgramName] = useState('');
  const [degree, setDegree] = useState('BACHELOR_OF_ENGINEERING');
  const [grade, setGrade] = useState('');
  const [issueDate, setIssueDate] = useState(new Date().toISOString().split('T')[0]);
  const [addQrCopy, setAddQrCopy] = useState(true);
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [confirmedResult, setConfirmedResult] = useState<{
    certificateNumber: string;
    originalPdfHash: string;
    stampedCopyHash: string | null;
  } | null>(null);

  if (!isOpen) return null;

  const handleUploadInspect = async (file: File) => {
    if (!token) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setErrorMsg('Please select a valid PDF document (.pdf).');
      return;
    }

    setErrorMsg(null);
    setStaged(null);
    setConfirmedResult(null);
    setIsInspecting(true);

    try {
      const formData = new FormData();
      formData.append('pdf', file);
      const res = await fetch('/api/certificates/registrations/inspect', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const json = (await res.json()) as { success: boolean; message?: string; data?: InspectionResponse };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.message || 'PDF inspection failed.');
      }

      setStaged(json.data);
      setStudentName(json.data.extractedFields.studentName || '');
      setStudentIdentifier(json.data.extractedFields.studentIdentifier || '');
      setProgramName(json.data.extractedFields.programName || '');
      setDegree(json.data.extractedFields.degree || 'BACHELOR_OF_ENGINEERING');
      setGrade(json.data.extractedFields.grade || '');
      setIssueDate(json.data.extractedFields.issueDate || new Date().toISOString().split('T')[0]);
      setAllowDuplicate(false);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF inspection failed.');
    } finally {
      setIsInspecting(false);
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !staged || isConfirming) return;

    setIsConfirming(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/certificates/registrations/${staged.registration.id}/confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          studentName: studentName.trim(),
          studentIdentifier: studentIdentifier.trim() || undefined,
          programName: programName.trim(),
          degree: degree.trim(),
          grade: grade.trim() || undefined,
          issueDate,
          addQrCopy,
          allowDuplicate,
        }),
      });
      const json = (await res.json()) as {
        success: boolean;
        message?: string;
        data?: {
          certificate: { certificate_number: string };
          originalPdfHash: string;
          stampedCopyHash: string | null;
        };
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.message || 'Registration confirmation failed.');
      }
      setConfirmedResult({
        certificateNumber: json.data.certificate.certificate_number,
        originalPdfHash: json.data.originalPdfHash,
        stampedCopyHash: json.data.stampedCopyHash,
      });
      onSuccess();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Registration confirmation failed.');
    } finally {
      setIsConfirming(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#05070d]/80 backdrop-blur-xl">
      <div className="w-full max-w-3xl bg-glass-elevated border border-glass-light rounded-3xl p-6 shadow-2xl space-y-5 max-h-[92vh] overflow-y-auto font-sans">
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-gradient-to-tr from-sky-500 to-teal-500 rounded-xl text-white">
              <FileCheck2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-50">Register Existing Certificate PDF</h3>
              <p className="text-xs text-slate-400">
                Preserves original PDF unchanged • Inspects text/OCR/QR/signatures • Manual confirmation required
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-200 hover:bg-white/10 rounded-xl"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-300 text-xs flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {confirmedResult ? (
          <div className="p-5 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl space-y-3 text-xs font-mono">
            <div className="flex items-center space-x-2 text-emerald-400 font-sans font-bold text-sm">
              <CheckCircle2 className="w-5 h-5" />
              <span>Certificate Registered Successfully ({confirmedResult.certificateNumber})</span>
            </div>
            <p className="text-slate-300 break-all">
              <strong className="text-slate-400">Original PDF SHA-256 (unchanged):</strong> {confirmedResult.originalPdfHash}
            </p>
            <p className="text-slate-300 break-all">
              <strong className="text-slate-400">Separate QR Verification Copy SHA-256:</strong>{' '}
              {confirmedResult.stampedCopyHash || 'Not generated (original registered only)'}
            </p>
            <div className="flex justify-end pt-2">
              <button type="button" onClick={onClose} className="px-5 py-2 btn-futuristic text-xs rounded-xl font-sans">
                Done
              </button>
            </div>
          </div>
        ) : !staged ? (
          <label className="block p-10 border-2 border-dashed border-glass hover:border-cyan-400/50 rounded-2xl bg-glass-input text-center cursor-pointer transition-all">
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUploadInspect(file);
                e.target.value = '';
              }}
            />
            {isInspecting ? (
              <div className="space-y-2">
                <Loader2 className="w-9 h-9 text-cyan-400 animate-spin mx-auto" />
                <p className="text-sm font-semibold text-slate-200">Inspecting PDF, running OCR/QR/signature checks...</p>
              </div>
            ) : (
              <div className="space-y-2">
                <FileUp className="w-9 h-9 text-sky-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-200">Upload Digital or Scanned Certificate PDF (max 15 MB)</p>
                <p className="text-xs text-slate-500">Supports PDFs with or without existing QR codes or digital signatures.</p>
              </div>
            )}
          </label>
        ) : (
          <form onSubmit={handleConfirm} className="space-y-4">
            {/* Inspection Summary Badges */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px] font-mono">
              <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-1">
                <span className="text-slate-500 block">ORIGINAL FILE SHA-256 (PRESERVED)</span>
                <span className="text-cyan-300 break-all">{staged.registration.original_pdf_hash}</span>
              </div>
              <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-1.5">
                <div className="flex items-center space-x-2 text-slate-300">
                  <QrCode className="w-3.5 h-3.5 text-cyan-400" />
                  <span>QR Code: {staged.registration.qr_detected ? 'Detected' : 'None detected'}</span>
                </div>
                <div className="flex items-center space-x-2 text-slate-300">
                  <ScanText className="w-3.5 h-3.5 text-violet-400" />
                  <span>OCR Status: {staged.ocrStatus}</span>
                </div>
                <div className="flex items-center space-x-2 text-slate-300">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>
                    Existing Signature:{' '}
                    {staged.existingSignature.hasSignature
                      ? staged.existingSignature.isValid
                        ? 'Valid'
                        : 'Invalid/Tampered'
                      : 'None'}
                  </span>
                </div>
              </div>
            </div>

            {staged.ocrWarning && (
              <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-amber-300 text-xs">
                {staged.ocrWarning}
              </div>
            )}

            {staged.registration.is_duplicate === 1 && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl space-y-2 text-xs text-rose-300">
                <div className="flex items-center space-x-2 font-semibold">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Duplicate Document Detected (matching SHA-256 already exists)</span>
                </div>
                <label className="flex items-center space-x-2 text-slate-200">
                  <input
                    type="checkbox"
                    checked={allowDuplicate}
                    onChange={(e) => setAllowDuplicate(e.target.checked)}
                  />
                  <span>I explicitly authorize re-registration of this duplicate file.</span>
                </label>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs text-slate-300 font-medium">Student Full Name (Confirm)</label>
                <input
                  required
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  className="w-full bg-glass-input border border-glass rounded-xl px-3 py-2 text-xs text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-300 font-medium">Student ID / Roll No.</label>
                <input
                  value={studentIdentifier}
                  onChange={(e) => setStudentIdentifier(e.target.value)}
                  className="w-full bg-glass-input border border-glass rounded-xl px-3 py-2 text-xs text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-300 font-medium">Program / Department (Confirm)</label>
                <input
                  required
                  value={programName}
                  onChange={(e) => setProgramName(e.target.value)}
                  className="w-full bg-glass-input border border-glass rounded-xl px-3 py-2 text-xs text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-300 font-medium">Degree (Confirm)</label>
                <input
                  required
                  value={degree}
                  onChange={(e) => setDegree(e.target.value)}
                  className="w-full bg-glass-input border border-glass rounded-xl px-3 py-2 text-xs text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-300 font-medium">Grade / Standing</label>
                <input
                  value={grade}
                  onChange={(e) => setGrade(e.target.value)}
                  className="w-full bg-glass-input border border-glass rounded-xl px-3 py-2 text-xs text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-300 font-medium">Issue Date</label>
                <input
                  type="date"
                  required
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="w-full bg-glass-input border border-glass rounded-xl px-3 py-2 text-xs text-slate-100"
                />
              </div>
            </div>

            <label className="flex items-center space-x-2 p-3 rounded-xl bg-glass-card border border-glass text-xs text-slate-200 cursor-pointer">
              <input type="checkbox" checked={addQrCopy} onChange={(e) => setAddQrCopy(e.target.checked)} />
              <span>
                Generate a <strong>separate</strong> QR-stamped &amp; PAdES-signed verification copy (original PDF remains untouched)
              </span>
            </label>

            <div className="flex items-center justify-between pt-3 border-t border-white/10">
              <span className="text-[11px] text-amber-300 font-mono">Status: PENDING_REVIEW — never auto-approved</span>
              <div className="flex space-x-2">
                <button type="button" onClick={onClose} className="px-4 py-2 btn-glass text-slate-300 text-xs rounded-xl">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isConfirming || (staged.registration.is_duplicate === 1 && !allowDuplicate)}
                  className="px-5 py-2 btn-futuristic text-xs rounded-xl disabled:opacity-50 flex items-center space-x-1.5"
                >
                  {isConfirming && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Confirm &amp; Register</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
