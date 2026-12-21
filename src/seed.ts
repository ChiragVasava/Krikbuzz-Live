import { seed, db } from "./db.ts";
await seed();
await db.end();
