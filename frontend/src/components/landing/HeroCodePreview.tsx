// Hero code sample. Tokens are pre-split so the preview renders with the same
// palette as the real editor without pulling Monaco into the landing page.
const HERO_CODE: Array<Array<[string, string]>> = [
  [["text-ink-subtle italic", "// one pass · O(n)"]],
  [["text-[#8ab4ff]", "const"], ["", " seen = "], ["text-[#8ab4ff]", "new"], ["", " "], ["text-[#67d5e8]", "Map"], ["", "();"]],
  [["text-[#8ab4ff]", "for"], ["", " (let i = 0; i < nums.length; i++) {"]],
  [["", "  "], ["text-[#8ab4ff]", "const"], ["", " need = target - nums[i];"]],
  [["", "  "], ["text-[#8ab4ff]", "if"], ["", " (seen."], ["text-[#c9a6ff]", "has"], ["", "(need)) "], ["text-[#8ab4ff]", "return"], ["", " [seen.get(need), i];"]],
  [["", "  seen.set(nums[i], i);"]],
  [["", "}"]],
];

function CodeTokens({ lines }: { lines: Array<Array<[string, string]>> }) {
  return (
    <code>
      {lines.map((line, lineIndex) => (
        <span key={lineIndex}>
          {line.map(([className, text], tokenIndex) => (
            <span className={className || undefined} key={tokenIndex}>{text}</span>
          ))}
          {lineIndex < lines.length - 1 ? "\n" : null}
        </span>
      ))}
    </code>
  );
}

// Static editor preview paired with the hero copy. It intentionally does not
// use Card: the preview needs its own dark surface and zero outer padding,
// which Card's defaults (surface + p-5) would override.
export default function HeroCodePreview() {
  return (
    <div
      role="img"
      aria-label="Example verdict preview for the Two Sum problem"
      className="overflow-hidden rounded-card border border-white/10 bg-[#0b0b0e] shadow-panel"
    >
      <div className="flex h-11 items-center gap-2 border-b border-white/10 px-4">
        <span className="size-2.5 rounded-full bg-[#ff5f57]" />
        <span className="size-2.5 rounded-full bg-[#febc2e]" />
        <span className="size-2.5 rounded-full bg-[#28c840]" />
        <span className="ml-2 font-code text-xs text-[#b4b4c0]">two-sum.js</span>
        <span className="ml-auto rounded-full bg-success/15 px-2 py-1 text-[10px] font-semibold text-success">
          Accepted
        </span>
      </div>
      <pre className="min-h-48 overflow-x-auto px-4 py-4 font-code text-[11px] leading-[1.8] text-[#c9c9d2] sm:px-5 sm:text-xs">
        <CodeTokens lines={HERO_CODE} />
      </pre>
      <div className="flex justify-between border-t border-white/10 px-4 py-3 font-code text-[10px] text-[#82828e] sm:px-5">
        <span>3/3 test cases</span>
        <span>12 ms</span>
      </div>
    </div>
  );
}
