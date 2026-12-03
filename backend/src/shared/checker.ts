// Judge rules that are not expressed by the test data itself:
//
//   * LeetCode parameter/return types describe shapes the JSON test input does
//     not carry (linked lists, trees). The starter snippet is the only place
//     that information exists, so it is parsed per language here.
//   * A few problems accept answers in any order. Those are listed once and
//     compared as multisets instead of ordered JSON.

export type NodeKind = "ListNode" | "TreeNode";
export type Runtime = "node" | "python" | "native";

export interface ParamShape {
  name: string;
  node: NodeKind | null;
  /** The parameter is an array of nodes (`ListNode[]` / `List[Optional[ListNode]]`). */
  collection: boolean;
}

export interface SignatureShape {
  params: ParamShape[];
  returnNode: NodeKind | null;
}

const PLAIN: SignatureShape = { params: [], returnNode: null };

function classify(type: string): { node: NodeKind | null; collection: boolean } {
  const node: NodeKind | null = /\bListNode\b/.test(type)
    ? "ListNode"
    : /\bTreeNode\b/.test(type)
      ? "TreeNode"
      : null;
  // `ListNode` / `TreeNode` alone are single nodes; `ListNode[]`,
  // `List[ListNode]` and `List[Optional[ListNode]]` are collections.
  const collection = node !== null && /\[\]|Array<|List\[|list\[|Sequence\[/.test(type);
  return { node, collection };
}

/** Parse `@param {ListNode[]} lists` / `@return {ListNode}` from a JS starter. */
export function parseJavascriptSignature(snippet: string): SignatureShape {
  if (!snippet) return PLAIN;

  const params: ParamShape[] = [];
  for (const match of snippet.matchAll(/@param\s*\{([^}]+)\}\s*([A-Za-z_$][\w$]*)/g)) {
    const { node, collection } = classify(match[1]);
    params.push({ name: match[2], node, collection });
  }

  const returnType = snippet.match(/@returns?\s*\{([^}]+)\}/);
  const { node: returnNode } = returnType ? classify(returnType[1]) : { node: null };
  return { params, returnNode };
}

function splitTopLevel(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char === "[" || char === "(" || char === "{") depth += 1;
    else if (char === "]" || char === ")" || char === "}") depth -= 1;
    else if (char === "," && depth === 0) {
      parts.push(value.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(value.slice(start));
  return parts;
}

/** Parse `list1: Optional[ListNode]` / `-> Optional[ListNode]` from a Python starter. */
export function parsePythonSignature(snippet: string): SignatureShape {
  if (!snippet) return PLAIN;

  // Commented-out helper classes are common in LeetCode starters.
  const source = snippet.replace(/#[^\n]*/g, "");
  const signature = source.match(
    /def\s+[A-Za-z_]\w*\s*\(([\s\S]*?)\)\s*(?:->\s*([^:\n]+))?:/,
  );
  if (!signature) return PLAIN;

  const params: ParamShape[] = [];
  for (const raw of splitTopLevel(signature[1])) {
    const part = raw.trim();
    if (!part || part === "self" || part === "cls") continue;
    const separator = part.indexOf(":");
    const name = (separator === -1 ? part : part.slice(0, separator)).trim();
    const type = separator === -1 ? "" : part.slice(separator + 1).split("=")[0];
    const { node, collection } = classify(type);
    params.push({ name, node, collection });
  }

  const { node: returnNode } = signature[2] ? classify(signature[2]) : { node: null };
  return { params, returnNode };
}

export function parseSignature(snippet: string, runtime: Runtime): SignatureShape {
  if (runtime === "python") return parsePythonSignature(snippet);
  if (runtime === "node") return parseJavascriptSignature(snippet);
  return PLAIN;
}

// Problems whose expected answer may be returned in any order (LeetCode uses a
// special checker for these). Add slugs here as the problem set grows.
const UNORDERED_SLUGS = new Set([
  "two-sum",
  "3sum",
  "4sum",
  "letter-combinations-of-a-phone-number",
  "generate-parentheses",
  "group-anagrams",
  "subsets",
  "subsets-ii",
  "permutations",
  "permutations-ii",
  "combination-sum",
  "combination-sum-ii",
  "combination-sum-iii",
  "palindrome-partitioning",
  "find-all-numbers-disappeared-in-an-array",
  "intersection-of-two-arrays",
  "intersection-of-two-arrays-ii",
  "top-k-frequent-elements",
]);

export function isUnordered(problem: { slug?: unknown; description?: unknown } | null | undefined): boolean {
  const slug = problem?.slug;
  if (typeof slug === "string" && UNORDERED_SLUGS.has(slug)) return true;
  // Statements explicitly allowing any output order are safe to compare as
  // multisets; this scales to problems added after the curated list.
  const description = typeof problem?.description === "string" ? problem.description : "";
  return /any order|order (?:does not|doesn't|doesn’t) matter/i.test(description);
}

function canonicalize(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value
    .map(canonicalize)
    .sort((left, right) => {
      const a = JSON.stringify(left);
      const b = JSON.stringify(right);
      return a < b ? -1 : a > b ? 1 : 0;
    });
}

/** Compare a judge result with the expected value, honoring any-order problems. */
export function valuesMatch(actual: unknown, expected: unknown, unordered: boolean): boolean {
  if (!unordered) return JSON.stringify(actual) === JSON.stringify(expected);
  return JSON.stringify(canonicalize(actual)) === JSON.stringify(canonicalize(expected));
}
