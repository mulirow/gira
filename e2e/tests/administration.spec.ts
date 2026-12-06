import { expect, test, type Page } from "@playwright/test";
import { createBookingFixture, createUser } from "../support/fixtures.ts";
import { prisma, signInAs, uid } from "../support/sessions.ts";

test.afterAll(() => prisma.$disconnect());

test("administra coordenação e acessos de gestores pelo painel", async ({ page, context }) => {
  const admin = await createUser({ name: "Administrador", isAdmin: true });
  const { manager, requester } = await createBookingFixture();

  await page.goto("/admin/coordinations");
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
  await signInAs(context, requester.id);
  await page.goto("/admin/coordinations");
  await expect(page).toHaveURL(/\/dashboard$/);

  await signInAs(context, admin.id);
  await page.goto("/admin/coordinations");
  await expect(page.getByRole("heading", { name: "Coordenações e gestores" })).toBeVisible();

  const id = uid();
  const newName = `Oficina ${id}`;
  await page.getByRole("textbox", { name: "Nome da nova coordenação" }).fill(newName);
  await page.getByRole("button", { name: "Criar coordenação" }).click();
  await expect(page.getByText("Coordenação criada.")).toBeVisible();
  await page.getByRole("navigation", { name: "Coordenações cadastradas" }).getByRole("link", { name: new RegExp(newName) }).click();
  await expect(page.getByRole("region", { name: newName, exact: true })).toBeVisible();

  const updatedName = `Renomeada ${id}`;
  const rename = page.getByRole("form", { name: "Renomear coordenação" });
  await rename.getByLabel("Nome da coordenação").fill(updatedName);
  await rename.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Coordenação atualizada.")).toBeVisible();
  await expect(page.getByRole("region", { name: updatedName })).toBeVisible();

  const search = page.getByRole("region", { name: "Atribuir gestor" });
  await search.getByRole("searchbox", { name: "Buscar usuário por nome ou e-mail" }).fill(manager.email.toUpperCase());
  await search.getByRole("button", { name: "Buscar" }).click();
  await page.getByRole("button", { name: `Atribuir ${manager.name} como gestor` }).click();
  await expect(page.getByText("Gestor atribuído à coordenação.")).toBeVisible();
  await expect(page.getByText(manager.email)).toBeVisible();

  await search.getByRole("searchbox", { name: "Buscar usuário por nome ou e-mail" }).fill(manager.email);
  await search.getByRole("button", { name: "Buscar" }).click();
  await expect(page.getByText("Nenhum usuário disponível encontrado.")).toBeVisible();
  await page.getByRole("button", { name: `Remover ${manager.name} desta coordenação` }).click();
  await page.getByRole("button", { name: "Confirmar remoção" }).click();
  await expect(page.getByText("Acesso de gestor removido para esta coordenação.")).toBeVisible();

  await page.getByRole("button", { name: "Arquivar coordenação" }).click();
  await page.getByRole("button", { name: "Confirmar arquivamento" }).click();
  await expect(page.getByText("Coordenação arquivada.")).toBeVisible();
  await page.getByRole("button", { name: "Restaurar coordenação" }).click();
  await expect(page.getByText("Coordenação restaurada.")).toBeVisible();

  // On 390px the stacked toasts (bottom) cover this button, so a real click lands on the toast: click the element itself.
  await page.getByRole("button", { name: "Excluir coordenação permanentemente" }).dispatchEvent("click");
  await page.getByRole("button", { name: "Confirmar exclusão permanente" }).click();
  await expect(page.getByText("Coordenação e salas sem reservas excluídas.")).toBeVisible();
  await expect(page.getByText(updatedName, { exact: true })).toHaveCount(0);
});

test("gestor cadastra, edita e exclui sala, e o catálogo aplica os filtros", async ({ page, context }) => {
  const { id, coordination, manager, otherManager, requester } = await createBookingFixture();
  const otherName = `Sala de outra coordenação ${id}`;
  const otherCoordination = await prisma.coordination.findFirstOrThrow({
    where: { managerAssignments: { some: { managerId: otherManager.id } } },
  });
  await prisma.resource.create({ data: { coordinationId: otherCoordination.id, name: otherName, description: "Sala disponível" } });
  const archivedName = `Sala arquivada ${id}`;
  await prisma.coordination.create({
    data: {
      name: `Coordenação arquivada ${id}`,
      isActive: false,
      resources: { create: { name: archivedName, description: "Fora do catálogo" } },
    },
  });

  await signInAs(context, requester.id);
  await page.goto("/resources/manage");
  await expect(page).toHaveURL(/\/dashboard$/);

  await signInAs(context, manager.id);
  await page.goto("/resources/manage");
  await expect(page.getByRole("heading", { name: "Gerenciar salas" })).toBeVisible();
  await expect(page.getByText(otherName)).toHaveCount(0);

  const name = `Sala de ensaio ${id}`;
  const create = page.getByRole("form", { name: "Cadastrar sala" });
  await create.getByLabel("Nome", { exact: true }).fill(name);
  await create.getByLabel("Descrição", { exact: true }).fill("Sala de música");
  await create.getByLabel("Condição inicial").selectOption("IN_MAINTENANCE");
  await create.getByRole("button", { name: "Cadastrar" }).click();
  await expect(page.getByText("Sala cadastrada.")).toBeVisible();

  const edit = page.locator("form").filter({ has: page.getByRole("button", { name: "Salvar alterações" }) });
  await page.getByRole("button", { name: `Editar nome e descrição de ${name}` }).click();
  await edit.getByLabel("Nome", { exact: true }).fill("Rascunho descartado");
  await page.getByRole("button", { name: `Fechar edição de ${name}` }).click();
  await page.getByRole("button", { name: `Editar nome e descrição de ${name}` }).click();
  await expect(edit.getByLabel("Nome", { exact: true })).toHaveValue(name);
  await page.getByRole("button", { name: `Fechar edição de ${name}` }).click();

  const updatedName = `Estúdio ${id}`;
  await page.getByRole("button", { name: `Editar nome e descrição de ${name}` }).click();
  await edit.getByLabel("Nome", { exact: true }).fill(updatedName);
  await edit.getByLabel("Descrição").fill("Estúdio de música");
  await edit.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(page.getByText("Informações da sala atualizadas.")).toBeVisible();

  const resource = page.getByRole("listitem").filter({ hasText: updatedName });
  await resource.getByLabel(`Condição operacional de ${updatedName}`).selectOption("BROKEN");
  await resource.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(page.getByText("Condição operacional atualizada.")).toBeVisible();

  await page.goto("/resources");
  await expect(page.getByText(otherName)).toBeVisible();
  await expect(page.getByText(archivedName)).toHaveCount(0);

  const filters = page.getByRole("form", { name: "Filtrar salas" });
  await filters.getByLabel("Coordenação").selectOption(coordination.id);
  await filters.getByLabel("Condição operacional").selectOption("BROKEN");
  await expect(page.getByText(updatedName)).toBeVisible();
  await expect(page.getByText(otherName)).toHaveCount(0);
  await expect(page).toHaveURL(/operationalStatus=BROKEN/);

  await filters.getByLabel("Condição operacional").selectOption("IN_MAINTENANCE");
  await expect(page.getByText("Nenhuma sala encontrada")).toBeVisible();
  await page.getByRole("button", { name: "Limpar filtros" }).click();
  await expect(page.getByText(otherName)).toBeVisible();

  await page.goto("/resources/manage");
  await page.getByRole("button", { name: `Excluir sala ${updatedName}` }).click();
  await page.getByRole("button", { name: "Confirmar exclusão" }).click();
  await expect(page.getByText("Sala excluída.")).toBeVisible();
  await expect(page.getByText(updatedName)).toHaveCount(0);
});

// On 390px the links live in the "Menu" sheet.
async function adminsLink(page: Page) {
  await expect(page.getByRole("button", { name: "Menu do usuário" })).toBeVisible();
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  if (await menu.isVisible()) await menu.click();
  return page.getByRole("link", { name: "Administradores" });
}

test("admin concede e revoga o papel de outro usuário pela busca, e o efeito vale na próxima navegação", async ({ page, context }) => {
  const adminA = await createUser({ name: "Admin A", isAdmin: true });
  const userB = await createUser({ name: `Pessoa B ${uid()}` });

  // Nobody gets admin through the auth API (isAdmin is not an input field).
  await signInAs(context, userB.id);
  await page.goto("/dashboard");
  await expect(await adminsLink(page)).toHaveCount(0);
  const attempt = await context.request.post("/api/auth/update-user", { data: { isAdmin: true }, headers: { origin: new URL(page.url()).origin } });
  expect(attempt.status(), "o pedido passou pelo CSRF e chegou ao better-auth").not.toBe(403);
  expect((await prisma.user.findUniqueOrThrow({ where: { id: userB.id } })).isAdmin).toBe(false);

  await signInAs(context, adminA.id);
  await page.goto("/admin/users");
  await expect(page.getByRole("heading", { name: "Administradores", level: 1 })).toBeVisible();
  const search = page.getByRole("search", { name: "Buscar usuário" });
  await search.getByLabel("Buscar usuário por nome ou e-mail").fill(userB.email);
  await search.getByRole("button", { name: "Buscar" }).click();
  await page.getByRole("button", { name: `Tornar ${userB.name} administrador` }).click();
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(page.getByText("Usuário agora é administrador.")).toBeVisible();
  await expect(page.getByRole("button", { name: `Remover administrador ${userB.name}` })).toBeVisible();

  await signInAs(context, userB.id);
  await page.goto("/dashboard");
  await expect(await adminsLink(page)).toBeVisible();

  await signInAs(context, adminA.id);
  await page.goto("/admin/users");
  await page.getByRole("button", { name: `Remover administrador ${userB.name}` }).click();
  await page.getByRole("button", { name: "Confirmar remoção" }).click();
  await expect(page.getByText("Acesso de administrador removido.")).toBeVisible();

  await signInAs(context, userB.id);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Minhas solicitações", level: 1 })).toBeVisible();
  await expect(await adminsLink(page)).toHaveCount(0);
  await page.goto("/admin/users");
  await expect(page).toHaveURL(/\/dashboard$/);
});
