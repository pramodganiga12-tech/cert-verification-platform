import type { VercelRequest, VercelResponse } from '@vercel/node';

/**
 * Serverless API stub — mock authentication and fake AUTHENTIC verification responses
 * have been intentionally removed. Deploy the Express backend with a live EVM node
 * and IPFS/Pinata storage, and configure API proxying to that backend.
 */
export default function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  return res.status(503).json({
    success: false,
    errorCode: 'BACKEND_REQUIRED',
    message:
      'Mock serverless responses are disabled for security. Point this deployment at the live CertTrust EVM backend service with configured database, EVM RPC, and IPFS/Pinata credentials.',
    timestamp: new Date().toISOString(),
  });
}
