import { register } from "../src/routes.ts";
import { db } from "../src/db.ts";
await register(
  {
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
    name: "Operator",
  },
  "admin",
);
await db.end();
