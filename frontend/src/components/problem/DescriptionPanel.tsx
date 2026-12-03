import { useLayoutEffect, useRef, useState } from "react";

interface Problem {
  description: string;
  constraints: string[];
}

function WrapIcon() {
  return (
    <svg
      className="size-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 6h18M3 12h13M3 18h7" />
      <path d="M16 12h2.5a3 3 0 0 1 0 6H16" />
      <path d="m18 15-2 3 2 3" />
    </svg>
  );
}

export default function DescriptionPanel({ problem }: { problem: Problem }) {
  const [wrap, setWrap] = useState(true);
  const [needsWrap, setNeedsWrap] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // The toggle only exists when the text would actually scroll sideways when
  // unwrapped. Measure with wrapping suspended (before paint) so the wrap
  // state itself never hides the overflow we are looking for.
  useLayoutEffect(() => {
    const root = scrollRef.current;
    if (!root) return;

    const measure = () => {
      root.dataset.measuring = "true";
      try {
        const blocks = Array.from(root.querySelectorAll("pre"));
        const overflows =
          blocks.some((block) => block.scrollWidth > block.clientWidth + 1) ||
          root.scrollWidth > root.clientWidth + 1;
        setNeedsWrap(overflows);
      } finally {
        delete root.dataset.measuring;
      }
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [problem.description, problem.constraints]);

  return (
    <div className="flex h-auto flex-col overflow-hidden rounded-card border border-stroke bg-surface md:h-[812px]">
      {needsWrap && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-stroke px-4 py-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-subtle">
            Description
          </span>
          <button
            type="button"
            onClick={() => setWrap((current) => !current)}
            aria-pressed={wrap}
            aria-label={wrap ? "Turn off word wrap" : "Turn on word wrap"}
            title={wrap ? "Turn off word wrap" : "Turn on word wrap"}
            className={`grid size-7 place-items-center rounded-control transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
              wrap
                ? "bg-brand/10 text-brand"
                : "text-ink-subtle hover:bg-surface-muted hover:text-ink"
            }`}
          >
            <WrapIcon />
          </button>
        </div>
      )}
      <div
        ref={scrollRef}
        data-wrap={wrap ? "on" : "off"}
        className="problem-description overflow-y-auto overflow-x-hidden p-5 md:min-h-0 md:flex-1"
      >
        <div dangerouslySetInnerHTML={{ __html: problem.description }} />
        {problem.constraints && problem.constraints.length > 0 && (
          <section className="mt-6 border-t border-stroke pt-4">
            <h3 className="mb-2 font-heading text-base font-bold text-ink">Constraints</h3>
            <ul className="list-disc space-y-1 pl-5 text-ink-secondary">
              {problem.constraints.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
