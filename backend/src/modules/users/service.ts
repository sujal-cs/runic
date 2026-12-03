import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { problems, submissions, users } from "../../db/schema.js";

export type UserRecord = typeof users.$inferSelect;

export async function findUserByUsername(username: string): Promise<UserRecord | null> {
  const [user] = await db.select().from(users).where(eq(users.username, username));
  return user ?? null;
}

// Submission history joined with just the problem fields the profile table
// needs, newest first.
export async function listUserSubmissionHistory(userId: string) {
  return db
    .select({
      id: submissions.id,
      language: submissions.language,
      status: submissions.status,
      runtimeMs: submissions.runtimeMs,
      createdAt: submissions.createdAt,
      title: problems.title,
      slug: problems.slug,
      difficulty: problems.difficulty,
    })
    .from(submissions)
    .innerJoin(problems, eq(problems.id, submissions.problemId))
    .where(eq(submissions.userId, userId))
    .orderBy(desc(submissions.createdAt))
    .limit(100);
}

export async function getUserSubmissionActivity(userId: string) {
  const endDate = new Date();
  endDate.setUTCHours(0, 0, 0, 0);

  const startDate = new Date(endDate);
  startDate.setUTCDate(startDate.getUTCDate() - 364);

  const endExclusive = new Date(endDate);
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);

  const activityDate = sql<string>`to_char(${submissions.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
  const days = await db
    .select({
      date: activityDate,
      count: sql<number>`count(*)::int`,
    })
    .from(submissions)
    .where(
      and(
        eq(submissions.userId, userId),
        gte(submissions.createdAt, startDate),
        lt(submissions.createdAt, endExclusive),
      ),
    )
    .groupBy(activityDate)
    .orderBy(activityDate);

  return {
    startDate: startDate.toISOString().slice(0, 10),
    endDate: endDate.toISOString().slice(0, 10),
    days,
  };
}
