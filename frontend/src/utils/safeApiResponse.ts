export interface ParsedApiEnvelope<T> {
  success: boolean;
  status?: string;
  certificate?: T | null;
  data?: T;
  message?: string;
  error?: {
    code?: string;
    details?: unknown;
  };
  timestamp?: string;
}

function defaultMessageForStatus(status: number): string {
  switch (status) {
    case 400:
      return 'Invalid verification request. Please check the uploaded file or input.';
    case 404:
      return 'Verification endpoint or certificate record was not found.';
    case 413:
      return 'Uploaded file is too large. Please upload a smaller image or PDF (max 10 MB).';
    case 422:
      return 'No readable QR code could be detected in the uploaded image.';
    case 429:
      return 'Too many verification requests. Please wait a moment and try again.';
    case 502:
    case 503:
    case 504:
      return 'Verification backend service is temporarily unavailable. Please ensure the backend server is running.';
    default:
      return status >= 500
        ? `Server error (HTTP ${status}). The verification service could not complete this request.`
        : `Verification request failed (HTTP ${status}).`;
  }
}

/**
 * Safely read and parse a Fetch API Response body exactly once.
 * Handles empty responses, HTML error pages, non-JSON Content-Type, malformed JSON,
 * and HTTP 400/404/413/422/500/502/503/504 responses without throwing raw SyntaxError.
 */
export async function parseSafeApiResponse<T>(
  res: Response,
  fallbackError = 'Verification request failed'
): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isJsonContentType =
    contentType.includes('application/json') || contentType.includes('+json');

  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    throw new Error(`Unable to read server response (HTTP ${res.status}).`);
  }

  const trimmed = rawText.trim();

  if (!trimmed) {
    throw new Error(
      res.ok
        ? 'Verification server returned an empty response. Cannot confirm certificate authenticity.'
        : defaultMessageForStatus(res.status)
    );
  }

  const looksLikeHtml =
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<HTML') ||
    contentType.includes('text/html');

  if (looksLikeHtml) {
    throw new Error(
      `Verification API returned an unexpected HTML page (HTTP ${res.status}). Ensure the backend server is running and /api is proxied correctly.`
    );
  }

  let parsed: ParsedApiEnvelope<T>;
  try {
    parsed = JSON.parse(trimmed) as ParsedApiEnvelope<T>;
  } catch {
    throw new Error(
      isJsonContentType
        ? `Verification server returned malformed JSON (HTTP ${res.status}).`
        : defaultMessageForStatus(res.status)
    );
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error(`Unexpected response format from verification server (HTTP ${res.status}).`);
  }

  if (!res.ok || parsed.success !== true) {
    throw new Error(parsed.message || defaultMessageForStatus(res.status) || fallbackError);
  }

  const payloadData = parsed.data !== undefined ? parsed.data : parsed.certificate;
  if (payloadData === undefined || payloadData === null) {
    throw new Error('Verification server response was missing certificate report data.');
  }

  return payloadData;
}

/**
 * Execute a fetch request and map network/offline errors to a clean message.
 */
export async function safeFetchJson<T>(
  url: string,
  options?: RequestInit,
  fallbackError = 'Verification request failed'
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, options);
  } catch {
    throw new Error(
      'Unable to reach the verification backend server. Check that the backend is running and accessible.'
    );
  }
  return parseSafeApiResponse<T>(res, fallbackError);
}
