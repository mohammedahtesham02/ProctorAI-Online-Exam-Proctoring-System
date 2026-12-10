
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const existingReadme = fs.existsSync(path.join(root, "README.md"))
  ? fs.readFileSync(path.join(root, "README.md"), "utf8")
  : "";

const ignoredDirectories = new Set([
  ".git", "node_modules", "dist", "build", "coverage",
  ".vercel", ".next", "vendor", "uploads", "assets"
]);

const ignoredFiles = new Set([
  ".env", ".env.local", ".env.production",
  "package-lock.json", "yarn.lock", "pnpm-lock.yaml"
]);

const allowedExtensions = new Set([
  ".js", ".jsx", ".ts", ".tsx", ".json",
  ".md", ".yml", ".yaml", ".html", ".css",
  ".scss", ".prisma", ".sql"
]);

const priority = (file) => {
  if (/package\.json$/.test(file)) return 0;
  if (/models\/|schemas?\//i.test(file)) return 1;
  if (/controllers?\//i.test(file)) return 2;
  if (/routes?\//i.test(file)) return 3;
  if (/src\/|frontend\/|backend\//i.test(file)) return 4;
  if (/server|app\.(js|ts)$/.test(file)) return 5;
  return 6;
};

function collectFiles(directory, results = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    const relative = path.relative(root, fullPath).replaceAll("\\", "/");

    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name) && !entry.name.startsWith(".")) {
        collectFiles(fullPath, results);
      }
      continue;
    }

    if (ignoredFiles.has(entry.name)) continue;
    if (entry.name.startsWith(".env")) continue;
    if (!allowedExtensions.has(path.extname(entry.name))) continue;

    results.push(relative);
  }

  return results;
}

const files = collectFiles(root).sort(
  (a, b) => priority(a) - priority(b)
);

const maxSourceCharacters = 140000;
let source = "";
let included = [];

for (const file of files) {
  const content = fs.readFileSync(path.join(root, file), "utf8");
  const block = `\n\n--- FILE: ${file} ---\n${content}`;

  if (source.length + block.length > maxSourceCharacters) continue;

  source += block;
  included.push(file);
}

if (!source.trim()) {
  throw new Error("No source files were collected.");
}

const prompt = `
You are a senior technical writer and software architect.

Rewrite the existing README.md for this GitHub project using the
existing README and the supplied current source code.

IMPORTANT RULES:
1. Preserve useful existing information, project links, deployment URLs,
   installation instructions, screenshots and repository details.
2. Correct outdated documentation based on the source code.
3. Document only features that are actually supported by the supplied code.
4. Do not invent APIs, features, test results, accuracy figures,
   security guarantees or implementation details.
5. Explain the actual frontend, backend, database, authentication,
   exam workflow and proctoring functionality.
6. Document selective student assignment only to the extent supported
   by the frontend and backend source.
7. Explain the difference between browser-event monitoring,
   face detection and object detection where applicable.
8. Document setup instructions using actual package.json scripts
   and dependencies. Do not invent environment variables.
9. Keep deployment details from the existing README unless the
   source explicitly contradicts them.
10. Do not claim that a feature is fully secured merely because
    it is hidden from a user interface.
11. Do not claim AI detection accuracy or cheating prevention
    without measured evidence.
12. Use clear Markdown headings, tables and code blocks.
13. Return the COMPLETE README.md content only.
14. Do not return explanations, commentary or markdown fences
    around the README.

EXISTING README:
${existingReadme}

CURRENT SOURCE FILES:
${source}

FILES INCLUDED:
${included.join("\n")}
`;

const apiKey = process.env.OPENAI_API_KEY;

if (!apiKey) {
  throw new Error("OPENAI_API_KEY is not configured.");
}

const response = await fetch("https://api.openai.com/v1/responses", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`
  },
  body: JSON.stringify({
    model: "gpt-6.2-astra",
    input: prompt,
    max_output_tokens: 12000
  })
});

const result = await response.json();

if (!response.ok) {
  throw new Error(
    `OpenAI API error: ${JSON.stringify(result.error || result)}`
  );
}

const generated = (result.output || [])
  .filter(item => item.type === "message")
  .flatMap(item => item.content || [])
  .filter(item => item.type === "output_text")
  .map(item => item.text)
  .join("\n")
  .trim();

if (!generated || !generated.startsWith("#")) {
  throw new Error("The API did not return a valid README.");
}

if (generated.length < 1000) {
  throw new Error("Generated README is unexpectedly short.");
}

fs.writeFileSync(
  path.join(root, "README.md"),
  generated + "\n",
  "utf8"
);

console.log("README generated successfully.");
console.log(`Source files analyzed: ${included.length}`);
console.log(`README characters: ${generated.length}`);
