import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { createElement } from "react";
import { headers } from "next/headers";
import { afterAll, afterEach, expect, test, vi } from "vitest";
import ProtectedLayout from "@/app/(protected)/layout";
import { GET, POST } from "@/app/api/auth/[...all]/route";
import Home from "@/app/page";
import { isAdminUser, requireAdmin } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { bookingSessions, testPrisma } from "../support/booking-fixture";

vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect(location: string): never {
    throw new Error(location);
  },
}));

const baseURL = process.env.BETTER_AUTH_URL!;
const googleTokenURL = "https://oauth2.googleapis.com/token";
const googleKeyURL = "https://www.googleapis.com/oauth2/v3/certs";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

afterAll(async () => {
  await Promise.all([testPrisma.$disconnect(), prisma.$disconnect()]);
});

async function createUser(isAdmin = false) {
  const id = randomUUID();
  return testPrisma.user.create({
    data: { id, name: "Usuário de teste", email: `${id}@ufpe.br`, emailVerified: true, isAdmin },
  });
}

function authRequest(path: string, options?: RequestInit) {
  return new Request(new URL(`/api/auth/${path}`, baseURL), options);
}

function requestCookies(response: Response) {
  return response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
}

function mockGoogleTokenExchange(profile: {
  subject: string;
  email: string;
  verified: boolean;
  hostedDomain: string;
  nonce?: string;
}) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const keyId = "gira-test-google-key";
  const issuedAt = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", kid: keyId };
  const claims = {
    iss: "https://accounts.google.com",
    aud: process.env.GOOGLE_CLIENT_ID,
    sub: profile.subject,
    name: "Pessoa de teste",
    email: profile.email,
    email_verified: profile.verified,
    hd: profile.hostedDomain,
    nonce: profile.nonce,
    iat: issuedAt,
    exp: issuedAt + 300,
  };
  const unsigned = [header, claims]
    .map((value) => Buffer.from(JSON.stringify(value)).toString("base64url"))
    .join(".");
  const signature = sign("RSA-SHA256", Buffer.from(unsigned), privateKey).toString("base64url");
  const fetchGoogle = vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === googleTokenURL) {
      return Response.json({
        access_token: "google-test-access-token",
        token_type: "Bearer",
        expires_in: 300,
        id_token: `${unsigned}.${signature}`,
      });
    }
    if (url === googleKeyURL) {
      return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: keyId }] });
    }
    throw new Error(`Chamada externa inesperada no teste: ${url}`);
  });
  vi.stubGlobal("fetch", fetchGoogle);
  return fetchGoogle;
}

async function startGoogleSignIn() {
  const response = await POST(authRequest("sign-in/social", {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseURL },
    body: JSON.stringify({
      provider: "google",
      callbackURL: "/dashboard",
      errorCallbackURL: "/login",
    }),
  }));
  expect(response.status).toBe(200);
  const { url } = await response.json();
  const authorizationURL = new URL(url);
  expect(authorizationURL.origin).toBe("https://accounts.google.com");
  expect(authorizationURL.searchParams.get("hd")).toBe("ufpe.br");
  expect(authorizationURL.searchParams.get("prompt")).toBe("select_account");
  expect(authorizationURL.searchParams.get("redirect_uri")).toBe(`${baseURL}/api/auth/callback/google`);
  const state = authorizationURL.searchParams.get("state");
  const cookie = requestCookies(response);
  if (!state || !cookie) throw new Error("O início do OAuth deve gerar estado e um cookie.");
  const callbackQuery = new URLSearchParams({ state, code: "google-test-code" });
  return {
    nonce: authorizationURL.searchParams.get("nonce") ?? undefined,
    callback: authRequest(`callback/google?${callbackQuery}`, { headers: { cookie } }),
  };
}

test("aceita a conta institucional verificada pelo callback OAuth e cria uma sessão utilizável", async () => {
  const { nonce, callback } = await startGoogleSignIn();
  const subject = randomUUID();
  const email = `${subject}@UFPE.BR`;
  const fetchGoogle = mockGoogleTokenExchange({ subject, email, verified: true, hostedDomain: "ufpe.br", nonce });

  const response = await GET(callback);

  expect(response.status).toBe(302);
  expect(new URL(response.headers.get("location")!, baseURL).pathname).toBe("/dashboard");
  expect(fetchGoogle).toHaveBeenCalledWith(googleTokenURL, expect.objectContaining({ method: "POST" }));
  const account = await testPrisma.account.findFirstOrThrow({
    where: { providerId: "google", accountId: subject },
    include: { user: true },
  });
  expect(account.user).toMatchObject({ email: email.toLowerCase(), emailVerified: true, isAdmin: false });
  const session = await GET(authRequest("get-session", { headers: { cookie: requestCookies(response) } }));
  expect(session.status).toBe(200);
  await expect(session.json()).resolves.toMatchObject({ user: { id: account.userId } });
});

test.each([
  { name: "e-mail institucional sem verificação", domain: "ufpe.br", verified: false, hostedDomain: "ufpe.br" },
  { name: "e-mail de outro domínio", domain: "example.invalid", verified: true, hostedDomain: "ufpe.br" },
  { name: "conta de outro domínio do Google Workspace", domain: "ufpe.br", verified: true, hostedDomain: "example.invalid" },
])("recusa $name no callback OAuth sem criar conta nem sessão", async ({ domain, verified, hostedDomain }) => {
  const { nonce, callback } = await startGoogleSignIn();
  const subject = randomUUID();
  const email = `${subject}@${domain}`;
  mockGoogleTokenExchange({ subject, email, verified, hostedDomain, nonce });

  const response = await GET(callback);

  expect(response.status).toBe(302);
  const location = new URL(response.headers.get("location")!, baseURL);
  expect(location.pathname).toBe("/login");
  expect(location.searchParams.get("error")).toBeTruthy();
  expect(requestCookies(response)).not.toContain("session_token");
  await expect(testPrisma.user.findUnique({ where: { email } })).resolves.toBeNull();
  await expect(testPrisma.account.count({ where: { providerId: "google", accountId: subject } })).resolves.toBe(0);
});

test("só devolve uma sessão válida e descarta uma sessão expirada", async () => {
  const user = await createUser();
  const sessions = await bookingSessions();
  const session = await sessions.login({ userId: user.id });

  const anonymous = await GET(authRequest("get-session"));
  expect(anonymous.status).toBe(200);
  await expect(anonymous.json()).resolves.toBeNull();
  const authenticated = await GET(authRequest("get-session", { headers: session.headers }));
  expect(authenticated.status).toBe(200);
  await expect(authenticated.json()).resolves.toMatchObject({ user: { id: user.id } });

  await testPrisma.session.update({
    where: { token: session.token },
    data: { expiresAt: new Date(Date.now() - 60_000) },
  });
  const expired = await GET(authRequest("get-session", { headers: session.headers }));
  expect(expired.status).toBe(200);
  await expect(expired.json()).resolves.toBeNull();
});

test("a API de logout revoga a sessão no banco", async () => {
  const user = await createUser();
  const sessions = await bookingSessions();
  const session = await sessions.login({ userId: user.id });
  session.headers.set("origin", baseURL);

  const response = await POST(authRequest("sign-out", { method: "POST", headers: session.headers }));

  expect(response.status).toBe(200);
  expect(response.headers.getSetCookie()).toEqual(expect.arrayContaining([
    expect.stringMatching(/session_token=;.*Max-Age=0/i),
  ]));
  await expect(testPrisma.session.findUnique({ where: { token: session.token } })).resolves.toBeNull();
});

test("a página inicial e o layout protegido respeitam a sessão", async () => {
  const content = createElement("p", null, "Área protegida");
  vi.mocked(headers).mockResolvedValue(new Headers());
  await expect(Home()).rejects.toThrow("/login");
  await expect(ProtectedLayout({ children: content })).rejects.toThrow("/login");

  const user = await createUser();
  const sessions = await bookingSessions();
  vi.mocked(headers).mockResolvedValue(await sessions.getAuthHeaders({ userId: user.id }));
  await expect(Home()).rejects.toThrow("/dashboard");
  await expect(ProtectedLayout({ children: content })).resolves.toBe(content);
});

test("a administração só é liberada para uma sessão de administrador", async () => {
  const regular = await createUser();
  const admin = await createUser(true);
  const sessions = await bookingSessions();
  await expect(isAdminUser(randomUUID())).resolves.toBe(false);
  await expect(isAdminUser(regular.id)).resolves.toBe(false);
  await expect(isAdminUser(admin.id)).resolves.toBe(true);

  vi.mocked(headers).mockResolvedValue(new Headers());
  await expect(requireAdmin()).rejects.toThrow("/login");
  vi.mocked(headers).mockResolvedValue(await sessions.getAuthHeaders({ userId: regular.id }));
  await expect(requireAdmin()).rejects.toThrow("/dashboard");
  vi.mocked(headers).mockResolvedValue(await sessions.getAuthHeaders({ userId: admin.id }));
  await expect(requireAdmin()).resolves.toMatchObject({ user: { id: admin.id } });
});
