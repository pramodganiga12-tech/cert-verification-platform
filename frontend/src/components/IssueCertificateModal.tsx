import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Award,
  Sparkles,
  Loader2,
  FileUp,
  CheckCircle2,
  LayoutTemplate,
  Lock,
  Palette,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import {
  AdminApiService,
  StudentRecordUI,
  InstitutionRecordUI,
  CertificateTemplateIdUI,
  CertificateTemplateUI,
  TemplateCustomizationUI,
} from '../services/adminApi';
import { useAuth } from '../context/AuthContext';

interface IssueCertificateModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

const FALLBACK_TEMPLATES: CertificateTemplateUI[] = [
  {
    id: 'traditional_academic',
    name: 'Traditional Academic',
    category: 'Classic Formal',
    description: 'Ivory parchment face, double navy-and-gold borders, serif typography, embossed seal.',
    supportsCustomization: false,
    defaultPrimaryColor: '#0f244d',
    defaultAccentColor: '#c29938',
    defaultBackgroundTint: '#fefdf9',
    defaultBorderStyle: 'double',
    defaultHeaderTitle: 'Certificate of Academic Achievement',
    defaultSubtitle: 'Official Academic Credential Certificate',
    protectedFields: [],
  },
  {
    id: 'modern_professional',
    name: 'Modern Professional',
    category: 'Contemporary Institutional',
    description: 'Clean architectural spine, crisp sans-serif hierarchy, qualification panel.',
    supportsCustomization: false,
    defaultPrimaryColor: '#0f3d4c',
    defaultAccentColor: '#0d9488',
    defaultBackgroundTint: '#ffffff',
    defaultBorderStyle: 'modern',
    defaultHeaderTitle: 'Academic Degree Certificate',
    defaultSubtitle: 'Official Transcript & Qualification Award',
    protectedFields: [],
  },
  {
    id: 'institution_customizable',
    name: 'Institution Customizable',
    category: 'Branded',
    description: 'Custom colors, borders, title & subtitle with locked identity, QR & hash fields.',
    supportsCustomization: true,
    defaultPrimaryColor: '#1e293b',
    defaultAccentColor: '#b45309',
    defaultBackgroundTint: '#fcfcfd',
    defaultBorderStyle: 'double',
    defaultHeaderTitle: 'Certificate of Academic Excellence',
    defaultSubtitle: 'Issued Under Institutional Authority',
    protectedFields: [],
  },
  {
    id: 'digital_credential',
    name: 'Digital Credential',
    category: 'Cryptographic EVM',
    description: 'Obsidian-navy masthead, cyan grid accents, structured metadata tiles, high-contrast QR.',
    supportsCustomization: false,
    defaultPrimaryColor: '#0b152b',
    defaultAccentColor: '#0284c7',
    defaultBackgroundTint: '#f8fafc',
    defaultBorderStyle: 'modern',
    defaultHeaderTitle: 'Verified Digital Credential',
    defaultSubtitle: 'Cryptographically Fingerprinted Academic Award',
    protectedFields: [],
  },
];

export const IssueCertificateModal: React.FC<IssueCertificateModalProps> = ({ isOpen, onClose, onSuccess }) => {
  const { token } = useAuth();

  const [institutions, setInstitutions] = useState<InstitutionRecordUI[]>([]);
  const [students, setStudents] = useState<StudentRecordUI[]>([]);
  const [templates, setTemplates] = useState<CertificateTemplateUI[]>(FALLBACK_TEMPLATES);
  const [selectedTemplateId, setSelectedTemplateId] = useState<CertificateTemplateIdUI>('traditional_academic');

  const [selectedInstitutionId, setSelectedInstitutionId] = useState<string>('');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [customStudentName, setCustomStudentName] = useState<string>('');
  const [programName, setProgramName] = useState<string>('Computer Science & Engineering');
  const [degree, setDegree] = useState<string>('BACHELOR_OF_ENGINEERING');
  const [grade, setGrade] = useState<string>('FIRST_CLASS_WITH_DISTINCTION');
  const [issueDate, setIssueDate] = useState<string>(new Date().toISOString().split('T')[0]);

  // Cosmetic template customization (protected identity/security fields are strictly server-locked)
  const [primaryColor, setPrimaryColor] = useState<string>('#1e293b');
  const [accentColor, setAccentColor] = useState<string>('#b45309');
  const [backgroundTint, setBackgroundTint] = useState<string>('#fcfcfd');
  const [borderStyle, setBorderStyle] = useState<'double' | 'modern' | 'minimal'>('double');
  const [headerTitle, setHeaderTitle] = useState<string>('Certificate of Academic Excellence');
  const [subtitle, setSubtitle] = useState<string>('Issued Under Institutional Authority');
  const [footerNote, setFooterNote] = useState<string>('');
  const [primarySignatoryName, setPrimarySignatoryName] = useState<string>('Authorized Signatory');
  const [primarySignatoryTitle, setPrimarySignatoryTitle] = useState<string>('Registrar / Academic Office');
  const [secondarySignatoryName, setSecondarySignatoryName] = useState<string>('Controller of Examinations');
  const [secondarySignatoryTitle, setSecondarySignatoryTitle] = useState<string>('Issuing Authority');

  // Optional source PDF upload state
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfHash, setPdfHash] = useState<string | null>(null);
  const [isHashing, setIsHashing] = useState<boolean>(false);

  // Live backend PDF preview state
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewHash, setPreviewHash] = useState<string | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState<boolean>(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !token) return;

    AdminApiService.listTemplates()
      .then((list) => {
        if (list.length > 0) setTemplates(list);
      })
      .catch(() => {
        // Retain static catalog metadata for selector if catalog request fails
      });

    AdminApiService.listInstitutions(token)
      .then((insts) => {
        setInstitutions(insts);
        if (insts.length > 0) {
          setSelectedInstitutionId((prev) => prev || insts[0].id);
        }
      })
      .catch(() => {});

    AdminApiService.listStudents(token)
      .then((stus) => {
        setStudents(stus);
        if (stus.length > 0) {
          setSelectedStudentId((prev) => prev || stus[0].id);
        }
      })
      .catch(() => {});
  }, [isOpen, token]);

  const buildTemplateConfig = useCallback((): TemplateCustomizationUI => {
    const base: TemplateCustomizationUI = {
      primarySignatoryName: primarySignatoryName.trim() || undefined,
      primarySignatoryTitle: primarySignatoryTitle.trim() || undefined,
      secondarySignatoryName: secondarySignatoryName.trim() || undefined,
      secondarySignatoryTitle: secondarySignatoryTitle.trim() || undefined,
    };

    if (selectedTemplateId === 'institution_customizable') {
      return {
        ...base,
        primaryColor,
        accentColor,
        backgroundTint,
        borderStyle,
        headerTitle: headerTitle.trim() || undefined,
        subtitle: subtitle.trim() || undefined,
        footerNote: footerNote.trim() || undefined,
      };
    }

    return base;
  }, [
    selectedTemplateId,
    primaryColor,
    accentColor,
    backgroundTint,
    borderStyle,
    headerTitle,
    subtitle,
    footerNote,
    primarySignatoryName,
    primarySignatoryTitle,
    secondarySignatoryName,
    secondarySignatoryTitle,
  ]);

  const renderLivePreview = useCallback(async () => {
    if (!token || !isOpen || !selectedInstitutionId) return;
    setIsPreviewLoading(true);
    setPreviewError(null);

    try {
      const { blob, sha256 } = await AdminApiService.previewTemplatePdf(token, {
        templateId: selectedTemplateId,
        templateConfig: buildTemplateConfig(),
        institutionId: selectedInstitutionId,
        studentId: selectedStudentId || undefined,
        studentName: customStudentName.trim() || undefined,
        programName: programName.trim() || 'Academic Degree Program',
        degree: degree.trim() || 'BACHELOR_OF_ENGINEERING',
        grade: grade.trim() || undefined,
        issueDate,
      });

      const nextUrl = URL.createObjectURL(blob);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
      setPreviewHash(sha256);
    } catch (err: unknown) {
      setPreviewError(err instanceof Error ? err.message : 'Unable to generate live PDF preview');
    } finally {
      setIsPreviewLoading(false);
    }
  }, [
    token,
    isOpen,
    selectedInstitutionId,
    selectedTemplateId,
    selectedStudentId,
    customStudentName,
    programName,
    degree,
    grade,
    issueDate,
    buildTemplateConfig,
  ]);

  useEffect(() => {
    if (!isOpen || !selectedInstitutionId || !token) return;
    const timer = window.setTimeout(() => {
      renderLivePreview();
    }, 450);
    return () => window.clearTimeout(timer);
  }, [isOpen, selectedInstitutionId, token, renderLivePreview]);

  useEffect(() => {
    return () => {
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, []);

  if (!isOpen) return null;

  const selectedTemplate = templates.find((t) => t.id === selectedTemplateId) || templates[0];

  const handlePdfUpload = async (file: File) => {
    if (!file || file.type !== 'application/pdf') {
      setErrorMsg('Please select a valid PDF document (.pdf)');
      return;
    }
    setErrorMsg(null);
    setPdfFile(file);
    setIsHashing(true);

    try {
      const buffer = await file.arrayBuffer();
      const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const hexHash = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
      setPdfHash(hexHash);
    } catch {
      setErrorMsg('Failed to compute PDF SHA-256 hash');
    } finally {
      setIsHashing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || isLoading) return;

    setIsLoading(true);
    setErrorMsg(null);

    try {
      await AdminApiService.createCertificate(token, {
        institutionId: selectedInstitutionId || institutions[0]?.id || '',
        studentId: selectedStudentId || undefined,
        studentName: customStudentName ? customStudentName.trim() : undefined,
        programName: programName.trim(),
        degree: degree.trim(),
        grade: grade.trim(),
        issueDate,
        pdfHash: pdfHash || undefined,
        templateId: selectedTemplateId,
        templateConfig: buildTemplateConfig(),
      });

      setIsLoading(false);
      onSuccess();
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to issue certificate');
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#05070d]/80 backdrop-blur-xl animate-in fade-in duration-200">
      <div className="w-full max-w-6xl bg-glass-elevated border border-glass-light rounded-3xl p-5 sm:p-7 shadow-2xl space-y-5 relative font-sans max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-gradient-to-tr from-cyan-500 via-sky-500 to-violet-600 rounded-xl text-white">
              <Award className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-50">Issue Digital Certificate</h3>
              <p className="text-xs text-slate-400">Select an A4 landscape template, preview the exact finalized PDF, and issue securely</p>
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

        {/* Error Alert */}
        {errorMsg && (
          <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-300 text-xs font-medium">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Form + Template Selector + Safe Customization */}
          <div className="lg:col-span-6 space-y-4">
            {/* Template Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-200 flex items-center space-x-1.5">
                  <LayoutTemplate className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Certificate Template (A4 Landscape)</span>
                </label>
                <span className="text-[10px] font-mono text-slate-500">4 Verified Templates</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {templates.map((tpl) => {
                  const active = tpl.id === selectedTemplateId;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setSelectedTemplateId(tpl.id)}
                      className={`text-left p-3 rounded-xl border transition-all ${
                        active
                          ? 'bg-cyan-500/15 border-cyan-400/70 shadow-lg shadow-cyan-500/10'
                          : 'bg-glass-input border-glass hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-100">{tpl.name}</span>
                        <div className="flex items-center space-x-1 shrink-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-white/20"
                            style={{ backgroundColor: tpl.defaultPrimaryColor }}
                          />
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-white/20"
                            style={{ backgroundColor: tpl.defaultAccentColor }}
                          />
                        </div>
                      </div>
                      <span className="block text-[10px] font-mono text-cyan-400/90 mt-0.5">{tpl.category}</span>
                      <p className="text-[10px] text-slate-400 mt-1 leading-snug">{tpl.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Institution-Customizable Branding Controls */}
            {selectedTemplate?.supportsCustomization && (
              <div className="p-3.5 bg-glass-card border border-amber-500/30 rounded-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-amber-300 flex items-center space-x-1.5">
                    <Palette className="w-3.5 h-3.5" />
                    <span>Institutional Branding Controls</span>
                  </span>
                  <span className="inline-flex items-center space-x-1 px-2 py-0.5 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[9px] font-mono rounded-full">
                    <Lock className="w-2.5 h-2.5" />
                    <span>Identity &amp; QR Locked</span>
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <label className="text-[10px] text-slate-400 space-y-1">
                    <span className="block">Primary Ink</span>
                    <input
                      type="color"
                      value={primaryColor}
                      onChange={(e) => setPrimaryColor(e.target.value)}
                      className="w-full h-8 rounded-lg bg-slate-900 border border-slate-700 cursor-pointer"
                    />
                  </label>
                  <label className="text-[10px] text-slate-400 space-y-1">
                    <span className="block">Accent Gold/Hue</span>
                    <input
                      type="color"
                      value={accentColor}
                      onChange={(e) => setAccentColor(e.target.value)}
                      className="w-full h-8 rounded-lg bg-slate-900 border border-slate-700 cursor-pointer"
                    />
                  </label>
                  <label className="text-[10px] text-slate-400 space-y-1">
                    <span className="block">Paper Tint</span>
                    <input
                      type="color"
                      value={backgroundTint}
                      onChange={(e) => setBackgroundTint(e.target.value)}
                      className="w-full h-8 rounded-lg bg-slate-900 border border-slate-700 cursor-pointer"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    maxLength={60}
                    value={headerTitle}
                    onChange={(e) => setHeaderTitle(e.target.value)}
                    placeholder="Certificate Title"
                    className="w-full bg-glass-input border border-glass focus:border-cyan-500 rounded-xl px-3 py-2 text-xs text-slate-100"
                  />
                  <select
                    value={borderStyle}
                    onChange={(e) => setBorderStyle(e.target.value as 'double' | 'modern' | 'minimal')}
                    className="w-full bg-glass-input border border-glass focus:border-cyan-500 rounded-xl px-3 py-2 text-xs text-slate-200"
                  >
                    <option value="double">Border: Double Ornamental</option>
                    <option value="modern">Border: Modern Spine</option>
                    <option value="minimal">Border: Minimal Hairline</option>
                  </select>
                </div>

                <input
                  type="text"
                  maxLength={80}
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="Subtitle / Authority Line"
                  className="w-full bg-glass-input border border-glass focus:border-cyan-500 rounded-xl px-3 py-2 text-xs text-slate-100"
                />

                <input
                  type="text"
                  maxLength={90}
                  value={footerNote}
                  onChange={(e) => setFooterNote(e.target.value)}
                  placeholder="Optional cosmetic footer tagline (does not alter hash/QR)"
                  className="w-full bg-glass-input border border-glass focus:border-cyan-500 rounded-xl px-3 py-2 text-xs text-slate-100"
                />
              </div>
            )}

            {/* Institution & Student */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-300">Issuing Institution</label>
                <select
                  value={selectedInstitutionId}
                  onChange={(e) => setSelectedInstitutionId(e.target.value)}
                  className="w-full bg-glass-input border border-glass focus:border-cyan-500 rounded-xl px-3 py-2 text-xs text-slate-200"
                >
                  {institutions.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.name} ({inst.code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-300">Recipient Student</label>
                {students.length > 0 ? (
                  <select
                    value={selectedStudentId}
                    onChange={(e) => setSelectedStudentId(e.target.value)}
                    className="w-full bg-glass-input border border-glass focus:border-cyan-500 rounded-xl px-3 py-2 text-xs text-slate-200"
                  >
                    {students.map((stu) => (
                      <option key={stu.id} value={stu.id}>
                        {stu.first_name} {stu.last_name} ({stu.student_identifier})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    placeholder="Student Full Name"
                    value={customStudentName}
                    onChange={(e) => setCustomStudentName(e.target.value)}
                    className="w-full bg-glass-input border border-glass focus:border-cyan-500 rounded-xl px-3 py-2 text-xs text-slate-100"
                  />
                )}
              </div>
            </div>

            {/* Program & Degree */}
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-300">Program / Degree Major</label>
              <input
                type="text"
                required
                value={programName}
                onChange={(e) => setProgramName(e.target.value)}
                className="w-full bg-glass-input border border-glass focus:border-cyan-500 rounded-xl px-3 py-2 text-xs text-slate-100"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-300">Degree</label>
                <select
                  value={degree}
                  onChange={(e) => setDegree(e.target.value)}
                  className="w-full bg-glass-input border border-glass focus:border-cyan-500 rounded-xl px-3 py-2 text-xs text-slate-200"
                >
                  <option value="BACHELOR_OF_ENGINEERING">Bachelor of Engineering</option>
                  <option value="BACHELOR_OF_SCIENCE">Bachelor of Science</option>
                  <option value="BACHELOR_OF_ARTS">Bachelor of Arts</option>
                  <option value="MASTER_OF_TECHNOLOGY">Master of Technology</option>
                  <option value="MASTER_OF_SCIENCE">Master of Science</option>
                  <option value="DOCTOR_OF_PHILOSOPHY">Doctor of Philosophy</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-300">Standing / Grade</label>
                <input
                  type="text"
                  value={grade}
                  onChange={(e) => setGrade(e.target.value)}
                  className="w-full bg-glass-input border border-glass focus:border-cyan-500 rounded-xl px-3 py-2 text-xs text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-300">Issue Date</label>
                <input
                  type="date"
                  required
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="w-full bg-glass-input border border-glass focus:border-cyan-500 rounded-xl px-3 py-2 text-xs text-slate-100"
                />
              </div>
            </div>

            {/* Authorized Signatories */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                maxLength={48}
                value={primarySignatoryName}
                onChange={(e) => setPrimarySignatoryName(e.target.value)}
                placeholder="Primary Signatory Name"
                className="w-full bg-glass-input border border-glass focus:border-cyan-500 rounded-xl px-3 py-2 text-xs text-slate-100"
              />
              <input
                type="text"
                maxLength={48}
                value={primarySignatoryTitle}
                onChange={(e) => setPrimarySignatoryTitle(e.target.value)}
                placeholder="Primary Signatory Title"
                className="w-full bg-glass-input border border-glass focus:border-cyan-500 rounded-xl px-3 py-2 text-xs text-slate-100"
              />
              <input
                type="text"
                maxLength={48}
                value={secondarySignatoryName}
                onChange={(e) => setSecondarySignatoryName(e.target.value)}
                placeholder="Secondary Signatory Name"
                className="w-full bg-glass-input border border-glass focus:border-cyan-500 rounded-xl px-3 py-2 text-xs text-slate-100"
              />
              <input
                type="text"
                maxLength={48}
                value={secondarySignatoryTitle}
                onChange={(e) => setSecondarySignatoryTitle(e.target.value)}
                placeholder="Secondary Signatory Title"
                className="w-full bg-glass-input border border-glass focus:border-cyan-500 rounded-xl px-3 py-2 text-xs text-slate-100"
              />
            </div>

            {/* Optional Source PDF Reference */}
            <div className="p-3 bg-glass-input border border-dashed border-glass hover:border-cyan-500/40 rounded-xl relative">
              <input
                type="file"
                accept="application/pdf"
                onChange={(e) => e.target.files?.[0] && handlePdfUpload(e.target.files[0])}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              />
              <div className="flex items-center space-x-2.5 pointer-events-none">
                <FileUp className="w-4 h-4 text-sky-400 shrink-0" />
                <div className="min-w-0 text-[11px]">
                  <span className="text-slate-300 font-medium block truncate">
                    {pdfFile ? pdfFile.name : 'Optional: Attach source PDF reference'}
                  </span>
                  {isHashing && <span className="text-sky-400">Computing SHA-256...</span>}
                  {pdfHash && (
                    <span className="text-emerald-400 font-mono truncate block">
                      <CheckCircle2 className="w-3 h-3 inline mr-1" />
                      {pdfHash.slice(0, 24)}...
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end space-x-3 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 btn-glass text-slate-300 text-xs font-semibold rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isLoading || !selectedInstitutionId}
                className="px-6 py-2.5 btn-futuristic text-xs rounded-xl flex items-center space-x-2 disabled:opacity-50"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Issuing &amp; Finalizing PDF...</span>
                  </>
                ) : (
                  <span>Issue Certificate</span>
                )}
              </button>
            </div>
          </div>

          {/* Right Column: Live Exact Backend PDF Preview */}
          <div className="lg:col-span-6 flex flex-col space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2 text-xs font-semibold text-cyan-300">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Live A4 Landscape PDF Preview</span>
              </div>
              <button
                type="button"
                onClick={renderLivePreview}
                disabled={isPreviewLoading || !selectedInstitutionId}
                className="px-2.5 py-1 btn-glass text-[11px] text-slate-300 rounded-lg flex items-center space-x-1 disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${isPreviewLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            <div className="flex-1 min-h-[420px] rounded-2xl border border-slate-800 bg-slate-950/90 overflow-hidden flex flex-col">
              {isPreviewLoading && (
                <div className="flex-1 flex flex-col items-center justify-center space-y-2 text-slate-400">
                  <Loader2 className="w-7 h-7 animate-spin text-cyan-400" />
                  <span className="text-xs font-mono">Rendering {selectedTemplate?.name}...</span>
                </div>
              )}

              {previewError && !isPreviewLoading && (
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2">
                  <AlertCircle className="w-7 h-7 text-rose-400" />
                  <p className="text-xs font-semibold text-rose-300">Live Preview Failed</p>
                  <p className="text-[11px] text-slate-400 font-mono">{previewError}</p>
                </div>
              )}

              {previewUrl && !isPreviewLoading && !previewError && (
                <iframe
                  src={`${previewUrl}#view=Fit&toolbar=0`}
                  title={`Live preview ${selectedTemplateId}`}
                  className="w-full h-full min-h-[420px] border-0 bg-slate-900"
                />
              )}
            </div>

            <div className="p-3 bg-glass-card rounded-xl border border-glass text-[10px] font-mono text-slate-400 flex items-center justify-between gap-2">
              <span className="flex items-center space-x-1.5 text-emerald-400 shrink-0">
                <Lock className="w-3 h-3" />
                <span>Protected ID, Hash &amp; QR Locked</span>
              </span>
              <span className="truncate text-slate-500">
                {previewHash ? `PREVIEW SHA-256: ${previewHash.slice(0, 18)}...` : 'PREVIEW-DRAFT (Not Yet Issued)'}
              </span>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
