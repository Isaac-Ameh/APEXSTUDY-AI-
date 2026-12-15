import fetch from 'node-fetch';

const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY || '';

export function isPaystackConfigured(): boolean {
  return Boolean(PAYSTACK_SECRET_KEY && !PAYSTACK_SECRET_KEY.startsWith('MY_'));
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
    amount: number;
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
  if (!isPaystackConfigured()) {
    throw new Error('PAYSTACK_SECRET_KEY is not configured in backend environment variables.');
  }

  const res = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email: params.email,
      amount: params.amountNgn * 100, // Paystack expects amount in kobo
      reference: params.reference,
      callback_url: params.callbackUrl,
      metadata: params.metadata || {},
    }),
  });

  const data = (await res.json()) as PaystackInitializeResponse;
  return data;
}

export async function verifyPaystackTransaction(reference: string): Promise<PaystackVerifyResponse> {
  if (!isPaystackConfigured()) {
    throw new Error('PAYSTACK_SECRET_KEY is not configured in backend environment variables.');
  }

  const res = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
    },
  });

  const data = (await res.json()) as PaystackVerifyResponse;
  return data;
}
