import "dotenv/config";
import { defineConfig } from "prisma/config";
export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url:
      (process.env.VERCEL === "1" && process.env.DATABASE_URL_UNPOOLED) ||
      process.env.DATABASE_URL!,
  },
});
