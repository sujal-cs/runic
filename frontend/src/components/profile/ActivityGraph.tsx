import LoadingState from "@/components/ui/LoadingState";

export interface ActivityDay {
  date: string;
  count: number;
}

export interface SubmissionActivity {
  start_date: string;
  end_date: string;
  days: ActivityDay[];
}

interface ActivityGraphProps {
  activity: SubmissionActivity | null;
  loading: boolean;
  error: string;
}

interface GraphDay extends ActivityDay {
  inRange: boolean;
}

function parseDate(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

function formatDate(date: Date, options: Intl.DateTimeFormatOptions): string {
  return date.toLocaleDateString(undefined, { ...options, timeZone: "UTC" });
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function buildWeeks(activity: SubmissionActivity): GraphDay[][] {
  const counts = new Map(activity.days.map(({ date, count }) => [date, count]));
  const startDate = parseDate(activity.start_date);
  const endDate = parseDate(activity.end_date);
  const cursor = new Date(startDate);
  cursor.setUTCDate(cursor.getUTCDate() - cursor.getUTCDay());

  const weeks: GraphDay[][] = [];
  let week: GraphDay[] = [];

  while (cursor <= endDate) {
    const date = dateKey(cursor);
    const inRange = date >= activity.start_date;
    week.push({
      date,
      count: inRange ? counts.get(date) ?? 0 : 0,
      inRange,
    });

    cursor.setUTCDate(cursor.getUTCDate() + 1);
    if (week.length === 7) {
      weeks.push(week);
      week = [];
    }
  }

  if (week.length > 0) weeks.push(week);
  return weeks;
}

function activityLevel(count: number): number {
  if (count === 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  if (count <= 6) return 3;
  return 4;
}

export default function ActivityGraph({ activity, loading, error }: ActivityGraphProps) {
  const weeks = activity ? buildWeeks(activity) : [];
  const total = activity?.days.reduce((sum, day) => sum + day.count, 0) ?? 0;
  const summary = `${total} submission${total === 1 ? "" : "s"} in the last year`;

  return (
    <section className="mb-8 rounded-card border border-stroke bg-surface p-5 md:p-6">
      <div className="mb-5">
        <h2 className="font-heading text-xl font-bold tracking-tight text-ink">Activity</h2>
        <p className="mt-1 text-sm text-ink-secondary">
          {loading ? "Your submission activity" : summary}
        </p>
      </div>

      {loading ? (
        <LoadingState label="Loading activity…" className="min-h-24 justify-center" />
      ) : error ? (
        <p className="py-8 text-center text-sm text-danger" role="alert">
          Could not load activity: {error}
        </p>
      ) : activity ? (
        <div>
          <div
            className="min-w-0 pb-2"
            role="region"
            aria-label="Daily submission activity for the last year"
          >
            <div className="min-w-0">
              <div
                className="activity-months mb-2 ml-9 text-ink-subtle"
                style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}
                aria-hidden="true"
              >
                {weeks.map((week, index) => {
                  const monthStart = week.find(
                    (day) => day.inRange && Number(day.date.slice(-2)) === 1,
                  );
                  const labelDate = monthStart?.date ?? (index === 0 ? activity.start_date : "");
                  const label = labelDate
                    ? formatDate(parseDate(labelDate), { month: "short" })
                    : "";

                  return <span key={index}>{label}</span>;
                })}
              </div>

              <div className="activity-plot">
                <div
                  className="activity-weekday-labels text-ink-subtle"
                  aria-hidden="true"
                >
                  {["", "Mon", "", "Wed", "", "Fri", ""].map((label, index) => (
                    <span className="h-[11px]" key={index}>{label}</span>
                  ))}
                </div>

                <div
                  className="activity-grid"
                  style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}
                  role="img"
                  aria-label={`${summary}, from ${formatDate(parseDate(activity.start_date), {
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  })} through ${formatDate(parseDate(activity.end_date), {
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  })}`}
                >
                  {weeks.map((week) => (
                    <div className="activity-week" key={week[0].date}>
                      {week.map((day) => {
                        const label = day.inRange
                          ? `${day.count} submission${day.count === 1 ? "" : "s"} on ${formatDate(
                              parseDate(day.date),
                              { month: "long", day: "numeric", year: "numeric" },
                            )}`
                          : "";

                        return (
                          <span
                            key={day.date}
                            className={`activity-cell activity-heat-cell activity-level-${activityLevel(day.count)}`}
                            title={label}
                            aria-hidden="true"
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-end gap-1.5 text-[10px] text-ink-subtle">
            <span>Less</span>
            {[0, 1, 2, 3, 4].map((level) => (
              <span
                key={level}
                className={`activity-cell activity-legend-cell activity-level-${level}`}
                aria-hidden="true"
              />
            ))}
            <span>More</span>
          </div>
        </div>
      ) : null}
    </section>
  );
}
