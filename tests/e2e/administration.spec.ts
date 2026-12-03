import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { BrowserContext } from "@playwright/test";
import { createAdministrator } from "../support/admin-fixture";
import { bookingSessions, createBookingFixture, testPrisma } from "../support/booking-fixture";

test.afterAll(async () => {
  await testPrisma.$disconnect();
});

async function signInAs(context: BrowserContext, userId: string) {
  const sessions = await bookingSessions();
  await context.clearCookies();
  await context.addCookies(await sessions.getCookies({ userId }));
}

test("administra coordenação e acessos de gestores pelo painel", async ({ page, context }) => {
  const administrator = await createAdministrator();
  const { managerId, otherManagerId, requesterId } = await createBookingFixture();
  // The fixture's other manager has the id "outro-gestor-<id>", whose e-mail contains the searched one.
  await testPrisma.user.update({ where: { id: otherManagerId }, data: { email: `letras-${randomUUID()}@ufpe.br` } });
  const manager = await testPrisma.user.findUniqueOrThrow({ where: { id: managerId } });

  await page.goto("/admin/spaces");
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
  await signInAs(context, requesterId);
  await page.goto("/admin/spaces");
  await expect(page).toHaveURL(/\/dashboard$/);

  await signInAs(context, administrator.id);
  await page.goto("/admin/spaces");
  await expect(page.getByRole("heading", { name: "Coordenações e gerentes" })).toBeVisible();

  const newName = `Oficina ${administrator.id}`;
  const create = page.getByRole("button", { name: "Criar coordenação" });
  await page.locator("form").filter({ has: create }).getByLabel("Nome da coordenação").fill(newName);
  await create.click();
  await expect(page.getByRole("status").filter({ hasText: "Coordenação criada." })).toBeVisible();

  const updatedName = `Renomeada ${administrator.id}`;
  const coordination = page.getByRole("region", { name: newName, exact: true });
  await coordination.getByLabel("Nome da coordenação").fill(updatedName);
  await coordination.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Coordenação atualizada." })).toBeVisible();

  const managerSearch = page.getByRole("region", { name: "Atribuir gerente" });
  const managerList = page.getByRole("region", { name: "Gerentes desta coordenação" });
  const searchField = managerSearch.getByRole("searchbox");
  await searchField.fill(manager.email.toUpperCase());
  await managerSearch.getByRole("button", { name: "Buscar" }).click();
  await managerSearch.getByRole("button", { name: `Atribuir ${manager.name} como gerente` }).click();
  await expect(page.getByRole("status").filter({ hasText: "Gerente atribuído à coordenação." })).toBeVisible();
  await expect(managerList.getByText(manager.email)).toBeVisible();

  await searchField.fill(manager.email);
  await managerSearch.getByRole("button", { name: "Buscar" }).click();
  await expect(managerSearch.getByText("Nenhum usuário disponível encontrado.")).toBeVisible();
  await managerList.getByRole("button", { name: `Remover ${manager.name} desta coordenação` }).click();
  await expect(page.getByRole("status").filter({ hasText: "Acesso de gerente removido para esta coordenação." })).toBeVisible();
  await expect(managerList.getByText("Nenhum gerente atribuído.")).toBeVisible();

  await page.getByText("Arquivar coordenação", { exact: true }).click();
  await page.getByRole("button", { name: "Confirmar arquivamento" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Coordenação arquivada." })).toBeVisible();
  await page.getByRole("button", { name: "Restaurar coordenação" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Coordenação restaurada." })).toBeVisible();

  await page.getByText("Excluir coordenação permanentemente", { exact: true }).click();
  await page.getByRole("button", { name: "Confirmar exclusão permanente" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Coordenação e recursos sem reservas excluídos." })).toBeVisible();
  await expect(page.getByText(updatedName, { exact: true })).toHaveCount(0);
});

test("gestor cadastra, edita e exclui sala, e o catálogo aplica os filtros", async ({ page, context }) => {
  const { coordination, managerId, otherManagerId, requesterId } = await createBookingFixture();
  const otherName = `Sala de outra coordenação ${managerId}`;
  const otherCoordination = await testPrisma.coordination.findFirstOrThrow({
    where: { managerAssignments: { some: { managerId: otherManagerId } } },
  });
  await testPrisma.resource.create({
    data: { coordinationId: otherCoordination.id, name: otherName, description: "Sala disponível" },
  });
  const archivedName = `Sala arquivada ${managerId}`;
  await testPrisma.coordination.create({
    data: {
      name: `Coordenação arquivada ${managerId}`,
      isActive: false,
      resources: { create: { name: archivedName, description: "Fora do catálogo" } },
    },
  });

  await signInAs(context, requesterId);
  await page.goto("/resources/manage");
  await expect(page).toHaveURL(/\/resources$/);
  await expect(page.getByRole("link", { name: "Gerenciar recursos" })).toHaveCount(0);

  await signInAs(context, managerId);
  await page.goto("/resources/manage");
  await expect(page.getByRole("heading", { name: "Gerenciar recursos" })).toBeVisible();
  await expect(page.getByRole("heading", { name: otherName })).toHaveCount(0);

  const name = `Sala de ensaio ${managerId}`;
  const create = page.getByRole("region", { name: `Cadastrar recurso para ${coordination.name}` });
  await create.getByLabel("Nome", { exact: true }).fill(name);
  await create.getByLabel("Descrição", { exact: true }).fill("Sala de música");
  await create.getByRole("combobox", { name: /^Condição inicial/ }).selectOption("IN_MAINTENANCE");
  await create.getByRole("button", { name: "Cadastrar", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Recurso cadastrado." })).toBeVisible();

  const openEditor = page.getByRole("button", { name: `Editar nome e descrição de ${name}` });
  const saveEdit = page.getByRole("button", { name: "Salvar alterações" });
  const edit = page.locator("form").filter({ has: saveEdit });
  await openEditor.click();
  await edit.getByLabel("Nome", { exact: true }).fill("Rascunho descartado");
  await edit.getByRole("button", { name: "Cancelar" }).click();
  await openEditor.click();
  await expect(edit.getByLabel("Nome", { exact: true })).toHaveValue(name);
  await page.getByRole("button", { name: `Fechar edição de ${name}` }).click();

  const updatedName = `Estúdio ${managerId}`;
  await openEditor.click();
  await edit.getByLabel("Nome", { exact: true }).fill(updatedName);
  await edit.getByLabel("Descrição").fill("Estúdio de música");
  await saveEdit.click();
  await expect(page.getByRole("status").filter({ hasText: "Informações do recurso atualizadas." })).toBeVisible();

  const resource = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: updatedName }) });
  await resource.getByRole("combobox", { name: /^Condição operacional/ }).selectOption("BROKEN");
  await resource.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Condição operacional atualizada." })).toBeVisible();

  await page.goto("/resources");
  await expect(page.getByRole("heading", { name: otherName })).toBeVisible();
  await expect(page.getByRole("heading", { name: archivedName })).toHaveCount(0);

  const filters = page.getByRole("form", { name: "Filtrar recursos" });
  await filters.getByRole("combobox", { name: /^Coordenação/ }).selectOption(coordination.id);
  await filters.getByRole("combobox", { name: /^Condição operacional/ }).selectOption("BROKEN");
  await filters.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page.getByRole("heading", { name: updatedName })).toBeVisible();
  await expect(page.getByRole("heading", { name: otherName })).toHaveCount(0);

  await filters.getByRole("combobox", { name: /^Condição operacional/ }).selectOption("IN_MAINTENANCE");
  await filters.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page.getByRole("heading", { name: "Nenhum recurso encontrado" })).toBeVisible();
  await filters.getByRole("link", { name: "Limpar" }).click();
  await expect(page.getByRole("heading", { name: otherName })).toBeVisible();

  await page.goto("/resources/manage");
  await resource.getByText("Excluir recurso", { exact: true }).click();
  await resource.getByRole("button", { name: "Confirmar exclusão", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Recurso excluído." })).toBeVisible();
  await expect(page.getByRole("heading", { name: updatedName })).toHaveCount(0);
});
