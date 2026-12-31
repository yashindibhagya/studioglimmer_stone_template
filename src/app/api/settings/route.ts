import { prisma } from "@/server/db";
import { body, route } from "@/server/http";
import { settingsSchema } from "@/server/schemas";
import { getCurrentUser } from "@/server/user";

export const GET = route(async () => {
  const user = await getCurrentUser();
  return { settings: user.settings, user: { name: user.name, email: user.email } };
});

export const PUT = route(async (req) => {
  const user = await getCurrentUser();
  const settings = await body(req, settingsSchema);
  await prisma.user.update({ where: { id: user.id }, data: { settings } });
  return { settings };
});
