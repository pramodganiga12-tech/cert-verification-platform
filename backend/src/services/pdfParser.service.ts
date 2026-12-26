import { PDFParse } from 'pdf-parse';

export interface PdfMetadataInfo {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
  creator?: string;
  producer?: string;
  creationDate?: string;
  pageCount: number;
}

export interface PdfAnalysisResult {
  isValid: boolean;
  extractedText: string;
  isScannedLikely: boolean;
  metadata?: PdfMetadataInfo;
  rejectionReason?: string;
  detectedStudentName?: string;
  detectedStudentIdentifier?: string;
  detectedDegree?: string;
  detectedProgram?: string;
  detectedCertificateNumber?: string;
  detectedIssueDate?: string;
  detectedGrade?: string;
}

const ACADEMIC_KEYWORDS = [
  'CERTIFICATE',
  'DEGREE',
  'DIPLOMA',
  'UNIVERSITY',
  'INSTITUTE',
  'BACHELOR',
  'MASTER',
  'DOCTOR',
  'COLLEGE',
  'AWARDED',
  'COMPLETED',
  'ACADEMIC',
  'PASSED',
  'STATEMENT OF MARKS',
  'TRANSCRIPT',
  'GRADUATE',
];

function extractHeuristicFields(text: string) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  let detectedStudentName: string | undefined;
  let detectedStudentIdentifier: string | undefined;
  let detectedDegree: string | undefined;
  let detectedProgram: string | undefined;
  let detectedCertificateNumber: string | undefined;
  let detectedIssueDate: string | undefined;
  let detectedGrade: string | undefined;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (!detectedStudentName && /this is to certify that/i.test(line)) {
      const inline = line.replace(/.*this is to certify that/i, '').trim();
      if (inline.length >= 2) {
        detectedStudentName = inline.replace(/\s+has\s+completed.*/i, '').trim();
      } else if (lines[i + 1]) {
        detectedStudentName = lines[i + 1].trim();
      }
    }

    if (!detectedStudentIdentifier) {
      const idMatch = line.match(/(?:student\s*id|roll\s*(?:no|number)?|usn|holder\s*id)\s*[:#-]\s*([A-Za-z0-9_-]{4,24})/i);
      if (idMatch?.[1]) {
        detectedStudentIdentifier = idMatch[1].trim();
      }
    }

    if (!detectedDegree && /\b(bachelor|master|doctor|diploma|b\.?e\.?|b\.?sc\.?|m\.?tech|m\.?sc\.?|ph\.?d)\b/i.test(line)) {
      detectedDegree = line;
    }

    if (!detectedProgram) {
      const progMatch = line.match(/(?:program|department|specialization|major|in)\s*[:-]\s*(.{3,80})/i);
      if (progMatch?.[1]) {
        detectedProgram = progMatch[1].trim();
      } else if (/computer science|engineering|data science|artificial intelligence|information science/i.test(line) && line.length <= 90) {
        detectedProgram = line;
      }
    }

    if (!detectedCertificateNumber) {
      const certMatch = line.match(/(CERT-\d{4}-[A-Z0-9]+-[A-F0-9]+)/i);
      if (certMatch?.[1]) {
        detectedCertificateNumber = certMatch[1].toUpperCase();
      }
    }

    if (!detectedIssueDate) {
      const isoMatch = line.match(/\b(\d{4}-\d{2}-\d{2})\b/);
      const textDateMatch = line.match(/(?:issued|date)\s*[:-]?\s*([A-Za-z]+\s+\d{1,2},?\s+\d{4})/i);
      if (isoMatch?.[1]) {
        detectedIssueDate = isoMatch[1];
      } else if (textDateMatch?.[1]) {
        const parsed = new Date(textDateMatch[1]);
        if (!Number.isNaN(parsed.getTime())) {
          detectedIssueDate = parsed.toISOString().split('T')[0];
        }
      }
    }

    if (!detectedGrade) {
      const gradeMatch = line.match(/(?:grade|standing|distinction|division|cgpa)\s*[:-]\s*([A-Za-z0-9. +]{2,40})/i);
      if (gradeMatch?.[1]) {
        detectedGrade = gradeMatch[1].trim();
      }
    }
  }

  return {
    detectedStudentName,
    detectedStudentIdentifier,
    detectedDegree,
    detectedProgram,
    detectedCertificateNumber,
    detectedIssueDate,
    detectedGrade,
  };
}

export class PdfParserService {
  /**
   * Parse a real PDF buffer using pdf-parse v2 API (with plain-text fallback only for non-%PDF unit test fixtures).
   */
  static async analyzePdfBuffer(buffer: Buffer, options?: { strictPdfHeader?: boolean }): Promise<PdfAnalysisResult> {
    try {
      if (!buffer || buffer.length === 0) {
        return {
          isValid: false,
          extractedText: '',
          isScannedLikely: false,
          rejectionReason: 'Empty file buffer or corrupted PDF file',
        };
      }

      const startsWithPdf = buffer.subarray(0, 8).toString('latin1').includes('%PDF-');
      let text = '';
      let metadata: PdfMetadataInfo | undefined;

      if (startsWithPdf) {
        const parser = new PDFParse({ data: buffer });
        try {
          const textResult = await parser.getText();
          text = (textResult.text || '').trim();
          const infoResult = await parser.getInfo();
          const rawInfo = (infoResult.info || {}) as Record<string, unknown>;
          metadata = {
            title: typeof rawInfo.Title === 'string' ? rawInfo.Title : undefined,
            author: typeof rawInfo.Author === 'string' ? rawInfo.Author : undefined,
            subject: typeof rawInfo.Subject === 'string' ? rawInfo.Subject : undefined,
            keywords: typeof rawInfo.Keywords === 'string' ? rawInfo.Keywords : undefined,
            creator: typeof rawInfo.Creator === 'string' ? rawInfo.Creator : undefined,
            producer: typeof rawInfo.Producer === 'string' ? rawInfo.Producer : undefined,
            creationDate: typeof rawInfo.CreationDate === 'string' ? rawInfo.CreationDate : undefined,
            pageCount: infoResult.total || 0,
          };
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          return {
            isValid: false,
            extractedText: '',
            isScannedLikely: false,
            rejectionReason: `Corrupted or unreadable PDF document: ${msg}`,
          };
        } finally {
          await parser.destroy();
        }
      } else if (options?.strictPdfHeader) {
        return {
          isValid: false,
          extractedText: '',
          isScannedLikely: false,
          rejectionReason: 'Invalid file format: missing %PDF- header signature',
        };
      } else {
        // Legacy unit-test compatibility for plain text buffers passed to analyzePdfBuffer
        text = buffer.toString('utf-8').trim();
      }

      const meaningfulChars = text.replace(/--\s*\d+\s+of\s+\d+\s*--/gi, '').replace(/\s+/g, '');
      const isScannedLikely = startsWithPdf && meaningfulChars.length < 30;
      const upperText = text.toUpperCase();
      const matches = ACADEMIC_KEYWORDS.filter((kw) => upperText.includes(kw));

      // Do not reject scanned PDFs before OCR runs; only reject text-rich non-academic docs
      if (!isScannedLikely && matches.length < 1 && text.length > 30) {
        return {
          isValid: false,
          extractedText: text,
          isScannedLikely: false,
          metadata,
          rejectionReason: 'Unsupported Standard: Document does not match required academic certificate format keywords',
        };
      }

      return {
        isValid: true,
        extractedText: text,
        isScannedLikely,
        metadata,
        ...extractHeuristicFields(text),
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        isValid: false,
        extractedText: '',
        isScannedLikely: false,
        rejectionReason: `Unexpected validation error: ${msg}`,
      };
    }
  }

  /**
   * Re-extract candidate fields from OCR text after scanning an image-only PDF.
   */
  static extractFieldsFromText(text: string) {
    return extractHeuristicFields(text);
  }
}
