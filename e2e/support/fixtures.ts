import { hashPassword, prisma, uid } from "./sessions.ts";

export function createUser(options: { name?: string; isAdmin?: boolean } = {}) {
  const id = `u-${uid()}-${uid()}`;
  return prisma.user.create({
    data: { id, name: options.name ?? "Usuário E2E", email: `${id}@ufpe.br`, emailVerified: true, isAdmin: options.isAdmin ?? false },
  });
}

// A coordination with a manager and one available room, another coordination with its own manager, and a requester.
export async function createBookingFixture() {
  const id = uid();
  const requester = await createUser({ name: "Solicitante" });
  const manager = await createUser({ name: `Gestor de Design ${id}` });
  const otherManager = await createUser({ name: `Gestor de Letras ${id}` });
  const coordination = await prisma.coordination.create({
    data: {
      name: `Design ${id}`,
      managerAssignments: { create: { managerId: manager.id } },
      resources: { create: { name: `Sala 12 ${id}`, description: "Sala de teste" } },
    },
    include: { resources: true },
  });
  const otherCoordination = await prisma.coordination.create({
    data: { name: `Letras ${id}`, managerAssignments: { create: { managerId: otherManager.id } } },
  });
  return { id, requester, manager, otherManager, coordination, otherCoordination, resource: coordination.resources[0]! };
}

export function futurePeriod() {
  const startsAt = new Date();
  startsAt.setUTCDate(startsAt.getUTCDate() + 2);
  startsAt.setUTCHours(13, 0, 0, 0);
  return { startsAt, endsAt: new Date(startsAt.getTime() + 60 * 60 * 1000) };
}

// A verified institutional user that can sign in with e-mail and password.
export async function createPasswordUser(password: string) {
  const user = await createUser({ name: "Pessoa com Senha" });
  await prisma.account.create({
    data: { id: `acc-${user.id}`, accountId: user.id, providerId: "credential", userId: user.id, password: await hashPassword(password) },
  });
  return user;
}
