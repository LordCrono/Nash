import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { runResearchBenchmark, scoreResearchReport, RESEARCH_PROVIDER_IDS } from "../src/research-benchmark.js";

const args = new Set(process.argv.slice(2).filter(arg => !arg.startsWith("--providers=") && !arg.startsWith("--output=")));
const providerArg = process.argv.slice(2).find(arg => arg.startsWith("--providers="));
const outputArg = process.argv.slice(2).find(arg => arg.startsWith("--output="));
const scoreArg = process.argv.slice(2).find(arg => arg.startsWith("--score="));
const providers = providerArg
  ? providerArg.slice("--providers=".length).split(",").map(value => value.trim()).filter(Boolean)
  : [...RESEARCH_PROVIDER_IDS];

if (providers.some(provider => !RESEARCH_PROVIDER_IDS.includes(provider))) {
  process.stderr.write("Provedor inválido. Use: " + RESEARCH_PROVIDER_IDS.join(", ") + "\n");
  process.exitCode = 2;
} else if (scoreArg) {
  const reportPath = resolve(scoreArg.slice("--score=".length));
  const savedReport = JSON.parse(await readFile(reportPath, "utf8"));
  process.stdout.write(JSON.stringify(scoreResearchReport(savedReport), null, 2) + "\n");
} else if (!args.has("--run") || !args.has("--confirm-cost")) {
  process.stdout.write(JSON.stringify({
    mode: "dry-run",
    message: "Nenhuma chamada externa foi feita. Para autorizar chamadas potencialmente cobradas, use --run --confirm-cost.",
    providers,
    requiredEnvironment: {
      openai: ["OPENAI_API_KEY", "NASH_OPENAI_MODEL"],
      claude: ["ANTHROPIC_API_KEY", "NASH_CLAUDE_MODEL"],
      gemini: ["GEMINI_API_KEY", "NASH_GEMINI_MODEL"],
      deepseek: ["DEEPSEEK_API_KEY", "NASH_DEEPSEEK_MODEL"],
    },
    command: "npm run research:benchmark -- --run --confirm-cost",
  }, null, 2) + "\n");
} else {
  const dataset = JSON.parse(await readFile(new URL("../research/benchmark-cases.json", import.meta.url), "utf8"));
  const report = await runResearchBenchmark(dataset.cases, process.env, { providers });
  const serialized = JSON.stringify({
    ...report,
    datasetTitle: dataset.title,
    datasetSchemaVersion: dataset.schemaVersion,
    cases: dataset.cases.map(({ id, category, title, rubric, criticalFailures }) => ({
      id, category, title, rubric, criticalFailures,
    })),
  }, null, 2) + "\n";
  if (outputArg) {
    const destination = resolve(outputArg.slice("--output=".length));
    await writeFile(destination, serialized, { encoding: "utf8", flag: "wx" });
    process.stdout.write("Relatório salvo em " + destination + "\n");
  } else {
    process.stdout.write(serialized);
  }
}

