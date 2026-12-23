import { Injectable } from '@angular/core';
import { errorCode } from '../api-error';

export interface User {
  userId: string;
  email: string;
  createdAt: string;
}
export interface Challenge {
  nonce: string;
  clientId: string;
}
export interface Grant {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: User;
}

export class AuthFailure extends Error {
  constructor(
    readonly status: number,
    readonly code = '',
  ) {
    super('Authentication request failed');
  }
}

@Injectable({ providedIn: 'root' })
export class AuthApi {
  private async request(path: string, body?: object, token?: string): Promise<unknown> {
    const options: RequestInit = {
      method: body ? 'POST' : 'GET',
      credentials: body ? 'same-origin' : 'omit',
      // POSTs send JSON; any call given a token also sends it (GET /me, POST /logout-all).
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    };
    const response = await fetch('/api/v1/auth/' + path, options);
    if (!response.ok) throw new AuthFailure(response.status, await errorCode(response));
    return response.status === 204 ? null : response.json();
  }

  async challenge(): Promise<Challenge> {
    const data = (await this.request('google/challenge', {})) as Challenge;
    if (
      !/^[A-Za-z0-9_-]{43}$/.test(data?.nonce) ||
      !/^[a-zA-Z0-9-]+\.apps\.googleusercontent\.com$/.test(data?.clientId)
    )
      throw new AuthFailure(502);
    return data;
  }

  login(idToken: string, nonce: string) {
    return this.exchange('google', { idToken, nonce });
  }
  refresh() {
    return this.exchange('refresh', {});
  }
  async logout() {
    await this.request('logout', {});
  }
  // Revokes every session of this user (all devices); also clears this browser's cookie.
  async logoutAll(token: string) {
    await this.request('logout-all', {}, token);
  }

  private async exchange(path: 'google' | 'refresh', body: object): Promise<Grant> {
    const data = (await this.request(path, body)) as Grant;
    if (
      data?.tokenType !== 'Bearer' ||
      typeof data.accessToken !== 'string' ||
      !data.accessToken ||
      !Number.isSafeInteger(data.expiresIn) ||
      data.expiresIn <= 0 ||
      !data.user?.userId
    )
      throw new AuthFailure(502);
    return data;
  }
  async me(token: string): Promise<User> {
    const data = (await this.request('me', undefined, token)) as User;
    if (
      typeof data?.userId !== 'string' ||
      !data.userId ||
      typeof data.email !== 'string' ||
      !data.email ||
      typeof data.createdAt !== 'string'
    )
      throw new AuthFailure(502);
    return data;
  }
}
