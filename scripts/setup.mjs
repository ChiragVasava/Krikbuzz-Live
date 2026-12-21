import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
const password = randomBytes(24).toString("hex");
writeFileSync(
  ".env",
  "POSTGRES_PASSWORD=" +
    password +
    "\nDATABASE_URL=postgresql://kb:" +
    password +
    "@127.0.0.1:55439/krik\nAI_MODE=off\n",
  { flag: "wx" },
);
