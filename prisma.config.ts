import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.ts" },
  // Read directly so `prisma generate` works where no database is configured (e.g. a build machine).
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
