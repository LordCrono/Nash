export const NEON_AUTH_BASE_URL = "https://ep-old-tooth-beb599px.neonauth.c-9.us-east-2.aws.neon.tech/neondb/auth";
export const NASH_OWNER_EMAIL = "craftg131@gmail.com";

export async function sendOwnerOtp(origin) {
  return fetch(NEON_AUTH_BASE_URL + "/email-otp/send-verification-otp", {
    method: "POST",
    headers: { "content-type": "application/json", origin, accept: "application/json" },
    body: JSON.stringify({ email: NASH_OWNER_EMAIL, type: "sign-in" }),
  });
}

export async function verifyOwnerOtp(origin, otp) {
  return fetch(NEON_AUTH_BASE_URL + "/email-otp/check-verification-otp", {
    method: "POST",
    headers: { "content-type": "application/json", origin, accept: "application/json" },
    body: JSON.stringify({ email: NASH_OWNER_EMAIL, type: "sign-in", otp }),
  });
}

export async function probeNeonAuth() {
  try {
    const response = await fetch(NEON_AUTH_BASE_URL + "/ok", { method: "GET", headers: { accept: "application/json" } });
    return response.ok;
  } catch { return false; }
}
