import crypto from 'crypto';
import fetch from 'node-fetch';

function getPaystackSecretKey(): string {
  const raw = (process.env.PAYSTACK_SECRET_KEY || '').trim().replace(/^["']+|["']+$/g, '');
  if (!raw || raw.startsWith('MY_')) return '';
  return raw;
}

export function isPaystackConfigured(): boolean {
  const key = getPaystackSecretKey();
  return Boolean(key && key.length >= 16);
}

export function verifyPaystackWebhookSignature(rawBody: Buffer | string, signatureHeader: string | undefined): boolean {
  const secret = getPaystackSecretKey();
  if (!secret || !signatureHeader) return false;
  const computed = crypto
    .createHmac('sha512', secret)
    .update(rawBody)
    .digest('hex');

  const a = Buffer.from(computed, 'utf8');
  const b = Buffer.from(signatureHeader.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface PaystackInitializeResponse {
  status: boolean;
  message: string;
  data?: {
    authorization_url: string;
    access_code: string;
    reference: string;
  };
}

export interface PaystackVerifyResponse {
  status: boolean;
  message: string;
  data?: {
    status: string; // 'success', 'failed'
    reference: string;
    amount: number; // kobo
    currency: string;
    channel: string;
    customer: { email: string };
    metadata?: Record<string, unknown>;
  };
}

export async function initializePaystackTransaction(params: {
  email: string;
  amountNgn: number;
  reference: string;
  callbackUrl: string;
  metadata?: Record<string, unknown>;
}): Promise<PaystackInitializeResponse> {
  const secret = getPaystackSecretKey();
  if (!secret) {
    throw new Error('PAYSTACK_SECRET_KEY is not configured in backend environment variables.');
  }

  const res = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email: params.email,
      amount: Math.round(params.amountNgn * 100), // Paystack expects amount in kobo
      currency: 'NGN',
      reference: params.reference,
      callback_url: params.callbackUrl,
      metadata: params.metadata || {},
    }),
  });

  const data = (await res.json()) as PaystackInitializeResponse;
  return data;
}

export async function verifyPaystackTransaction(reference: string): Promise<PaystackVerifyResponse> {
  const secret = getPaystackSecretKey();
  if (!secret) {
    throw new Error('PAYSTACK_SECRET_KEY is not configured in backend environment variables.');
  }

  const res = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${secret}`,
    },
  });

  const data = (await res.json()) as PaystackVerifyResponse;
  return data;
}
