import { authClient } from '@/api/auth';
import { appParams } from '@/lib/app-params';

export class MfaError extends Error {
  constructor(message, status, retryAfter) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
  get mustSignInAgain() { return this.status === 401; }
}

export function mfaSession(challenge) {
  return {
    verify: async (code, method, rememberDevice) => {
      const { data: factors, error: factorsError } = await authClient().auth.mfa.listFactors();
      if (factorsError) throw new MfaError(factorsError.message, 400);
      const factor = factors.totp?.[0];
      if (!factor) throw new MfaError("No TOTP factor found", 400);
      
      const { data: challengeData, error: challengeError } = await authClient().auth.mfa.challenge({ factorId: factor.id });
      if (challengeError) throw new MfaError(challengeError.message, 400);
      
      const { data, error } = await authClient().auth.mfa.verify({
        factorId: factor.id,
        challengeId: challengeData.id,
        code
      });
      if (error) throw new MfaError(error.message, 400);
      return data;
    },
    sendSignInCode: async () => { throw new Error("Not implemented for TOTP"); },
    setupAuthenticator: async () => {
      const { data, error } = await authClient().auth.mfa.enroll({ factorType: 'totp' });
      if (error) throw new MfaError(error.message, 400);
      return { secret: data.totp.secret, qr_code: data.totp.qr_code, factorId: data.id };
    },
    confirmAuthenticator: async (code, rememberDevice = false) => {
       throw new Error("MFA Enrollment confirmation flow requires UI refactoring to pass factorId");
    },
    sendPhoneCode: async (phoneNumber) => { throw new Error("SMS MFA not configured"); },
    confirmPhone: async (code, rememberDevice = false) => { throw new Error("SMS MFA not configured"); },
    status: async () => {
      const { data, error } = await authClient().auth.mfa.listFactors();
      if (error) throw new MfaError(error.message, 400);
      const methods = [];
      if (data?.totp?.length > 0 && data.totp[0].status === 'verified') methods.push('totp');
      return { methods };
    },
    sendProofCode: async () => { throw new Error("Not implemented"); },
    removeMethod: async (method, code, proofMethod) => {
      // Must verify the real challenge/code against the server policy before unenroll
      const { data: factors } = await authClient().auth.mfa.listFactors();
      const factor = factors.totp?.[0];
      if (!factor) throw new MfaError("Factor not found", 400);

      const { data: challengeData, error: challengeError } = await authClient().auth.mfa.challenge({ factorId: factor.id });
      if (challengeError) throw new MfaError(challengeError.message, 400);
      
      const { error: verifyError } = await authClient().auth.mfa.verify({
        factorId: factor.id,
        challengeId: challengeData.id,
        code
      });
      if (verifyError) throw new MfaError("Invalid verification code", 400);

      const { error } = await authClient().auth.mfa.unenroll({ factorId: factor.id });
      if (error) throw new MfaError(error.message, 400);
      
      return { revoked: true };
    },
    forgetDevices: async (code, proofMethod) => { throw new Error("Not implemented"); },
  };
}

export async function signInToManageMfa(email, password) {
  const { data, error } = await authClient().auth.signInWithPassword({ email, password });
  if (error) throw new MfaError(error.message, 400);
  return data;
}

export async function resumeMfa() {
  const { data, error } = await authClient().auth.getSession();
  if (error || !data.session) return null;
  
  const { data: aal } = await authClient().auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal && aal.currentLevel === 'aal1' && aal.nextLevel === 'aal2') {
    return { mfa_session_token: "requires_mfa" };
  }
  return { access_token: data.session.access_token };
}

export async function loadSignInOptions() {
  // Retain original fetch to backend to preserve real MFA policy
  const response = await fetch(`/api/apps/public/login-info/by-id/${appParams.appId}`);
  if (!response.ok) throw new Error('Unable to load sign-in options');
  return response.json();
}

export async function signInWithProvider(provider, returnTo, { manage = false } = {}) {
  let safePath = "/dashboard";
  try {
    const url = new URL(returnTo, window.location.origin);
    if (url.origin === window.location.origin) {
      safePath = url.pathname + url.search;
    }
  } catch (e) {}

  const { error } = await authClient().auth.signInWithOAuth({
    provider,
    options: { redirectTo: new URL(safePath, window.location.origin).href }
  });
  if (error) throw new MfaError(error.message, 400);
}

export function finishSignIn(accessToken, returnTo) {
  if (new URLSearchParams(window.location.search).get('popup') === '1' && window.opener) {
    window.opener.postMessage({ access_token: accessToken }, window.location.origin);
    window.close();
    return;
  }
  try {
    const url = new URL(returnTo, window.location.origin);
    if (url.origin !== window.location.origin) throw new Error("Cross-origin redirect blocked");
    window.location.href = url.pathname + url.search;
  } catch {
    window.location.href = "/dashboard";
  }
}
