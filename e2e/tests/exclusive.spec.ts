import { expect, test } from "@playwright/test";
import { createUser } from "../support/fixtures.ts";
import { prisma, signInAs } from "../support/sessions.ts";

// Runs alone (see playwright.config.ts): it needs to be the only admin in the database.
test.afterAll(() => prisma.$disconnect());

test("com um único administrador, a remoção dele é bloqueada na tela e pelo servidor", async ({ page, context }) => {
  await prisma.user.updateMany({ where: { isAdmin: true }, data: { isAdmin: false } });
  const only = await createUser({ name: "Único Admin", isAdmin: true });

  await signInAs(context, only.id);
  await page.goto("/admin/users");
  const remove = page.getByRole("button", { name: "Remover administrador Único Admin" });
  await expect(remove).toBeDisabled();
  await expect(page.getByText("É preciso ter outro administrador antes de remover este.")).toBeVisible();

  // The server refuses on its own, without going through the screen.
  const origin = new URL(page.url()).origin;
  const response = await context.request.delete(`/api/admin/users/${only.id}/admin`, { headers: { origin } });
  expect(response.status()).toBe(409);
  expect((await response.json()).code).toBe("LAST_ADMIN");
  expect((await prisma.user.findUniqueOrThrow({ where: { id: only.id } })).isAdmin).toBe(true);
});
