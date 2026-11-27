import { randomUUID } from "node:crypto";
import { testPrisma } from "./booking-fixture";

export async function createAdministrator() {
  const id = `admin-${randomUUID()}`;
  return testPrisma.user.create({
    data: { id, name: "Administrador", email: `${id}@ufpe.br`, emailVerified: true, isAdmin: true },
  });
}
