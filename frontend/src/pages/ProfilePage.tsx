import { useEffect, useState } from "react";
import ProfileSummary from "@/components/profile/ProfileSummary";
import ActivityGraph, {
  type SubmissionActivity,
} from "@/components/profile/ActivityGraph";
import SubmissionHistory from "@/components/profile/SubmissionHistory";
import type { SubmissionHistoryItem } from "@/components/profile/SubmissionHistory";
import { Card } from "@/components/ui/Card";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";

export default function ProfilePage() {
  const { user } = useAuth();
  const [subs, setSubs] = useState<SubmissionHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activity, setActivity] = useState<SubmissionActivity | null>(null);
  const [activityLoading, setActivityLoading] = useState(true);
  const [activityError, setActivityError] = useState("");

  useEffect(() => {
    api("/api/users/me/submissions")
      .then((d) => setSubs(d.submissions))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;

    api("/api/users/me/activity")
      .then((data: SubmissionActivity) => {
        if (active) setActivity(data);
      })
      .catch((err: Error) => {
        if (!active) return;
        console.error("[profile] failed to load activity", err);
        setActivityError(err.message);
      })
      .finally(() => {
        if (active) setActivityLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user]);

  if (!user) {
    return <Card className="my-12 p-5 text-sm text-ink-secondary">Please log in.</Card>;
  }

  const accepted = subs.filter((s) => s.status === "Accepted");
  const solved = new Set(accepted.map((s) => s.title)).size;

  return (
    <div className="pb-10 pt-8">
      <ProfileSummary
        user={user}
        submissionCount={subs.length}
        solvedCount={solved}
        acceptedCount={accepted.length}
      />
      <ActivityGraph
        activity={activity}
        loading={activityLoading}
        error={activityError}
      />
      <SubmissionHistory submissions={subs} loading={loading} />
    </div>
  );
}
