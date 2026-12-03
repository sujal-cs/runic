import Editor, { type BeforeMount, type OnMount } from "@monaco-editor/react";
import { useCallback, useEffect, useRef } from "react";
import { Button } from "@/components/ui/Button";
import LoadingState from "@/components/ui/LoadingState";
import SelectMenu from "@/components/ui/SelectMenu";

const LANG_MAP: Record<string, string> = {
  javascript: "javascript", typescript: "typescript", python: "python", python3: "python",
  cpp: "cpp", c: "c", java: "java", go: "go", rust: "rust", kotlin: "kotlin",
  swift: "swift", csharp: "csharp", ruby: "ruby", php: "php", scala: "scala", dart: "dart",
};

const FONT_STACK = "'JetBrainsMono Nerd Font', 'JetBrainsMono NF', 'JetBrains Mono', 'Fira Code', monospace";

interface Props {
  languages: Array<{ id: string; label: string }>;
  language: string;
  onLanguageChange: (l: string) => void;
  code: string;
  onCodeChange: (v: string) => void;
  onRun: () => void;
  onSubmit: () => void;
  running: boolean;
  submitting: boolean;
  theme: string;
}

export default function EditorPanel({ languages, language, onLanguageChange, code, onCodeChange, onRun, onSubmit, running, submitting, theme }: Props) {
  const shellRef = useRef<HTMLDivElement>(null);
  const wheelCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => wheelCleanupRef.current?.(), []);

  const handleMount = useCallback<OnMount>((editor, _monaco) => {
    wheelCleanupRef.current?.();
    const domNode = editor.getDomNode();
    if (!domNode) return;

    const onWheel = (event: WheelEvent) => {
      if (window.matchMedia("(min-width: 768px)").matches === false) return;

      const scrollTop = editor.getScrollTop();
      const scrollHeight = editor.getScrollHeight();
      const viewportHeight = editor.getLayoutInfo().height;
      const atTop = scrollTop <= 1;
      const atBottom = scrollTop + viewportHeight >= scrollHeight - 1;

      if ((event.deltaY < 0 && atTop) || (event.deltaY > 0 && atBottom)) {
        event.preventDefault();
        event.stopPropagation();
        window.scrollBy({ top: event.deltaY, behavior: "auto" });
      }
    };

    domNode.addEventListener("wheel", onWheel, { capture: true, passive: false });
    wheelCleanupRef.current = () => domNode.removeEventListener("wheel", onWheel, true);
  }, []);

  // Register matching editor themes so Monaco inherits the page palette instead
  // of falling back to the stock vs-dark/light scales.
  const beforeMount = useCallback<BeforeMount>((monaco) => {
    monaco.editor.defineTheme("runic-dark", {
      base: "vs-dark",
      inherit: true,
      rules: [
        { token: "comment", foreground: "6a6a76", fontStyle: "italic" },
        { token: "keyword", foreground: "8ab4ff" },
        { token: "string", foreground: "8fe3b0" },
        { token: "number", foreground: "f2b544" },
        { token: "type", foreground: "67d5e8" },
        { token: "function", foreground: "c9a6ff" },
      ],
      colors: {
        "editor.background": "#0b0b0e",
        "editor.foreground": "#d7d7de",
        "editorLineNumber.foreground": "#4a4a55",
        "editorLineNumber.activeForeground": "#9a9aa6",
        "editor.lineHighlightBackground": "#14141a",
        "editor.selectionBackground": "#2f6bff44",
        "editorCursor.foreground": "#4b80ff",
        "editorIndentGuide.background1": "#1e1e26",
        "editorGutter.background": "#0b0b0e",
        "editorWidget.background": "#111114",
        "editorWidget.border": "#24242b",
      },
    });

    monaco.editor.defineTheme("runic-light", {
      base: "vs",
      inherit: true,
      rules: [
        { token: "comment", foreground: "74747f", fontStyle: "italic" },
        { token: "keyword", foreground: "1c47c4" },
        { token: "string", foreground: "128a5c" },
        { token: "number", foreground: "a86a00" },
        { token: "type", foreground: "0b74c4" },
        { token: "function", foreground: "7b3fd4" },
      ],
      colors: {
        "editor.background": "#ffffff",
        "editor.foreground": "#101014",
        "editorLineNumber.foreground": "#a8a8b4",
        "editorLineNumber.activeForeground": "#4c4c58",
        "editor.lineHighlightBackground": "#f3f3f6",
        "editorCursor.foreground": "#2456e6",
      },
    });
  }, []);

  return (
    <div className="flex h-[min(58vh,560px)] min-h-[300px] min-w-0 shrink-0 flex-col overflow-hidden rounded-card border border-stroke bg-surface md:h-[520px]">
      <div className="flex shrink-0 items-center gap-2 border-b border-stroke px-3 py-2">
        <SelectMenu
          ariaLabel="Language"
          value={language}
          onChange={onLanguageChange}
          options={languages.map((option) => ({ value: option.id, label: option.label }))}
          className="w-auto min-w-32"
          buttonClassName="h-8 min-w-32 rounded-full bg-surface px-3 text-xs"
          menuClassName="left-0 right-auto w-44"
        />
        <div className="flex-1" />
        <Button size="sm" className="min-w-[68px]" onClick={onRun} disabled={running}>
          {running ? (
            <>
              <span className="loading-spinner loading-spinner-button" aria-hidden="true" />
              Running…
            </>
          ) : "Run"}
        </Button>
        <Button variant="primary" size="sm" className="min-w-[76px]" onClick={onSubmit} disabled={submitting}>
          {submitting ? (
            <>
              <span className="loading-spinner loading-spinner-button" aria-hidden="true" />
              Submitting…
            </>
          ) : "Submit"}
        </Button>
      </div>

      <div ref={shellRef} className="min-h-0 flex-1">
        <Editor
          loading={<LoadingState label="Loading editor…" className="h-full justify-center px-4" />}
          height="100%"
          language={LANG_MAP[language] || "javascript"}
          value={code}
          onChange={(v) => onCodeChange(v || "")}
          theme={theme === "dark" ? "runic-dark" : "runic-light"}
          beforeMount={beforeMount}
          onMount={handleMount}
          options={{
            fontFamily: FONT_STACK,
            fontSize: 13.5,
            lineHeight: 1.75,
            fontLigatures: true,
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            padding: { top: 14, bottom: 14 },
            renderLineHighlight: "line",
            renderWhitespace: "selection",
            smoothScrolling: true,
            cursorBlinking: "smooth",
            tabSize: 2,
          }}
        />
      </div>
    </div>
  );
}
