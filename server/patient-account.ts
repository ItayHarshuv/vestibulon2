import { createHash, randomBytes } from "node:crypto";

export function patientAccountDomain() {
  return process.env.PATIENT_ACCOUNT_DOMAIN?.trim().toLowerCase() ?? "";
}

export function isPatientAccountAddress(email: string) {
  return email.split("@").at(-1) === patientAccountDomain();
}

export function hashPatientSetupCode(code: string) {
  return createHash("sha256").update(code).digest("hex");
}

export function createPatientSetupCode() {
  const code = randomBytes(18).toString("base64url");
  return {
    code,
    setupCodeHash: hashPatientSetupCode(code),
    setupCodeExpiresAt: new Date(Date.now() + 15 * 60_000),
  };
}
