interface LoadingStateProps {
  label: string;
  className?: string;
}

export default function LoadingState({ label, className = "" }: LoadingStateProps) {
  return (
    <div
      className={`flex items-center gap-2 text-sm text-ink-secondary ${className}`}
      role="status"
      aria-live="polite"
    >
      <span className="loading-spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
