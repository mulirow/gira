import type {
  CatalogFilters,
  ResourceStore,
  ResourceView,
} from "../domain/resource.js";
import { fail, ok } from "../domain/outcome.js";
import { isForeignKeyViolation, isRecordNotFound, isUniqueViolation } from "./prisma-errors.js";
import type { PrismaClient } from "./prisma-client.js";

const TRANSACTION_OPTIONS = { timeout: 5000, maxWait: 2000 };

// The select is the barrier: only these fields ever leave the repository (no managers, e-mails or bookings).
const resourceSelect = {
  id: true,
  coordinationId: true,
  name: true,
  description: true,
  operationalStatus: true,
} as const;

export function createResourceRepository(prisma: PrismaClient): ResourceStore {
  return {
    async catalog(filters: CatalogFilters) {
      const [coordinations, resources] = await Promise.all([
        prisma.coordination.findMany({
          where: { isActive: true, resources: { some: {} } },
          select: { id: true, name: true },
          orderBy: [{ name: "asc" }, { id: "asc" }],
        }),
        prisma.resource.findMany({
          // Resources of an archived coordination are never listed, even when it is the requested filter.
          where: {
            coordination: { isActive: true },
            ...(filters.coordinationId ? { coordinationId: filters.coordinationId } : {}),
            ...(filters.operationalStatus ? { operationalStatus: filters.operationalStatus } : {}),
          },
          select: { ...resourceSelect, coordination: { select: { name: true } } },
          orderBy: [{ coordination: { name: "asc" } }, { name: "asc" }, { id: "asc" }],
        }),
      ]);
      return {
        coordinations,
        resources: resources.map(({ coordination, ...resource }) => ({ ...resource, coordinationName: coordination.name })),
      };
    },

    async listManaged(coordinationIds) {
      if (coordinationIds.length === 0) return [];
      const rows = await prisma.coordination.findMany({
        where: { id: { in: [...coordinationIds] }, isActive: true },
        select: {
          id: true,
          name: true,
          resources: { select: resourceSelect, orderBy: [{ name: "asc" }, { id: "asc" }] },
        },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      });
      return rows.map(({ id, name, resources }) => ({ coordination: { id, name }, resources }));
    },

    findById(id): Promise<ResourceView | null> {
      return prisma.resource.findUnique({ where: { id }, select: resourceSelect });
    },

    // FOR SHARE blocks a concurrent archive (FOR UPDATE) until this commits, so no resource is
    // created in a coordination that is being archived.
    async create(input) {
      try {
        return await prisma.$transaction(async (tx) => {
          const rows = await tx.$queryRaw<{ isActive: boolean }[]>`
            SELECT "isActive" FROM "Coordination" WHERE id = ${input.coordinationId} FOR SHARE`;
          const coordination = rows[0];
          if (!coordination) return fail("NOT_FOUND");
          if (!coordination.isActive) return fail("COORDINATION_ARCHIVED");

          return ok(await tx.resource.create({ data: input, select: resourceSelect }));
        }, TRANSACTION_OPTIONS);
      } catch (error) {
        if (isUniqueViolation(error)) return fail("NAME_TAKEN");
        throw error;
      }
    },

    async update(id, coordinationId, details) {
      try {
        return ok(await prisma.resource.update({ where: { id, coordinationId }, data: details, select: resourceSelect }));
      } catch (error) {
        if (isUniqueViolation(error)) return fail("NAME_TAKEN");
        if (isRecordNotFound(error)) return fail("NOT_FOUND");
        throw error;
      }
    },

    async updateStatus(id, coordinationId, status) {
      try {
        const data = { operationalStatus: status };
        return ok(await prisma.resource.update({ where: { id, coordinationId }, data, select: resourceSelect }));
      } catch (error) {
        if (isRecordNotFound(error)) return fail("NOT_FOUND");
        throw error;
      }
    },

    // The booking check and the delete share a transaction; the Booking.resourceId foreign key
    // (Restrict) still stops a booking created in parallel (P2003).
    async delete(id, coordinationId) {
      try {
        return await prisma.$transaction(async (tx) => {
          const booking = await tx.booking.findFirst({ where: { resourceId: id }, select: { id: true } });
          if (booking) return fail("HAS_BOOKINGS");

          await tx.resource.delete({ where: { id, coordinationId } });
          return ok(null);
        }, TRANSACTION_OPTIONS);
      } catch (error) {
        if (isForeignKeyViolation(error)) return fail("HAS_BOOKINGS");
        if (isRecordNotFound(error)) return fail("NOT_FOUND");
        throw error;
      }
    },
  };
}
