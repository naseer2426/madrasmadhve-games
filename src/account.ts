import { createAuthClient } from 'better-auth/react';
import { usernameClient } from 'better-auth/client/plugins';

export const auth = createAuthClient({ plugins: [usernameClient()] });
export type Role = 'admin' | 'leader' | 'player';
export interface User {
  id: string;
  name: string;
  email: string;
  image: string | null;
  username: string | null;
  role: Role;
  groups: string[];
  createdAt: string;
  protectedAdmin?: boolean;
  version: number;
}
export interface Config {
  googleSignIn: boolean;
  passwordSignIn: boolean;
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...options });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: unknown; message?: unknown } | null;
    const messages: Record<number, string> = {
      401: 'Your session has ended. Sign in again.',
      403: 'You need admin access to make this change.',
      404: 'This account could not be found.',
      429: 'Too many requests. Wait a moment and try again.',
    };
    const detail = typeof body?.error === 'string' ? body.error : body?.message;
    throw new ApiError(response.status, messages[response.status] ||
      (typeof detail === 'string' && response.status < 500 ? detail : 'The request failed. Please try again.'));
  }
  return response.json();
}
