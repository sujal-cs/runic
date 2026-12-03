import { createReadStream } from "node:fs";
import { mkdir, copyFile, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { sql } from "drizzle-orm";
import { db, pool } from "../db/index.js";
import { problems } from "../db/schema.js";

const DATASET = "HumanEval-V/HumanEval-V-Benchmark";
const REVISION = "51d998ed8a0d7f4afe340a821b21cf685ad1a81b";
const LICENSE = "Apache-2.0";
const EXPECTED_RECORD_COUNT = 253;
const SNAPSHOT_SHA256 = "e7a05a272627bc9c4abe9518be5344279e1b9970682f8d8db56f519c329386c1";
const BACKEND_DIR = fileURLToPath(new URL("../../", import.meta.url));
const DATA_DIR = resolve(BACKEND_DIR, "data", "humaneval-v");
const IMAGE_DIR = resolve(BACKEND_DIR, "public", "problem-assets", "humaneval-v");

interface SourceManifest {
  dataset: string;
  revision: string;
  source_url: string;
  license: string;
  license_url: string;
  record_count: number;
  judge_harness_version: number;
  snapshot_sha256: string;
}

interface ImportedProblem {
  source_id: string;
  frontend_id: string;
  title: string;
  slug: string;
  difficulty: "Easy" | "Medium" | "Hard";
  description: string;
  examples: unknown[];
  constraints: string[];
  test_cases: { input: string; expected: string | null; note?: string }[];
  code_snippets: Record<string, string>;
  judge_harness: string;
  tags: string[];
  acceptance_rate: string | null;
}

function isProblem(value: unknown): value is ImportedProblem {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.source_id === "string" &&
    /^[A-Za-z0-9_-]{1,16}$/.test(row.source_id) &&
    typeof row.frontend_id === "string" &&
    row.frontend_id === `HEV-${row.source_id}` &&
    row.frontend_id.length <= 16 &&
    typeof row.title === "string" &&
    typeof row.slug === "string" &&
    /^humaneval-v-[a-z0-9-]+$/.test(row.slug) &&
    (row.difficulty === "Easy" ||
      row.difficulty === "Medium" ||
      row.difficulty === "Hard") &&
    typeof row.description === "string" &&
    Array.isArray(row.examples) &&
    Array.isArray(row.constraints) &&
    Array.isArray(row.test_cases) &&
    row.test_cases.length > 0 &&
    row.test_cases.every((testCase) => {
      if (typeof testCase !== "object" || testCase === null) return false;
      const example = testCase as Record<string, unknown>;
      return (
        typeof example.input === "string" &&
        (example.expected === null || typeof example.expected === "string") &&
        (example.note === undefined || typeof example.note === "string")
      );
    }) &&
    typeof row.code_snippets === "object" &&
    row.code_snippets !== null &&
    typeof (row.code_snippets as Record<string, unknown>).python3 === "string" &&
    typeof (row.code_snippets as Record<string, unknown>).javascript === "string" &&
    typeof row.judge_harness === "string" &&
    row.judge_harness.trim().length > 0 &&
    Array.isArray(row.tags) &&
    row.tags.every((tag) => typeof tag === "string") &&
    (row.acceptance_rate === null || typeof row.acceptance_rate === "string")
  );
}

async function loadProblems(): Promise<ImportedProblem[]> {
  const manifestPath = resolve(DATA_DIR, "source.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as SourceManifest;
  if (
    manifest.dataset !== DATASET ||
    manifest.revision !== REVISION ||
    manifest.license !== LICENSE ||
    manifest.source_url !== `https://huggingface.co/datasets/${DATASET}` ||
    manifest.license_url !== "https://www.apache.org/licenses/LICENSE-2.0" ||
    manifest.record_count !== EXPECTED_RECORD_COUNT ||
    manifest.judge_harness_version !== 2 ||
    manifest.snapshot_sha256 !== SNAPSHOT_SHA256
  ) {
    throw new Error(
      `Unexpected dataset provenance in ${manifestPath}; refusing to import unverified data.`,
    );
  }

  const inputPath = resolve(DATA_DIR, "problems.jsonl");
  const lines = createInterface({
    input: createReadStream(inputPath, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });
  const records: ImportedProblem[] = [];
  const slugs = new Set<string>();
  const sourceIds = new Set<string>();

  let lineNumber = 0;
  for await (const line of lines) {
    lineNumber += 1;
    if (!line.trim()) continue;

    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch (error) {
      throw new Error(`Invalid JSON on ${inputPath}:${lineNumber}`, { cause: error });
    }
    if (!isProblem(value)) {
      throw new Error(`Invalid HumanEval-V record on ${inputPath}:${lineNumber}`);
    }
    if (slugs.has(value.slug)) {
      throw new Error(`Duplicate slug in HumanEval-V snapshot: ${value.slug}`);
    }
    if (sourceIds.has(value.source_id)) {
      throw new Error(`Duplicate source id in HumanEval-V snapshot: ${value.source_id}`);
    }
    slugs.add(value.slug);
    sourceIds.add(value.source_id);
    records.push(value);
  }

  if (records.length === 0 || records.length !== manifest.record_count) {
    throw new Error(
      `Expected ${manifest.record_count} records from ${DATASET}, found ${records.length}.`,
    );
  }
  return records;
}

async function copyProblemImages(records: ImportedProblem[]) {
  await mkdir(IMAGE_DIR, { recursive: true });
  for (const record of records) {
    const sourcePath = resolve(DATA_DIR, "assets", `${record.source_id}.png`);
    const targetPath = resolve(IMAGE_DIR, `${record.source_id}.png`);
    await copyFile(sourcePath, targetPath);
  }
}

async function upsertProblems(records: ImportedProblem[]) {
  const batchSize = 50;
  await db.transaction(async (tx) => {
    for (let start = 0; start < records.length; start += batchSize) {
      const batch = records.slice(start, start + batchSize);
      await tx
        .insert(problems)
        .values(
          batch.map((record) => ({
            frontendId: record.frontend_id,
            title: record.title,
            slug: record.slug,
            difficulty: record.difficulty,
            description: record.description,
            examples: record.examples,
            constraints: record.constraints,
            testCases: record.test_cases,
            judgeHarness: record.judge_harness,
            codeSnippets: record.code_snippets,
            tags: record.tags,
            acceptanceRate: record.acceptance_rate,
          })),
        )
        .onConflictDoUpdate({
          target: problems.slug,
          set: {
            frontendId: sql`excluded.frontend_id`,
            title: sql`excluded.title`,
            difficulty: sql`excluded.difficulty`,
            description: sql`excluded.description`,
            examples: sql`excluded.examples`,
            constraints: sql`excluded.constraints`,
            testCases: sql`excluded.test_cases`,
            judgeHarness: sql`excluded.judge_harness`,
            codeSnippets: sql`excluded.code_snippets`,
            tags: sql`excluded.tags`,
            acceptanceRate: sql`excluded.acceptance_rate`,
            updatedAt: new Date(),
          },
        });
      console.log(`Prepared database upsert ${Math.min(start + batch.length, records.length)} / ${records.length}`);
    }
  });
}

async function main() {
  const records = await loadProblems();
  await copyProblemImages(records);
  await upsertProblems(records);
  console.log(`HumanEval-V import complete: ${records.length} problems.`);
}

main()
  .catch((error) => {
    console.error("[humaneval-v] import failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
