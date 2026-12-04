import fs from "node:fs";
import path from "node:path";

export const dynamic = "force-static";

/** /llms.txt: the reviewed copy in content/doodl/llms.txt, served as plain text. */
export function GET(): Response {
  const body = fs.readFileSync(path.join(process.cwd(), "content", "doodl", "llms.txt"), "utf8");
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
