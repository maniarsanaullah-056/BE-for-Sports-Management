import { verify } from 'otplib';

const FACTOR_VALUE = /^[A-Z2-7]{32,128}$/;
const OTP_VALUE = /^[0-9]{6}$/;

/** Returns the verified counter, not just a boolean, so callers can reject reuse. */
export async function verifyMfaStep(secret, code, epochSeconds) {
  if (!FACTOR_VALUE.test(secret ?? '') || !OTP_VALUE.test(code ?? '')) return null;
  try {
    const result = await verify({ secret, token: code, epoch: epochSeconds, epochTolerance: [30, 0] });
    return result.valid && Number.isSafeInteger(result.timeStep) ? result.timeStep : null;
  } catch {
    // An invalidly provisioned secret must fail closed, not expose library errors.
    return null;
  }
}

export const isMfaConfigured = secret => FACTOR_VALUE.test(secret ?? '');
