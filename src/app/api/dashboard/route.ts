import { prisma } from "@/server/db";
import { route } from "@/server/http";
import { listProjects } from "@/server/projects";
import { getCurrentUser } from "@/server/user";

export const GET = route(async () => {
  const user = await getCurrentUser();
  const [recent, byStatus, inventoryLines, stock, totalStones] = await Promise.all([
    listProjects(user, { limit: 8 }),
    prisma.project.groupBy({ by: ["status"], where: { userId: user.id }, _count: { _all: true } }),
    prisma.inventory.count({ where: { userId: user.id } }),
    prisma.inventory.aggregate({ where: { userId: user.id }, _sum: { availableQuantity: true } }),
    prisma.designStone.count({ where: { status: "ACTIVE", project: { userId: user.id } } }),
  ]);
  const counts = Object.fromEntries(byStatus.map((s) => [s.status, s._count._all]));
  return {
    recent,
    totalProjects: byStatus.reduce((n, s) => n + s._count._all, 0),
    statusCounts: counts,
    inventoryLines,
    stonesInStock: stock._sum.availableQuantity ?? 0,
    totalStones,
  };
});
