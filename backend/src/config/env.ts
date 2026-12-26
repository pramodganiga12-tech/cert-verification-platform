import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const NODE_ENV = process.env.NODE_ENV || 'development';
const isProduction = NODE_ENV === 'production';

const DEV_JWT_SECRET = 'super_secret_jwt_key_change_in_production_32chars';
const DEV_REFRESH_SECRET = 'super_secret_refresh_jwt_key_change_in_production';
const DEV_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

export const env = {
  NODE_ENV,
  IS_PRODUCTION: isProduction,
  PORT: parseInt(process.env.PORT || '5000', 10),
  API_PREFIX: process.env.API_PREFIX || '/api',
  JWT_SECRET: process.env.JWT_SECRET || (isProduction ? '' : DEV_JWT_SECRET),
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '24h',
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || (isProduction ? '' : DEV_REFRESH_SECRET),
  JWT_REFRESH_EXPIRES_IN: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  CERTIFICATE_ENCRYPTION_KEY: process.env.CERTIFICATE_ENCRYPTION_KEY || (isProduction ? '' : DEV_ENCRYPTION_KEY),
  DATABASE_PATH: process.env.DATABASE_PATH || './database/platform.sqlite',
  BLOCKCHAIN_RPC_URL: process.env.BLOCKCHAIN_RPC_URL || 'http://127.0.0.1:8545',
  BLOCKCHAIN_PRIVATE_KEY:
    process.env.BLOCKCHAIN_PRIVATE_KEY ||
    process.env.PRIVATE_KEY ||
    (isProduction ? '' : '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80'),
  CONTRACT_ADDRESS: process.env.CONTRACT_ADDRESS || '0x0000000000000000000000000000000000000000',
  BLOCKCHAIN_EXPECTED_CHAIN_ID: process.env.BLOCKCHAIN_EXPECTED_CHAIN_ID
    ? parseInt(process.env.BLOCKCHAIN_EXPECTED_CHAIN_ID, 10)
    : undefined,
  BLOCKCHAIN_STRICT: process.env.BLOCKCHAIN_STRICT === 'true' || isProduction,
  IPFS_API_URL: (process.env.IPFS_API_URL || 'http://127.0.0.1:5001').replace(/\/+$/, ''),
  IPFS_GATEWAY_URL: (process.env.IPFS_GATEWAY_URL || 'http://127.0.0.1:8080').replace(/\/+$/, ''),
  IPFS_STRICT: process.env.IPFS_STRICT === 'true' || isProduction,
  PINATA_JWT: process.env.PINATA_JWT || '',
  PINATA_API_KEY: process.env.PINATA_API_KEY || '',
  PINATA_SECRET_KEY: process.env.PINATA_SECRET_KEY || '',
  PINATA_GATEWAY_URL: (process.env.PINATA_GATEWAY_URL || 'https://gateway.pinata.cloud').replace(/\/+$/, ''),
  PUBLIC_APP_URL: (process.env.PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, ''),
  ALLOWED_VERIFY_ORIGINS: (
    process.env.ALLOWED_VERIFY_ORIGINS ||
    `${process.env.PUBLIC_APP_URL || 'http://localhost:3000'},http://localhost:3000,http://127.0.0.1:3000`
  )
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, '').toLowerCase())
    .filter(Boolean),
};
