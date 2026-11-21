// Small reassurance card that closes the marketing narrative. Uses a plain
// surface instead of Card so the brand tint and the row alignment are explicit.
export default function TrustNote() {
  return (
    <div className="mt-20 flex items-center gap-4 rounded-card border border-brand/20 bg-brand/5 p-5 max-sm:mt-14">
      <span className="grid size-8 shrink-0 place-items-center rounded-control bg-brand/10 text-brand">
        <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m4 12 5 5L20 6" />
        </svg>
      </span>
      <p className="text-sm leading-relaxed text-ink-secondary">
        Your code stays with your account and your results persist. Submissions run in an isolated environment.
      </p>
    </div>
  );
}
