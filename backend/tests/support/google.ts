import { generateKeyPairSync, sign } from "node:crypto";
import { vi } from "vitest";
import { testEnv } from "../integration/helpers.js";

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_KEYS_URL = "https://www.googleapis.com/oauth2/v3/certs";

export interface GoogleProfile {
  subject: string;
  email: string;
  verified: boolean;
  hostedDomain?: string;
  nonce?: string;
  name?: string;
}

// Mocks Google's token and key endpoints; the id_token is signed with an RSA key generated here.
export function mockGoogleTokenExchange(profile: GoogleProfile) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const keyId = "gira-test-google-key";
  const issuedAt = Math.floor(Date.now() / 1000);
  const claims = {
    iss: "https://accounts.google.com",
    aud: testEnv.GOOGLE_CLIENT_ID,
    sub: profile.subject,
    name: profile.name ?? "Pessoa de teste",
    email: profile.email,
    email_verified: profile.verified,
    hd: profile.hostedDomain,
    nonce: profile.nonce,
    iat: issuedAt,
    exp: issuedAt + 300,
  };
  const unsigned = [{ alg: "RS256", kid: keyId }, claims]
    .map((value) => Buffer.from(JSON.stringify(value)).toString("base64url"))
    .join(".");
  const signature = sign("RSA-SHA256", Buffer.from(unsigned), privateKey).toString("base64url");
  const idToken = `${unsigned}.${signature}`;

  const fetchGoogle = vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === GOOGLE_TOKEN_URL) {
      return Response.json({
        access_token: "google-test-access-token",
        refresh_token: "google-test-refresh-token",
        token_type: "Bearer",
        expires_in: 300,
        id_token: idToken,
      });
    }
    if (url === GOOGLE_KEYS_URL) {
      return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: keyId }] });
    }
    throw new Error(`Unexpected external call in test: ${url}`);
  });
  vi.stubGlobal("fetch", fetchGoogle);
  return { fetchGoogle, idToken };
}
