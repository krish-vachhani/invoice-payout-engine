import { existsSync } from "node:fs";

// Used by the programs you start from the terminal, so a missing key ends them with a message, not an error trace.
export function geminiKeyOrExit(): string {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const key = process.env.GEMINI_API_KEY;
  if (key) return key;
  console.error("No GEMINI_API_KEY found. Add it to .env (see .env.example), or run without a key: npm start -- --offline");
  process.exit(1);
}
