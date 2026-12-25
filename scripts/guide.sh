#!/usr/bin/env bash
# Writes docs/USER_GUIDE.md from the in-app guide (apps/web/src/lib/guide.ts), so the two cannot disagree.
set -euo pipefail
cd "$(dirname "$0")/../apps/web"
node_modules/.bin/tsx -e '
import { GUIDE } from "./src/lib/guide";
const list = (s?: string[]) => (s ?? []).map((x, i) => `${i + 1}. ${x}`).join("\n");
const out = ["# How to use HygieneIQ", "The same guide is inside the app at `/guide`. To change it, edit `apps/web/src/lib/guide.ts` and run `bash scripts/guide.sh`.", ...GUIDE.flatMap((g) => [`## ${g.group}`, ...g.topics.flatMap((t) => [`### ${t.title}`, t.intro, list(t.steps), t.picture ? `![${t.picture.alt}](../apps/web/public/guide/${t.picture.file}.webp)` : "", ...(t.parts ?? []).flatMap((p) => [p.title ? `**${p.title}**` : "", p.text ?? "", list(p.steps), p.table ? [p.table.head, p.table.head.map(() => "---"), ...p.table.rows].map((r) => `| ${r.join(" | ")} |`).join("\n") : ""]), (t.notes ?? []).map((n) => `- ${n}`).join("\n")])])].filter(Boolean).join("\n\n");
require("node:fs").writeFileSync("../../docs/USER_GUIDE.md", out + "\n");
'
echo "Wrote docs/USER_GUIDE.md"
