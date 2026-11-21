import { Link } from "react-router-dom";
import HeroCodePreview from "@/components/landing/HeroCodePreview";

function ArrowIcon() {
  return (
    <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

// Opening panel: product positioning on the left, a code preview on the right.
export default function HeroSection() {
  return (
    <section className="grid items-center gap-8 overflow-hidden rounded-card border border-white/10 bg-gradient-to-br from-[#1b46d8] via-[#2558e9] to-brand p-6 shadow-panel sm:p-9 lg:grid-cols-[minmax(0,1.1fr)_minmax(300px,0.9fr)] lg:gap-10 lg:p-12">
      <div className="max-w-2xl">
        <span className="inline-flex rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-white/85">
          Practice with focus
        </span>
        <h1 className="mt-5 font-heading text-4xl font-bold leading-[1.08] tracking-tight text-white sm:text-5xl">
          Get better at DSA, one problem at a time.
        </h1>
        <p className="mt-4 max-w-xl text-base leading-relaxed text-white/80">
          A focused workspace, a real code editor, clear verdicts, and progress that stays with you.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Link
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-white px-4 py-2.5 text-sm font-bold text-[#1745c3] shadow-sm transition hover:bg-white/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            to="/problems"
          >
            Start solving <ArrowIcon />
          </Link>
          <Link
            className="inline-flex min-h-11 items-center justify-center rounded-control border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            to="/register"
          >
            Create free account
          </Link>
        </div>
      </div>

      <HeroCodePreview />
    </section>
  );
}
