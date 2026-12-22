import { mode, modelAccess, smoke } from "../src/ai.ts";
if (process.argv.includes("--metadata")) {
  console.log("Gemini preflight:", await modelAccess(), "| AI mode:", mode);
} else {
  await smoke();
}
