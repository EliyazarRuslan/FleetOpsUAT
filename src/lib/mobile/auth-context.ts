/* Mobile auth context + consumer hook — separate from auth.tsx so the
 * provider file exports only a component (React Fast Refresh boundary). */

import { createContext, useContext } from 'react';
import type { LoginResponse, MobileUser } from './types';

export interface MobileAuthState {
  user: MobileUser | null;
  /** True until the initial token-restore check completes. */
  loading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  /** Exchange an Azure AD id_token for a mobile session (Microsoft SSO). */
  loginWithSso: (idToken: string) => Promise<void>;
  /** Apply a session minted elsewhere (e.g. the SSO redirect callback). */
  setSession: (session: LoginResponse) => void;
  logout: () => void;
}

export const MobileAuthContext = createContext<MobileAuthState | null>(null);

export function useMobileAuth(): MobileAuthState {
  const ctx = useContext(MobileAuthContext);
  if (!ctx) {
    throw new Error('useMobileAuth must be used within MobileAuthProvider');
  }
  return ctx;
}
