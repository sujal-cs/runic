// Test-case hygiene shared by ingestion and the one-off data cleanup.
//
// LeetCode's example HTML mixes the actual answer with prose ("Explanation:",
// "Example 2:", escaped entities, and even in-place return notes). The judge
// compares against the stored string, so anything beyond the answer itself
// guarantees a wrong answer. These helpers keep only the answer and store
// inputs as one JSON value per line.

export interface StoredTestCase {
  input: string;
  expected: string | null;
}

const ENTITIES: Record<string, string> = {
  "&quot;": '"',
  "&#34;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&lt;": "<",
  "&gt;": ">",
  "&amp;": "&",
  "&nbsp;": " ",
};

export function decodeEntities(value: string): string {
  return value.replace(/&(?:quot|#34|#39|apos|lt|gt|amp|nbsp);/gi, (entity) => ENTITIES[entity.toLowerCase()] ?? entity);
}

/** Return only the answer portion of a seeded expected-output string. */
export function cleanExpected(raw: unknown): string | null {
  if (raw == null) return null;

  let text = String(raw).replace(/\r\n?/g, "\n");
  text = decodeEntities(text);

  // Drop the trailing prose LeetCode renders after the answer.
  text = text.replace(/\n\s*(?:Explanation|Example\s+\d+|Constraints|Note|Follow[-\s]?up)\b[\s\S]*$/i, "");

  // Answers are single-line; anything after the first line is commentary.
  const [firstLine = ""] = text.split("\n");
  text = firstLine;

  // In-place problems report "2, nums = [1,2,_]"; the return value is the head.
  const inPlace = text.match(/^\s*([^,]+),\s*nums\s*=/i);
  if (inPlace) text = inPlace[1];

  text = text.replace(/\u00a0/g, " ").trim();
  return text.length > 0 ? text : null;
}

/** Normalize a raw input blob to trimmed, non-empty lines. */
export function normalizeInput(raw: unknown): string {
  return String(raw ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join("\n");
}

export function normalizeTestCases(raw: unknown): StoredTestCase[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((testCase) => {
    const candidate = (testCase ?? {}) as { input?: unknown; expected?: unknown };
    return {
      input: normalizeInput(candidate.input),
      expected: cleanExpected(candidate.expected),
    };
  });
}
