import { eq } from "drizzle-orm";
import { db, pool } from "../db/index.js";
import { problems } from "../db/schema.js";
import { normalizeTestCases } from "../shared/testCases.js";

// Backfill seeded JSONB test cases whose expected values still carry LeetCode
// prose ("Explanation:", "Example 2:", HTML entities). Idempotent: only rows
// whose normalized form differs are written.
async function main() {
  const rows = await db
    .select({
      id: problems.id,
      frontendId: problems.frontendId,
      title: problems.title,
      testCases: problems.testCases,
    })
    .from(problems);

  let updated = 0;
  for (const row of rows) {
    const cleaned = normalizeTestCases(row.testCases);
    if (JSON.stringify(cleaned) === JSON.stringify(row.testCases)) continue;

    await db
      .update(problems)
      .set({ testCases: cleaned, updatedAt: new Date() })
      .where(eq(problems.id, row.id));
    updated += 1;
    console.log(`Cleaned ${row.frontendId} ${row.title} (${cleaned.length} test cases)`);
  }

  console.log(`Done: ${updated}/${rows.length} problems updated.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
