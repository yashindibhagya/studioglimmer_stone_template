import { normalizeSettings, STARTER_COLORS, STARTER_SIZES, type UserSettings } from "@/core/project";
import { prisma } from "./db";

const STUDIO_EMAIL = "studio@glimmer.local";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  settings: UserSettings;
}

/**
 * The signed-in user. There is no login yet: the app runs for a single studio, so this
 * returns (and on first run creates) that one account. Every query is already scoped by
 * user id, so adding real authentication means changing only this function.
 */
export async function getCurrentUser(): Promise<CurrentUser> {
  let user = await prisma.user.findUnique({ where: { email: STUDIO_EMAIL } });
  if (!user) {
    user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.upsert({ where: { email: STUDIO_EMAIL }, update: {}, create: { name: "Studio Glimmer", email: STUDIO_EMAIL } });
      if ((await tx.stoneSize.count({ where: { userId: created.id } })) === 0) {
        await tx.stoneSize.createMany({ data: STARTER_SIZES.map((s) => ({ ...s, userId: created.id, isCustom: false })) });
        await tx.stoneColor.createMany({ data: STARTER_COLORS.map((c) => ({ ...c, userId: created.id })) });
      }
      return created;
    });
  }
  return { id: user.id, name: user.name, email: user.email, settings: normalizeSettings(user.settings) };
}
