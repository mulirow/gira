import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { pino } from "pino";
import { Writable } from "node:stream";
import { runBootstrapAdmin } from "../../src/cli/bootstrap-admin.js";
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from "../support/database.js";
import { createUser } from "../support/factories.js";
import { buildTestApp } from "./helpers.js";

const prisma = getTestPrisma();

beforeEach(() => resetDatabase(prisma));
afterAll(disconnectTestPrisma);

function capture() {
  const lines: string[] = [];
  const sink = (target: string[]) =>
    new Writable({
      write(chunk, _enc, done) {
        target.push(String(chunk));
        done();
      },
    });
  const out: string[] = [];
  const err: string[] = [];
  const logger = pino({ level: "info" }, sink(lines));
  return {
    logger,
    stdout: sink(out),
    stderr: sink(err),
    text: () => [...lines, ...out, ...err].join(""),
    out: () => out.join(""),
    err: () => err.join(""),
    logs: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

async function run(email: string, client = prisma) {
  const io = capture();
  const code = await runBootstrapAdmin(["--email", email], { prisma: client, ...io });
  return { code, ...io };
}

const markers = () => prisma.adminBootstrap.findMany();
const verified = (email: string) => createUser(prisma, { email });

describe("admin:bootstrap", () => {
  it("promotes a verified institutional user once, and stores the marker", async () => {
    const user = await verified("ana@ufpe.br");
    const result = await run("  ANA@ufpe.br ");
    expect(result.code).toBe(0);
    expect(result.out()).toContain("Administrador definido.");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).isAdmin).toBe(true);
    expect(await markers()).toMatchObject([{ id: 1, userId: user.id }]);
    expect(result.logs()).toMatchObject([{ event: "admin.bootstrapped", userId: user.id }]);
  });

  it("refuses a second run, for another user and after the first admin lost the role", async () => {
    const first = await verified("ana@ufpe.br");
    const other = await verified("bia@cin.ufpe.br");
    expect((await run("ana@ufpe.br")).code).toBe(0);

    const second = await run("bia@cin.ufpe.br");
    expect(second.code).toBe(1);
    expect(second.err()).toContain("O primeiro administrador já foi definido");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: other.id } })).isAdmin).toBe(false);

    await prisma.user.update({ where: { id: first.id }, data: { isAdmin: false } });
    expect(await prisma.user.count({ where: { isAdmin: true } })).toBe(0);
    expect((await run("bia@cin.ufpe.br")).code).toBe(1);
    expect(await prisma.user.count({ where: { isAdmin: true } })).toBe(0);
    expect(await markers()).toMatchObject([{ userId: first.id }]);
  });

  it.each(["a@sub.ufpe.br", "a@ufpe.br.evil.com", "a@ufpe.br@x.com", "a@gmail.com"])(
    "refuses %s without writing the marker, and a valid run still works",
    async (email) => {
      await createUser(prisma, { email });
      const bad = await run(email);
      expect(bad.code).toBe(1);
      expect(bad.err()).toContain("Use um e-mail @ufpe.br ou @cin.ufpe.br.");
      expect(await markers()).toEqual([]);
      await verified("ok@ufpe.br");
      expect((await run("ok@ufpe.br")).code).toBe(0);
    },
  );

  it("rolls the marker back when the user does not exist, and a valid run works afterwards", async () => {
    const missing = await run("ninguem@ufpe.br");
    expect(missing.code).toBe(1);
    expect(missing.err()).toContain("Usuário não encontrado");
    expect(await markers()).toEqual([]);

    await verified("ana@ufpe.br");
    expect((await run("ana@ufpe.br")).code).toBe(0);
  });

  it("refuses an unverified user, writing nothing", async () => {
    const user = await createUser(prisma, { email: "ana@ufpe.br" });
    await prisma.user.update({ where: { id: user.id }, data: { emailVerified: false } });
    expect((await run("ana@ufpe.br")).code).toBe(1);
    expect(await markers()).toEqual([]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).isAdmin).toBe(false);
  });

  it("lets exactly one of two simultaneous runs win", async () => {
    const ana = await verified("ana@ufpe.br");
    const bia = await verified("bia@ufpe.br");
    const results = await Promise.all([run("ana@ufpe.br"), run("bia@ufpe.br")]);
    expect(results.map((r) => r.code).sort()).toEqual([0, 1]);
    const admins = await prisma.user.findMany({ where: { isAdmin: true } });
    expect(admins).toHaveLength(1);
    expect([ana.id, bia.id]).toContain(admins[0]?.id);
    expect(await markers()).toMatchObject([{ userId: admins[0]?.id }]);
  });

  it("is closed for a database that already had an admin (backfill of the migration)", async () => {
    const sql = readFileSync(new URL("../../prisma/migrations/20261206000000_admin_bootstrap/migration.sql", import.meta.url), "utf8");
    const backfill = sql.slice(sql.indexOf('INSERT INTO "AdminBootstrap"'));
    const older = await prisma.user.create({
      data: { id: "older", name: "Antigo", email: "antigo@ufpe.br", emailVerified: true, isAdmin: true, createdAt: new Date("2020-01-01") },
    });
    await prisma.user.create({
      data: { id: "newer", name: "Novo", email: "novo@ufpe.br", emailVerified: true, isAdmin: true, createdAt: new Date("2021-01-01") },
    });
    await verified("ana@ufpe.br");
    await prisma.$executeRawUnsafe(backfill);
    expect(await markers()).toMatchObject([{ id: 1, userId: older.id }]);
    expect(await prisma.user.count({ where: { isAdmin: true } })).toBe(2);
    expect((await run("ana@ufpe.br")).code).toBe(1);
  });

  it("backfill with no admin inserts nothing", async () => {
    const sql = readFileSync(new URL("../../prisma/migrations/20261206000000_admin_bootstrap/migration.sql", import.meta.url), "utf8");
    await verified("ana@ufpe.br");
    await prisma.$executeRawUnsafe(sql.slice(sql.indexOf('INSERT INTO "AdminBootstrap"')));
    expect(await markers()).toEqual([]);
  });

  it("the database accepts only the row with id = 1", async () => {
    await expect(prisma.adminBootstrap.create({ data: { id: 2, userId: "x" } })).rejects.toThrow();
  });

  it("adds no HTTP route and leaves the OpenAPI document without it", async () => {
    const app = buildTestApp();
    await app.ready();
    expect(app.printRoutes()).not.toMatch(/bootstrap/i);
    const doc = (await app.inject({ method: "GET", url: "/openapi.json" })).json();
    expect(JSON.stringify(doc)).not.toMatch(/bootstrap/i);
  });

  it("never puts the e-mail in logs, stdout or stderr (success, each refusal and a forced error)", async () => {
    const email = "segredo.ana@ufpe.br";
    await verified(email);
    const outputs = [await run(email), await run(email), await run("segredo.fora@ufpe.br"), await run("segredo@gmail.com")];
    const broken = { adminBootstrap: { create: () => Promise.reject(new Error(`falha com ${email}`)) }, $transaction: () => Promise.reject(Object.assign(new Error(`falha com ${email}`), { code: "P1001" })) };
    outputs.push(await run(email, broken as never));
    expect(outputs.map((o) => o.code)).toEqual([0, 1, 1, 1, 1]);
    for (const output of outputs) expect(output.text()).not.toMatch(/segredo/);
    expect(outputs[4]?.logs()).toMatchObject([{ event: "admin.bootstrap_failed", errorName: "Error", errorCode: "P1001" }]);
    expect(outputs[1]?.logs()).toMatchObject([{ event: "admin.bootstrap_refused", reason: "ALREADY_DONE" }]);
  });

  it("does not touch the database on a usage error", async () => {
    const io = capture();
    const code = await runBootstrapAdmin(["--email", "a@ufpe.br", "--force"], { prisma: null as never, ...io });
    expect(code).toBe(2);
    expect(io.err()).toContain("Uso:");
  });
});
