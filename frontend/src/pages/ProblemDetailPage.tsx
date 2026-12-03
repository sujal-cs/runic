import { useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import ResizableSplit from "@/components/problem/ResizableSplit";
import DescriptionPanel from "@/components/problem/DescriptionPanel";
import EditorPanel from "@/components/problem/EditorPanel";
import TestCasePanel from "@/components/problem/TestCasePanel";
import ProblemWorkspaceHeader from "@/components/problem/ProblemWorkspaceHeader";
import VerdictBanner from "@/components/problem/VerdictBanner";
import LoadingState from "@/components/ui/LoadingState";

interface Problem {
  id: number;
  frontend_id: string;
  title: string;
  slug: string;
  difficulty: string;
  description: string;
  constraints: string[];
  test_cases: { input: string; expected: string | null; note?: string }[];
  code_snippets: Record<string, string>;
  judge_mode: "cases" | "harness";
  tags: string[];
}

interface LanguageOption {
  id: string;
  label: string;
}

// Shown until `/api/problems/languages` answers and used as a fallback if it
// cannot be reached. It mirrors the judgeable languages in the backend.
const FALLBACK_LANGUAGES: LanguageOption[] = [
  { id: "javascript", label: "JavaScript" },
  { id: "python3", label: "Python 3" },
];

// A submission is finished once the judge has produced a verdict. The worker
// reports Pending -> Processing -> final, so anything else is terminal.
const FINAL_STATUSES = new Set([
  "Accepted",
  "Wrong Answer",
  "Time Limit Exceeded",
  "Memory Limit Exceeded",
  "Runtime Error",
  "Compilation Error",
  "Output Limit Exceeded",
  "Unsupported Language",
  "Judge Unavailable",
  "Judge Error",
]);

const PENDING_STATUSES = new Set(["Pending", "Processing"]);

const POLL_INTERVAL_MS = 1200;
const POLL_ATTEMPTS = 60;

export default function ProblemDetailPage() {
  const { slug } = useParams();
  const { user } = useAuth();
  const { theme } = useTheme();
  const navigate = useNavigate();

  const [problem, setProblem] = useState<Problem | null>(null);
  const [language, setLanguage] = useState("javascript");
  const [supportedLanguages, setSupportedLanguages] = useState<LanguageOption[]>(FALLBACK_LANGUAGES);
  const [code, setCode] = useState("");
  const [result, setResult] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);
  const [running, setRunning] = useState(false);
  const [selectedCase, setSelectedCase] = useState(0);
  const pollToken = useRef(0);

  useEffect(() => {
    // Invalidate any in-flight polling when the page unmounts or the problem
    // changes, so a late response cannot update a stale screen.
    return () => {
      pollToken.current += 1;
    };
  }, [slug]);

  useEffect(() => {
    if (!slug) return;
    // The judge only supports a subset of LeetCode's starter languages, so the
    // workspace offers exactly the ones the platform can execute.
    Promise.all([
      api(`/api/problems/${slug}`),
      api("/api/problems/languages"),
    ])
      .then(([data, languages]) => {
        const nextProblem: Problem = data.problem;
        const supported: LanguageOption[] = languages.languages;
        setProblem(nextProblem);
        setSupportedLanguages(supported);

        const snippets = nextProblem.code_snippets || {};
        const available = supported.filter((option) => snippets[option.id]);
        const choices = available.length > 0 ? available : supported;
        const initialLang =
          choices.find((option) => option.id === "javascript")?.id ??
          choices[0]?.id ??
          "javascript";
        setLanguage(initialLang);
        setCode(snippets[initialLang] || "");
      })
      .catch(() => {});
  }, [slug]);

  useEffect(() => {
    if (!problem) return;
    const snippets = problem.code_snippets || {};
    if (snippets[language]) setCode(snippets[language]);
  }, [language, problem]);

  const handleRun = async () => {
    if (!user) {
      sessionStorage.setItem("notice", "Login required for this activity");
      navigate("/login");
      return;
    }
    if (!problem) return;
    setRunning(true);
    setResult(null);
    try {
      const data = await api("/api/submissions/run-all", {
        method: "POST",
        body: JSON.stringify({ problemId: problem.id, language, code }),
      });
      setResult(data);
      setSelectedCase(0);
    } catch (e: any) {
      setResult({ status: "Error", results: [], stderr: e.message });
    } finally {
      setRunning(false);
    }
  };

  // Poll a queued submission until the worker publishes a verdict. This keeps
  // results visible after a refresh or a dropped connection.
  const followSubmission = async (id: string, token: number) => {
    for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      if (pollToken.current !== token) return;

      try {
        const data = await api(`/api/submissions/${id}`);
        if (pollToken.current !== token) return;

        const submission = data.submission;
        setResult({
          status: submission.status,
          results: submission.results ?? [],
          message: submission.message,
          runtimeMs: submission.runtime_ms,
        });
        if (FINAL_STATUSES.has(submission.status)) return;
      } catch (err) {
        console.error("[problem] failed to poll submission", err);
        return;
      }
    }
    if (pollToken.current === token) {
      setResult((current: any) => ({
        ...(current ?? { results: [] }),
        message: "The judge is taking longer than expected. Refresh to check for a result.",
      }));
    }
  };

  const handleSubmit = async () => {
    if (!user) {
      sessionStorage.setItem("notice", "Login required for this activity");
      navigate("/login");
      return;
    }
    if (!problem) return;
    setSubmitting(true);
    setResult(null);
    pollToken.current += 1;
    const token = pollToken.current;

    try {
      const data = await api("/api/submissions", {
        method: "POST",
        body: JSON.stringify({ problemId: problem.id, language, code }),
      });
      setResult(data);
      setSelectedCase(0);

      // The API blocks briefly for a verdict; if the worker is still busy the
      // submission is durably queued and we follow it to completion.
      if (PENDING_STATUSES.has(data.submission?.status)) {
        void followSubmission(data.submission.id, token);
      }
    } catch (e: any) {
      setResult({ status: "Error", results: [], stderr: e.message });
    } finally {
      setSubmitting(false);
    }
  };

  if (!problem) {
    return (
      <LoadingState
        label="Loading problem…"
        className="min-h-[calc(100vh-4rem)] justify-center bg-canvas text-ink-subtle"
      />
    );
  }

  const results = result?.results || [];
  const passedCount = results.filter((r: any) => r.passed).length;
  const summary = result
    ? results.length === 0
      ? result.status
      : problem.judge_mode === "harness"
        ? `${passedCount > 0 ? "Dataset checks passed" : "Dataset checks failed"} · ${result.status}`
        : `${passedCount}/${results.length} Test Cases Passed · ${result.status}`
    : undefined;

  const verdictState = result?.status === "Accepted"
    ? "success"
    : PENDING_STATUSES.has(result?.status)
      ? "pending"
      : "error";
  const verdictTitle = PENDING_STATUSES.has(result?.status)
    ? result.status === "Processing"
      ? "Judge is running your code…"
      : "Queued — waiting for the judge worker…"
    : result?.status;

  const withSnippets = supportedLanguages.filter((option) => problem.code_snippets?.[option.id]);
  const editorLanguages = withSnippets.length > 0 ? withSnippets : supportedLanguages;

  return (
    <div className="flex min-h-[calc(100vh-4rem)] flex-col bg-canvas">
      <ProblemWorkspaceHeader
        id={problem.id}
        frontendId={problem.frontend_id}
        title={problem.title}
        difficulty={problem.difficulty}
        tags={problem.tags}
      />
      <div className="flex-1 p-3 md:px-5 md:py-4">
        <ResizableSplit
          left={<DescriptionPanel problem={problem} />}
          right={
            <div className="flex h-full min-h-0 flex-col gap-3">
              {result && (
                <VerdictBanner
                  state={verdictState}
                  title={verdictTitle}
                  message={result.message}
                  stderr={result.stderr}
                />
              )}
              <div className="flex min-h-0 flex-1 flex-col gap-3">
              <EditorPanel
                languages={editorLanguages}
                language={language}
                onLanguageChange={setLanguage}
                code={code}
                onCodeChange={setCode}
                onRun={handleRun}
                onSubmit={handleSubmit}
                running={running}
                submitting={submitting}
                theme={theme}
              />
              <TestCasePanel
                testCases={problem.test_cases || []}
                results={results}
                selectedCase={selectedCase}
                onSelect={setSelectedCase}
                summary={summary}
                judgeMode={problem.judge_mode}
              />
              </div>
            </div>
          }
        />
      </div>
    </div>
  );
}
