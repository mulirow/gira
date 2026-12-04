import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { headers } from "next/headers";
import { afterAll, beforeEach, expect, test, vi } from "vitest";
import AdminCoordinationsPage from "@/app/(protected)/admin/spaces/page";
import BookingsPage from "@/app/(protected)/bookings/page";
import DashboardPage from "@/app/(protected)/dashboard/page";
import ManageResourcesPage from "@/app/(protected)/resources/manage/page";
import ResourcesPage from "@/app/(protected)/resources/page";
import ReviewPage from "@/app/(protected)/review/page";
import RootLayout, { metadata } from "@/app/layout";
import { prisma } from "@/lib/prisma";
import { bookingSessions, createBookingFixture, futureBookingPeriod, testPrisma } from "../support/booking-fixture";

vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  redirect(location: string): never {
    throw new Error(location);
  },
}));
// Async Server Component (queries the DB itself); renderToStaticMarkup cannot suspend.
vi.mock("@/components/notifications-link", () => ({ default: () => null }));
vi.mock("next/font/google", () => ({
  Geist: () => ({ variable: "font-geist" }),
  Geist_Mono: () => ({ variable: "font-geist-mono" }),
}));

// Same day as futureBookingPeriod(), two hours later: active bookings of one resource cannot overlap.
function laterBookingPeriod() {
  const { startsAt, endsAt } = futureBookingPeriod();
  return {
    startsAt: new Date(startsAt.getTime() + 2 * 60 * 60 * 1000),
    endsAt: new Date(endsAt.getTime() + 2 * 60 * 60 * 1000),
  };
}

beforeEach(() => {
  vi.mocked(headers).mockResolvedValue(new Headers());
});

afterAll(async () => {
  await Promise.all([testPrisma.$disconnect(), prisma.$disconnect()]);
});

async function signInAs(userId: string) {
  const sessions = await bookingSessions();
  vi.mocked(headers).mockResolvedValue(await sessions.getAuthHeaders({ userId }));
}

function params(query: Record<string, string> = {}) {
  return { searchParams: Promise.resolve(query) };
}

test("define o idioma, o título e o documento do Gira", () => {
  const html = renderToStaticMarkup(<RootLayout><main>Conteúdo da página</main></RootLayout>);
  expect(metadata.title).toBe("Gira | Gestão de espaços");
  expect(html).toContain('lang="pt-BR"');
  expect(html).toContain("<main>Conteúdo da página</main>");
});

test("protege as páginas e restringe a revisão e a gestão ao papel do usuário", async () => {
  for (const page of [DashboardPage, BookingsPage, ReviewPage, ManageResourcesPage, ResourcesPage, AdminCoordinationsPage]) {
    await expect(page(params())).rejects.toThrow("/login");
  }

  const { requesterId } = await createBookingFixture();
  await signInAs(requesterId);
  await expect(ReviewPage(params())).rejects.toThrow("/dashboard");
  await expect(ManageResourcesPage(params())).rejects.toThrow("/resources");
  await expect(AdminCoordinationsPage(params())).rejects.toThrow("/dashboard");
  expect(renderToStaticMarkup(await DashboardPage(params()))).toContain("Você ainda não enviou solicitações de reserva.");
});

test("separa reservas anteriores e futuras no painel e oferece o cancelamento aplicável", async () => {
  const { requesterId, managerId, resource } = await createBookingFixture();
  await testPrisma.user.update({ where: { id: managerId }, data: { isAdmin: true } });
  await testPrisma.booking.createMany({
    data: [
      { userId: managerId, resourceId: resource.id, status: "APPROVED", ...futureBookingPeriod() },
      {
        userId: managerId,
        resourceId: resource.id,
        startsAt: "2020-01-01T10:00:00.000Z",
        endsAt: "2020-01-01T11:00:00.000Z",
        status: "CANCELED",
      },
      {
        userId: requesterId,
        resourceId: resource.id,
        status: "REJECTED",
        rejectionReason: "Justificativa privada de outro solicitante",
        ...futureBookingPeriod(),
      },
    ],
  });
  await signInAs(managerId);

  const html = renderToStaticMarkup(await DashboardPage(params({ result: "canceled" })));
  expect(html).toContain("Próximas");
  expect(html).toContain("Anteriores");
  expect(html).toContain("Solicitação cancelada");
  expect(html).toContain("Analisar solicitações");
  expect(html).toContain("Gerenciar coordenações");
  expect(html.match(/Cancelar solicitação/g)).toHaveLength(1);
  expect(html).toContain("Aprovada");
  expect(html).toContain("Cancelada");
  expect(html).not.toContain("Justificativa privada de outro solicitante");

  const blocked = renderToStaticMarkup(await DashboardPage(params({ result: "cancel-unavailable" })));
  expect(blocked).toContain("Não foi possível cancelar");

  await signInAs(requesterId);
  const rejected = renderToStaticMarkup(await DashboardPage(params()));
  expect(rejected).toContain("Justificativa privada de outro solicitante");
  expect(rejected).toContain("Nenhuma solicitação anterior.");
  expect(rejected).not.toContain("Cancelar solicitação");
});

test("mostra o feedback da reserva e limita o histórico aos vinte pedidos mais recentes", async () => {
  const { requesterId, resource, managerId, coordination } = await createBookingFixture();
  const archived = await testPrisma.coordination.create({
    data: {
      name: `Arquivada ${randomUUID()}`,
      isActive: false,
      resources: { create: { name: "Sala arquivada", description: "Indisponível" } },
    },
  });
  const oldestResource = await testPrisma.resource.create({
    data: { coordinationId: coordination.id, name: "Sala do pedido mais antigo", description: "Sala de teste" },
  });

  await signInAs(requesterId);
  expect(renderToStaticMarkup(await BookingsPage(params()))).toContain("Você ainda não enviou solicitações.");
  await testPrisma.booking.createMany({
    data: [
      {
        userId: requesterId,
        resourceId: oldestResource.id,
        startsAt: "2020-01-01T10:00:00.000Z",
        endsAt: "2020-01-01T11:00:00.000Z",
        status: "REJECTED",
        rejectionReason: "Justificativa do pedido mais antigo",
      },
      ...Array.from({ length: 20 }, (_, day) => ({
        userId: requesterId,
        resourceId: resource.id,
        startsAt: new Date(Date.UTC(2031, 0, day + 1, 10)),
        endsAt: new Date(Date.UTC(2031, 0, day + 1, 11)),
        status: day === 0 ? "REJECTED" as const : "PENDING" as const,
        rejectionReason: day === 0 ? "Justificativa do pedido recente" : null,
      })),
      { userId: managerId, resourceId: resource.id, ...futureBookingPeriod(), rejectionReason: "Pedido alheio", status: "REJECTED" },
    ],
  });

  const html = renderToStaticMarkup(await BookingsPage(params({ result: "conflict" })));
  expect(html).toContain("Não foi possível solicitar este horário");
  expect(html).toContain("Últimas 20");
  expect(html.match(/<li>/g)).toHaveLength(20);
  expect(html).toContain("Justificativa do pedido recente");
  expect(html).not.toContain("Justificativa do pedido mais antigo");
  expect(html).not.toContain("Pedido alheio");
  expect(html).not.toContain(archived.name);
});

test("a revisão mostra pendências e reservas futuras aprovadas da coordenação do gestor e apresenta o resultado da recusa", async () => {
  const { requesterId, managerId, otherManagerId, resource, coordination } = await createBookingFixture();
  await testPrisma.booking.createMany({
    data: [
      { userId: requesterId, resourceId: resource.id, ...futureBookingPeriod() },
      { userId: requesterId, resourceId: resource.id, ...laterBookingPeriod(), status: "APPROVED" },
    ],
  });

  await signInAs(otherManagerId);
  const empty = renderToStaticMarkup(await ReviewPage(params({ result: "desconhecido" })));
  expect(empty).toContain("Nenhuma solicitação pendente");
  expect(empty).not.toContain(coordination.name);
  await signInAs(managerId);
  const html = renderToStaticMarkup(await ReviewPage(params({ result: "rejected" })));
  expect(html).toContain(coordination.name);
  expect(html).toContain("Solicitação recusada");
  expect(html).toContain("2 solicitações");
  expect(html).toContain("Motivo da recusa");
  expect(html.match(/class="review-item"/g)).toHaveLength(2);
});

test("busca candidatos por nome ou e-mail e mostra ação de restaurar para coordenação arquivada", async () => {
  const { requesterId, managerId, coordination } = await createBookingFixture();
  await testPrisma.user.update({ where: { id: requesterId }, data: { isAdmin: true } });
  const candidate = await testPrisma.user.create({
    data: { id: randomUUID(), name: "Candidata de teste", email: `candidata-${randomUUID()}@ufpe.br` },
  });
  await signInAs(requesterId);

  const active = renderToStaticMarkup(await AdminCoordinationsPage(params({
    coordinationId: coordination.id,
    q: candidate.email.toUpperCase(),
    result: "manager-assigned",
  })));
  expect(active).toContain(`Atribuir ${candidate.name} como gerente`);
  expect(active).toContain(`${managerId}@ufpe.br`);
  expect(active).toContain("Gerente atribuído à coordenação.");

  const empty = renderToStaticMarkup(await AdminCoordinationsPage(params({
    coordinationId: coordination.id,
    q: randomUUID(),
  })));
  expect(empty).toContain("Nenhum usuário disponível encontrado.");

  await testPrisma.coordination.update({ where: { id: coordination.id }, data: { isActive: false } });
  const archived = renderToStaticMarkup(await AdminCoordinationsPage(params({
    coordinationId: coordination.id,
    q: candidate.email,
    result: "name-taken",
  })));
  expect(archived).toContain("Restaurar coordenação");
  expect(archived).toContain("Já existe uma coordenação com esse nome.");
  expect(archived).not.toContain(candidate.email);
});

test("filtra por coordenação e status no catálogo e restringe as salas da área de gestão", async () => {
  const { managerId, otherManagerId, coordination, resource } = await createBookingFixture();
  const broken = await testPrisma.resource.create({
    data: { coordinationId: coordination.id, name: "Sala quebrada do cenário", description: "Indisponível", operationalStatus: "BROKEN" },
  });
  const archived = await testPrisma.coordination.create({
    data: {
      name: `Coordenação arquivada ${randomUUID()}`,
      isActive: false,
      resources: { create: { name: "Sala arquivada do cenário", description: "Indisponível" } },
      managerAssignments: { create: { managerId } },
    },
  });
  await signInAs(managerId);

  const catalog = renderToStaticMarkup(await ResourcesPage(params({ coordinationId: coordination.id, operationalStatus: "BROKEN" })));
  expect(catalog).toContain(broken.name);
  expect(catalog).toContain("Novas reservas bloqueadas enquanto o recurso estiver quebrado.");
  expect(catalog).toContain("Gerenciar recursos");
  expect(catalog).not.toContain(resource.name);
  expect(catalog).not.toContain(archived.name);

  const noMatch = renderToStaticMarkup(await ResourcesPage(params({ coordinationId: coordination.id, operationalStatus: "IN_MAINTENANCE" })));
  expect(noMatch).toContain("Nenhum recurso encontrado");

  const manage = renderToStaticMarkup(await ManageResourcesPage(params({ result: "status-updated" })));
  expect(manage).toContain("Condição operacional atualizada.");
  expect(manage).toContain(broken.name);
  expect(manage).not.toContain(archived.name);

  await signInAs(otherManagerId);
  const emptyManage = renderToStaticMarkup(await ManageResourcesPage(params()));
  expect(emptyManage).toContain("Ainda não há recursos cadastrados nesta coordenação.");
  expect(emptyManage).not.toContain(broken.name);
});
