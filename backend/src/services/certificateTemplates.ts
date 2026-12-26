import { rgb } from 'pdf-lib';

export type CertificateTemplateId =
  | 'traditional_academic'
  | 'modern_professional'
  | 'institution_customizable'
  | 'digital_credential';

export type TemplateBorderStyle = 'double' | 'modern' | 'minimal';

export interface TemplateCustomization {
  primaryColor?: string;
  accentColor?: string;
  backgroundTint?: string;
  borderStyle?: TemplateBorderStyle;
  headerTitle?: string;
  subtitle?: string;
  footerNote?: string;
  primarySignatoryName?: string;
  primarySignatoryTitle?: string;
  secondarySignatoryName?: string;
  secondarySignatoryTitle?: string;
}

export interface NormalizedTemplateConfig {
  primaryColor: string;
  accentColor: string;
  backgroundTint: string;
  borderStyle: TemplateBorderStyle;
  headerTitle: string;
  subtitle: string;
  footerNote: string;
  primarySignatoryName: string;
  primarySignatoryTitle: string;
  secondarySignatoryName: string;
  secondarySignatoryTitle: string;
}

export interface CertificateTemplateDescriptor {
  id: CertificateTemplateId;
  name: string;
  category: string;
  description: string;
  supportsCustomization: boolean;
  defaultPrimaryColor: string;
  defaultAccentColor: string;
  defaultBackgroundTint: string;
  defaultBorderStyle: TemplateBorderStyle;
  defaultHeaderTitle: string;
  defaultSubtitle: string;
  protectedFields: string[];
}

/**
 * Fields that institutional customization MUST NEVER be allowed to override.
 */
export const PROTECTED_TEMPLATE_FIELDS: readonly string[] = [
  'id',
  'certificateId',
  'certificateNumber',
  'certificate_number',
  'canonicalHash',
  'canonical_hash',
  'pdfHash',
  'pdf_hash',
  'qrData',
  'qrCode',
  'qrRegion',
  'verificationUrl',
  'verifyUrl',
  'issueDate',
  'issue_date',
  'studentId',
  'student_id',
  'studentName',
  'studentIdentifier',
  'student_identifier',
  'institutionId',
  'institution_id',
  'institutionCode',
  'institutionName',
  'degree',
  'programName',
  'grade',
  'ipfsCid',
  'ipfs_cid',
  'blockchainTxHash',
  'blockchain_tx_hash',
  'status',
  'revoked_at',
  'revocation_reason',
] as const;

export const ALLOWED_CUSTOMIZATION_KEYS: readonly (keyof TemplateCustomization)[] = [
  'primaryColor',
  'accentColor',
  'backgroundTint',
  'borderStyle',
  'headerTitle',
  'subtitle',
  'footerNote',
  'primarySignatoryName',
  'primarySignatoryTitle',
  'secondarySignatoryName',
  'secondarySignatoryTitle',
] as const;

export const CERTIFICATE_TEMPLATES: Record<CertificateTemplateId, CertificateTemplateDescriptor> = {
  traditional_academic: {
    id: 'traditional_academic',
    name: 'Traditional Academic',
    category: 'Classic Formal',
    description:
      'Ivory parchment face, double navy-and-gold ornamental borders, corner flourishes, serif typography, and embossed official seal.',
    supportsCustomization: false,
    defaultPrimaryColor: '#0f244d',
    defaultAccentColor: '#c29938',
    defaultBackgroundTint: '#fefdf9',
    defaultBorderStyle: 'double',
    defaultHeaderTitle: 'Certificate of Academic Achievement',
    defaultSubtitle: 'Official Academic Credential Certificate',
    protectedFields: [...PROTECTED_TEMPLATE_FIELDS],
  },
  modern_professional: {
    id: 'modern_professional',
    name: 'Modern Professional',
    category: 'Contemporary Institutional',
    description:
      'Clean architectural layout with a deep teal-slate spine, crisp sans-serif hierarchy, structured qualification panel, and minimalist seal.',
    supportsCustomization: false,
    defaultPrimaryColor: '#0f3d4c',
    defaultAccentColor: '#0d9488',
    defaultBackgroundTint: '#ffffff',
    defaultBorderStyle: 'modern',
    defaultHeaderTitle: 'Academic Degree Certificate',
    defaultSubtitle: 'Official Transcript & Qualification Award',
    protectedFields: [...PROTECTED_TEMPLATE_FIELDS],
  },
  institution_customizable: {
    id: 'institution_customizable',
    name: 'Institution Customizable',
    category: 'Branded',
    description:
      'Configurable institutional colors, border style, title, subtitle, footer note, and signatory details while locking identity, QR, and hash fields.',
    supportsCustomization: true,
    defaultPrimaryColor: '#1e293b',
    defaultAccentColor: '#b45309',
    defaultBackgroundTint: '#fcfcfd',
    defaultBorderStyle: 'double',
    defaultHeaderTitle: 'Certificate of Academic Excellence',
    defaultSubtitle: 'Issued Under Institutional Authority',
    protectedFields: [...PROTECTED_TEMPLATE_FIELDS],
  },
  digital_credential: {
    id: 'digital_credential',
    name: 'Digital Credential',
    category: 'Cryptographic EVM',
    description:
      'Print-ready platinum credential face with obsidian-navy header band, cyan accent grid, structured metadata tiles, and high-contrast QR card.',
    supportsCustomization: false,
    defaultPrimaryColor: '#0b152b',
    defaultAccentColor: '#0284c7',
    defaultBackgroundTint: '#f8fafc',
    defaultBorderStyle: 'modern',
    defaultHeaderTitle: 'Verified Digital Credential',
    defaultSubtitle: 'Cryptographically Fingerprinted Academic Award',
    protectedFields: [...PROTECTED_TEMPLATE_FIELDS],
  },
};

export const TEMPLATE_LIST: CertificateTemplateDescriptor[] = Object.values(CERTIFICATE_TEMPLATES);

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ALLOWED_BORDER_STYLES = new Set<TemplateBorderStyle>(['double', 'modern', 'minimal']);

export function isValidTemplateId(value: unknown): value is CertificateTemplateId {
  return typeof value === 'string' && value in CERTIFICATE_TEMPLATES;
}

export function resolveTemplateId(value: unknown): CertificateTemplateId {
  if (isValidTemplateId(value)) return value;
  return 'traditional_academic';
}

function cleanText(raw: unknown, maxLen: number, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  let stripped = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    stripped += code <= 31 || code === 127 ? ' ' : raw[i];
  }
  const cleaned = stripped.replace(/\s{2,}/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

export function hexToRgb(hex: string): ReturnType<typeof rgb> {
  const safe = HEX_COLOR_RE.test(hex) ? hex : '#0f244d';
  const r = parseInt(safe.slice(1, 3), 16) / 255;
  const g = parseInt(safe.slice(3, 5), 16) / 255;
  const b = parseInt(safe.slice(5, 7), 16) / 255;
  return rgb(r, g, b);
}

function relativeLuminance(hex: string): number {
  const toLinear = (channel: number) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const r = toLinear(parseInt(hex.slice(1, 3), 16));
  const g = toLinear(parseInt(hex.slice(3, 5), 16));
  const b = toLinear(parseInt(hex.slice(5, 7), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export interface SanitizeTemplateResult {
  config: NormalizedTemplateConfig;
  rejectedFields: string[];
}

/**
 * Strictly validate and allowlist institutional customization.
 * Protected identity, verification, hash, and QR keys are rejected and ignored.
 * Color luminance is guarded so printed text remains legible and high-contrast.
 */
export function sanitizeTemplateCustomization(
  templateId: CertificateTemplateId,
  rawInput?: Record<string, unknown> | null
): SanitizeTemplateResult {
  const descriptor = CERTIFICATE_TEMPLATES[templateId];
  const rejectedFields: string[] = [];

  const config: NormalizedTemplateConfig = {
    primaryColor: descriptor.defaultPrimaryColor,
    accentColor: descriptor.defaultAccentColor,
    backgroundTint: descriptor.defaultBackgroundTint,
    borderStyle: descriptor.defaultBorderStyle,
    headerTitle: descriptor.defaultHeaderTitle,
    subtitle: descriptor.defaultSubtitle,
    footerNote: 'VERIFIED ACADEMIC CREDENTIAL  •  IMMUTABLE DOCUMENT FINGERPRINT',
    primarySignatoryName: 'Authorized Signatory',
    primarySignatoryTitle: 'Registrar / Academic Office',
    secondarySignatoryName: 'Controller of Examinations',
    secondarySignatoryTitle: 'Issuing Authority',
  };

  if (!rawInput || typeof rawInput !== 'object') {
    return { config, rejectedFields };
  }

  const protectedSet = new Set(PROTECTED_TEMPLATE_FIELDS);
  const allowedSet = new Set<string>(ALLOWED_CUSTOMIZATION_KEYS);

  for (const key of Object.keys(rawInput)) {
    if (protectedSet.has(key) || !allowedSet.has(key)) {
      rejectedFields.push(key);
    }
  }

  // Only institution_customizable allows visual/branding overrides; other templates still allow signatory names/titles
  const allowBranding = descriptor.supportsCustomization;

  if (allowBranding) {
    if (typeof rawInput.primaryColor === 'string' && HEX_COLOR_RE.test(rawInput.primaryColor.trim())) {
      const candidate = rawInput.primaryColor.trim().toLowerCase();
      // Keep primary ink sufficiently dark for print contrast on light paper
      if (relativeLuminance(candidate) <= 0.45) {
        config.primaryColor = candidate;
      } else {
        rejectedFields.push('primaryColor:contrast_too_low');
      }
    } else if (rawInput.primaryColor !== undefined) {
      rejectedFields.push('primaryColor:invalid_hex');
    }

    if (typeof rawInput.accentColor === 'string' && HEX_COLOR_RE.test(rawInput.accentColor.trim())) {
      const candidate = rawInput.accentColor.trim().toLowerCase();
      if (relativeLuminance(candidate) <= 0.65) {
        config.accentColor = candidate;
      } else {
        rejectedFields.push('accentColor:contrast_too_low');
      }
    } else if (rawInput.accentColor !== undefined) {
      rejectedFields.push('accentColor:invalid_hex');
    }

    if (typeof rawInput.backgroundTint === 'string' && HEX_COLOR_RE.test(rawInput.backgroundTint.trim())) {
      const candidate = rawInput.backgroundTint.trim().toLowerCase();
      // Keep paper background very light for print readability and QR contrast
      if (relativeLuminance(candidate) >= 0.85) {
        config.backgroundTint = candidate;
      } else {
        rejectedFields.push('backgroundTint:too_dark_for_print');
      }
    } else if (rawInput.backgroundTint !== undefined) {
      rejectedFields.push('backgroundTint:invalid_hex');
    }

    if (typeof rawInput.borderStyle === 'string' && ALLOWED_BORDER_STYLES.has(rawInput.borderStyle as TemplateBorderStyle)) {
      config.borderStyle = rawInput.borderStyle as TemplateBorderStyle;
    } else if (rawInput.borderStyle !== undefined) {
      rejectedFields.push('borderStyle:invalid');
    }

    if (rawInput.headerTitle !== undefined) {
      config.headerTitle = cleanText(rawInput.headerTitle, 60, descriptor.defaultHeaderTitle);
    }
    if (rawInput.subtitle !== undefined) {
      config.subtitle = cleanText(rawInput.subtitle, 80, descriptor.defaultSubtitle);
    }
    if (rawInput.footerNote !== undefined) {
      config.footerNote = cleanText(rawInput.footerNote, 90, config.footerNote);
    }
  }

  // Signatory metadata (safe textual metadata, length-capped)
  if (rawInput.primarySignatoryName !== undefined) {
    config.primarySignatoryName = cleanText(rawInput.primarySignatoryName, 48, config.primarySignatoryName);
  }
  if (rawInput.primarySignatoryTitle !== undefined) {
    config.primarySignatoryTitle = cleanText(rawInput.primarySignatoryTitle, 48, config.primarySignatoryTitle);
  }
  if (rawInput.secondarySignatoryName !== undefined) {
    config.secondarySignatoryName = cleanText(rawInput.secondarySignatoryName, 48, config.secondarySignatoryName);
  }
  if (rawInput.secondarySignatoryTitle !== undefined) {
    config.secondarySignatoryTitle = cleanText(rawInput.secondarySignatoryTitle, 48, config.secondarySignatoryTitle);
  }

  return { config, rejectedFields };
}

/**
 * Validate customization strictly when rejecting forbidden protected-field overrides on API endpoints.
 */
export function assertNoProtectedOverrides(rawInput?: Record<string, unknown> | null): string[] {
  if (!rawInput || typeof rawInput !== 'object') return [];
  const protectedSet = new Set(PROTECTED_TEMPLATE_FIELDS);
  return Object.keys(rawInput).filter((key) => protectedSet.has(key));
}
