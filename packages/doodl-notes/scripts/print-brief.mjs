// Print the agent brief for a notes file (default: the test fixture).
// Needs a build first: `pnpm build`. Usage: `pnpm brief [notes.json]`.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildAgentBrief, parseNotes } from "../dist/index.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = process.argv[2] ?? join(root, "src/__tests__/fixtures/example-notes.json");
process.stdout.write(buildAgentBrief(parseNotes(readFileSync(file, "utf8"))));
