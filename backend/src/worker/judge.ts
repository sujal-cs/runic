import { env } from "../config/env.js";
import { isUnordered, parseSignature, valuesMatch, type SignatureShape } from "../shared/checker.js";
import { resolveLanguage, SOURCE_DIR, type LanguageDefinition } from "../shared/languages.js";
import type { JudgeResult, JudgeStatus, TestResult } from "../shared/verdicts.js";
import { runContainer, type ContainerFile, type ContainerResult } from "./docker.js";

// Test-case evaluation. Everything here produces container specs; the actual
// untrusted process only ever exists inside `runContainer`.

export type SubmissionTestCase = { input: string; expected: string | null };

// Only identifier-shaped function names are interpolated into the generated
// driver. Snippets come from the database, but keeping the check local means a
// bad row cannot turn into injected code.
const FUNCTION_NAME = /^[A-Za-z_$][\w$]*$/;

const MEMORY_SIGNATURES =
  /JavaScript heap out of memory|MemoryError|std::bad_alloc|bad_alloc|Cannot allocate memory|Out of memory|Killed/i;

const RESULT_MARKER = "__CODEFORGE_RESULT__:";
const HARNESS_RESULT_MARKER = "__CODEFORGE_HARNESS_RESULT__:";

function extractFunctionName(snippet: string, definition: LanguageDefinition): string | null {
  if (!snippet) return null;
  // LeetCode starters often carry a commented-out helper definition (e.g.
  // `function ListNode(...)`) ahead of the real entry point, so comments must
  // not participate in the search.
  const source =
    definition.runtime === "python"
      ? snippet.replace(/#[^\n]*/g, "")
      : snippet.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  const patterns =
    definition.runtime === "python"
      ? [/^def\s+(\w+)\s*\(/m]
      : [
          /function\s+(\w+)\s*\(/,
          /var\s+(\w+)\s*=/,
          /let\s+(\w+)\s*=/,
          /const\s+(\w+)\s*=/,
          /(\w+)\s*\([^)]*\)\s*\{/,
        ];
  if (definition.runtime === "python") {
    const solutionClass = source.match(/^\s*class\s+Solution\b/m);
    if (solutionClass?.index !== undefined) {
      const method = source
        .slice(solutionClass.index)
        .match(/^\s+def\s+(\w+)\s*\(/m);
      if (method && FUNCTION_NAME.test(method[1])) return method[1];
    }
  }
  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (match && FUNCTION_NAME.test(match[1])) return match[1];
  }
  return null;
}

function parseExpected(raw: string | null): unknown {
  if (raw == null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function parseJudgeOutput(stdout: string): { actual: unknown; found: boolean } {
  const index = stdout.lastIndexOf(RESULT_MARKER);
  if (index === -1) return { actual: null, found: false };
  try {
    return { actual: JSON.parse(stdout.slice(index + RESULT_MARKER.length)), found: true };
  } catch {
    return { actual: null, found: false };
  }
}

function parseHarnessOutput(stdout: string): { passed: boolean; message?: string } | null {
  const index = stdout.lastIndexOf(HARNESS_RESULT_MARKER);
  if (index === -1) return null;
  try {
    const parsed: unknown = JSON.parse(stdout.slice(index + HARNESS_RESULT_MARKER.length));
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "passed" in parsed &&
      typeof parsed.passed === "boolean"
    ) {
      return {
        passed: parsed.passed,
        ...("message" in parsed && typeof parsed.message === "string"
          ? { message: parsed.message }
          : {}),
      };
    }
  } catch {
    return null;
  }
  return null;
}

/** Map a container outcome onto a per-test status. */
function classify(run: ContainerResult): JudgeStatus | "OK" {
  if (run.setupError) return "Judge Unavailable";
  if (run.outputLimitExceeded) return "Output Limit Exceeded";
  if (run.timedOut) return "Time Limit Exceeded";
  if (run.oomKilled) return "Memory Limit Exceeded";
  if (MEMORY_SIGNATURES.test(run.stderr)) return "Memory Limit Exceeded";
  // SIGKILL without our own timeout almost always means the OOM killer.
  if (run.exitCode === 137) return "Memory Limit Exceeded";
  if (run.exitCode !== 0) return "Runtime Error";
  return "OK";
}

function recordFromRun(
  testCase: SubmissionTestCase,
  run: ContainerResult,
  outcome: string,
  parsed: { actual: unknown; found: boolean },
  unordered: boolean,
): TestResult {
  const expected = parseExpected(testCase.expected);
  let status = outcome;

  if (
    status === "OK" &&
    testCase.expected !== null &&
    (!parsed.found ||
      !valuesMatch(parsed.actual, expected, unordered))
  ) {
    status = "Wrong Answer";
  }

  const markerIndex = run.stdout.lastIndexOf(RESULT_MARKER);
  const visibleStdout = markerIndex >= 0 ? run.stdout.slice(0, markerIndex) : run.stdout;

  return {
    passed: status === "OK",
    status,
    input: testCase.input,
    expected: testCase.expected,
    actual: parsed.found ? JSON.stringify(parsed.actual) : null,
    stdout: visibleStdout,
    stderr: run.stderr || run.setupError || "",
    runtimeMs: run.runtimeMs,
  };
}

// Hard failures are more actionable than a wrong answer, so they win when a
// submission fails several test cases for different reasons.
const SEVERITY: JudgeStatus[] = [
  "Judge Unavailable",
  "Judge Error",
  "Compilation Error",
  "Memory Limit Exceeded",
  "Time Limit Exceeded",
  "Output Limit Exceeded",
  "Runtime Error",
  "Wrong Answer",
  "Accepted",
];

function summarize(results: TestResult[]): JudgeStatus {
  for (const status of SEVERITY) {
    if (results.some((result) => result.status === status)) return status;
  }
  return "Accepted";
}

// Python inputs are Python literals, so they are left raw and evaluated with
// `ast.literal_eval` inside the container.
function rawArgLines(testCase: SubmissionTestCase): string[] {
  return testCase.input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function javascriptFiles(
  code: string,
  testCase: SubmissionTestCase,
  fnName: string,
  signature: SignatureShape,
): Record<string, ContainerFile> {
  // The input is embedded as raw text and parsed inside the container so the
  // driver mirrors how a submission is actually called: one JSON value per
  // line, with plain-text lines passed through untouched. Parameters and the
  // return value are converted from/to LeetCode's array notation for linked
  // lists and trees when the starter snippet declares those types.
  const script = `${code}

const __rawInput = ${JSON.stringify(testCase.input)};
const __args = __rawInput
  .split(/\\r?\\n/)
  .map((line) => line.trim())
  .filter((line) => line.length > 0)
  .map((line) => {
    try {
      return JSON.parse(line);
    } catch {
      return line;
    }
  });

// LeetCode provides ListNode/TreeNode to the starter code; expose the same
// names to the user's code (as globals, which a user-written declaration can
// shadow) and reuse whichever class is active for conversion.
if (typeof ListNode === "undefined") {
  globalThis.ListNode = class ListNode {
    constructor(val = 0, next = null) {
      this.val = val;
      this.next = next;
    }
  };
}
if (typeof TreeNode === "undefined") {
  globalThis.TreeNode = class TreeNode {
    constructor(val = 0, left = null, right = null) {
      this.val = val;
      this.left = left;
      this.right = right;
    }
  };
}
const __ListNodeClass = globalThis.ListNode ?? ListNode;
const __TreeNodeClass = globalThis.TreeNode ?? TreeNode;

function __buildList(values) {
  let head = null;
  let tail = null;
  for (const value of values) {
    const node = new __ListNodeClass(value);
    if (tail === null) head = node;
    else tail.next = node;
    tail = node;
  }
  return head;
}

function __dumpList(node) {
  const values = [];
  const seen = new Set();
  while (node !== null && node !== undefined && !seen.has(node)) {
    seen.add(node);
    values.push(node.val);
    node = node.next;
  }
  return values;
}

function __buildTree(values) {
  if (!values || values.length === 0 || values[0] === null) return null;
  const root = new __TreeNodeClass(values[0]);
  const queue = [root];
  let index = 1;
  while (queue.length > 0 && index < values.length) {
    const node = queue.shift();
    if (index < values.length) {
      const value = values[index];
      index += 1;
      if (value !== null) {
        node.left = new __TreeNodeClass(value);
        queue.push(node.left);
      }
    }
    if (index < values.length) {
      const value = values[index];
      index += 1;
      if (value !== null) {
        node.right = new __TreeNodeClass(value);
        queue.push(node.right);
      }
    }
  }
  return root;
}

function __dumpTree(root) {
  if (!root) return [];
  const values = [];
  const queue = [root];
  while (queue.length > 0) {
    const node = queue.shift();
    if (!node) {
      values.push(null);
      continue;
    }
    values.push(node.val);
    queue.push(node.left, node.right);
  }
  while (values.length > 0 && values[values.length - 1] === null) values.pop();
  return values;
}

const __nodeKinds = ${JSON.stringify(signature.params.map((param) => param.node))};
const __nodeCollections = ${JSON.stringify(signature.params.map((param) => param.collection))};

function __convert(value, kind) {
  if (value === null || value === undefined) return value;
  if (kind === "ListNode") return Array.isArray(value) ? __buildList(value) : value;
  if (kind === "TreeNode") return Array.isArray(value) ? __buildTree(value) : value;
  return value;
}

for (let index = 0; index < __args.length; index += 1) {
  const kind = __nodeKinds[index];
  if (kind === null || kind === undefined) continue;
  if (__nodeCollections[index] && Array.isArray(__args[index])) {
    __args[index] = __args[index].map((item) => __convert(item, kind));
  } else {
    __args[index] = __convert(__args[index], kind);
  }
}

(async () => {
  let __result;
  try {
    __result = await ${fnName}(...__args);
  } catch (error) {
    console.error(error && error.stack ? error.stack : String(error));
    process.exit(1);
  }
  const __returnKind = ${JSON.stringify(signature.returnNode)};
  if (__returnKind === "ListNode") __result = __dumpList(__result);
  else if (__returnKind === "TreeNode") __result = __dumpTree(__result);
  process.stdout.write(
    ${JSON.stringify(RESULT_MARKER)} +
      JSON.stringify(__result === undefined ? null : __result),
  );
})();
`;
  return { "main.js": { content: script } };
}

function pythonFiles(
  code: string,
  testCase: SubmissionTestCase,
  fnName: string,
  signature: SignatureShape,
): Record<string, ContainerFile> {
  const nodeKinds = signature.params.map((param) => param.node);
  const collections = signature.params.map((param) => param.collection);
  const driver = `import ast
import builtins
import json
import sys
from collections import deque

class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next

class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right

# Annotations in the starter snippet reference these names as bare globals, so
# they must resolve before the user's module is imported.
builtins.ListNode = ListNode
builtins.TreeNode = TreeNode

import solution

_ListNode = getattr(solution, "ListNode", ListNode)
_TreeNode = getattr(solution, "TreeNode", TreeNode)

def _build_list(values):
    head = tail = None
    for value in values:
        node = _ListNode(value)
        if tail is None:
            head = node
        else:
            tail.next = node
        tail = node
    return head

def _dump_list(node):
    values, seen = [], set()
    while node is not None and id(node) not in seen:
        seen.add(id(node))
        values.append(node.val)
        node = node.next
    return values

def _build_tree(values):
    if not values or values[0] is None:
        return None
    root = _TreeNode(values[0])
    queue = deque([root])
    index = 1
    while queue and index < len(values):
        node = queue.popleft()
        if index < len(values):
            value = values[index]
            index += 1
            if value is not None:
                node.left = _TreeNode(value)
                queue.append(node.left)
        if index < len(values):
            value = values[index]
            index += 1
            if value is not None:
                node.right = _TreeNode(value)
                queue.append(node.right)
    return root

def _dump_tree(root):
    if root is None:
        return []
    values, queue = [], deque([root])
    while queue:
        node = queue.popleft()
        if node is None:
            values.append(None)
            continue
        values.append(node.val)
        queue.append(node.left)
        queue.append(node.right)
    while values and values[-1] is None:
        values.pop()
    return values

def _convert(value, kind):
    if value is None:
        return value
    if kind == "ListNode":
        return _build_list(value) if isinstance(value, list) else value
    if kind == "TreeNode":
        return _build_tree(value) if isinstance(value, list) else value
    return value

_fn_name = ${JSON.stringify(fnName)}
if hasattr(solution, "Solution"):
    _fn = getattr(solution.Solution(), _fn_name)
else:
    _fn = getattr(solution, _fn_name)

_args = [ast.literal_eval(x) for x in ${JSON.stringify(rawArgLines(testCase))}]
_node_kinds = ${pythonValues(nodeKinds)}
_node_collections = ${pythonValues(collections)}

for index, kind in enumerate(_node_kinds):
    if kind is None or index >= len(_args):
        continue
    if _node_collections[index] and isinstance(_args[index], list):
        _args[index] = [_convert(item, kind) for item in _args[index]]
    else:
        _args[index] = _convert(_args[index], kind)

try:
    _result = _fn(*_args)
except Exception as exc:
    sys.stderr.write(str(exc))
    sys.exit(1)

_return_kind = ${signature.returnNode === null ? "None" : JSON.stringify(signature.returnNode)}
if _return_kind == "ListNode":
    _result = _dump_list(_result)
elif _return_kind == "TreeNode":
    _result = _dump_tree(_result)

sys.stdout.write(${JSON.stringify(RESULT_MARKER)} + json.dumps(_result))
`;
  return { "solution.py": { content: code }, "run.py": { content: driver } };
}

function pythonHarnessFiles(code: string, harness: string): Record<string, ContainerFile> {
  const driver = `import json
import sys

import solution
import harness

for _name, _value in vars(solution).items():
    if isinstance(_value, type) and not hasattr(harness, _name):
        setattr(harness, _name, _value)

harness.solution = getattr(solution, "solution", None)
if not callable(harness.solution):
    raise RuntimeError("Submission must define a callable solution function")

try:
    harness.test()
except AssertionError as error:
    sys.stdout.write(${JSON.stringify(HARNESS_RESULT_MARKER)} + json.dumps({
        "passed": False,
        "message": str(error),
    }))
else:
    sys.stdout.write(${JSON.stringify(HARNESS_RESULT_MARKER)} + json.dumps({"passed": True}))
`;
  return {
    "solution.py": { content: code },
    "harness.py": { content: harness },
    "run.py": { content: driver },
  };
}

function javascriptHarnessFiles(
  code: string,
  harness: string,
  pythonStarter: string,
): Record<string, ContainerFile> {
  // Keep the dataset's Python assertions unchanged and proxy each solution call to Node.
  const pythonDriver = `import json
import math
import os
import subprocess
import sys
import types

import harness
import python_starter

_classes = {
    name: value
    for name, value in vars(python_starter).items()
    if isinstance(value, type) and value.__module__ == python_starter.__name__
}
for _name, _value in vars(python_starter).items():
    if isinstance(_value, type) and not hasattr(harness, _name):
        setattr(harness, _name, _value)

_node = None
_protocol = None
_request_id = 0

def _encode(value, seen=None):
    if seen is None:
        seen = {}
    if value is None or isinstance(value, (bool, int, str)):
        return value
    if isinstance(value, float):
        if math.isfinite(value):
            return value
        return {"$cf_number": str(value)}
    if value.__class__.__module__.startswith("numpy"):
        if hasattr(value, "tolist"):
            return _encode(value.tolist(), seen)
        if hasattr(value, "item"):
            return _encode(value.item(), seen)
    if isinstance(value, (list, tuple, set)):
        identity = id(value)
        if identity in seen:
            return {"$cf_ref": seen[identity]}
        reference = str(identity)
        seen[identity] = reference
        kind = "Tuple" if isinstance(value, tuple) else "Set" if isinstance(value, set) else "Array"
        return {
            "$cf_id": reference,
            "$cf_type": kind,
            "$cf_items": [_encode(item, seen) for item in value],
        }
    if isinstance(value, dict):
        identity = id(value)
        if identity in seen:
            return {"$cf_ref": seen[identity]}
        reference = str(identity)
        seen[identity] = reference
        return {
            "$cf_id": reference,
            "$cf_type": "Dict",
            "$cf_fields": {str(key): _encode(item, seen) for key, item in value.items()},
        }
    if hasattr(value, "__dict__"):
        identity = id(value)
        if identity in seen:
            return {"$cf_ref": seen[identity]}
        reference = str(identity)
        seen[identity] = reference
        return {
            "$cf_id": reference,
            "$cf_type": type(value).__name__,
            "$cf_fields": {
                name: _encode(item, seen) for name, item in vars(value).items()
            },
        }
    raise TypeError("Unsupported JavaScript test argument: " + type(value).__name__)

def _expected_template():
    frame = sys._getframe(1)
    while frame is not None:
        for name, value in frame.f_locals.items():
            if "expected" in name.lower():
                return value
        frame = frame.f_back
    return None

def _decode(value, template=None, seen=None):
    if seen is None:
        seen = {}
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    if isinstance(value, list):
        template_items = template if isinstance(template, (list, tuple)) else ()
        items = [
            _decode(item, template_items[index] if index < len(template_items) else None, seen)
            for index, item in enumerate(value)
        ]
        return tuple(items) if isinstance(template, tuple) else items
    if not isinstance(value, dict):
        return value
    if "$cf_number" in value:
        return {"Infinity": math.inf, "-Infinity": -math.inf, "NaN": math.nan}.get(
            value["$cf_number"], math.nan
        )
    if "$cf_bigint" in value:
        return int(value["$cf_bigint"])
    reference = value.get("$cf_ref")
    if reference is not None:
        return seen.get(reference)
    reference = value.get("$cf_id")
    kind = value.get("$cf_type")
    if kind in ("Array", "Tuple", "Set"):
        result = []
        if reference is not None:
            seen[reference] = result
        template_items = template if isinstance(template, (list, tuple)) else ()
        if (
            template is not None
            and template.__class__.__module__.startswith("numpy")
            and hasattr(template, "tolist")
        ):
            template_items = template.tolist()
        decoded = [
            _decode(
                item,
                template_items[index] if index < len(template_items) else None,
                seen,
            )
            for index, item in enumerate(value.get("$cf_items", []))
        ]
        if kind == "Tuple" or isinstance(template, tuple):
            result = tuple(decoded)
        elif kind == "Set" or isinstance(template, set):
            result = set(decoded)
        elif (
            template is not None
            and template.__class__.__module__.startswith("numpy")
        ):
            numpy = sys.modules.get("numpy")
            result = numpy.asarray(decoded, dtype=template.dtype) if numpy else decoded
        else:
            result = decoded
        if reference is not None:
            seen[reference] = result
        return result
    fields = value.get("$cf_fields", {})
    template_is_object = template is not None and hasattr(template, "__dict__")
    if isinstance(template, dict) or (kind == "Dict" and not template_is_object):
        result = {}
        if reference is not None:
            seen[reference] = result
        for name, item in fields.items():
            result[name] = _decode(item, template.get(name) if isinstance(template, dict) else None, seen)
        return result
    value_type = _classes.get(kind)
    if value_type is None and template is not None and hasattr(template, "__dict__"):
        value_type = type(template)
    result = value_type.__new__(value_type) if value_type is not None else types.SimpleNamespace()
    if reference is not None:
        seen[reference] = result
    for name, item in fields.items():
        setattr(result, name, _decode(item, getattr(template, name, None), seen))
    return result

def _start_node():
    global _node, _protocol
    if _node is not None:
        return
    read_fd, write_fd = os.pipe()
    environment = os.environ.copy()
    environment["CODEFORGE_PROTOCOL_FD"] = str(write_fd)
    try:
        _node = subprocess.Popen(
            ["node", "/workspace/bridge.js"],
            stdin=subprocess.PIPE,
            stdout=sys.stderr,
            stderr=sys.stderr,
            text=True,
            bufsize=1,
            pass_fds=(write_fd,),
            env=environment,
        )
    except OSError:
        os.close(read_fd)
        raise
    finally:
        os.close(write_fd)
    _protocol = os.fdopen(read_fd, "r", encoding="utf-8")
    readiness = _protocol.readline()
    if not readiness or not json.loads(readiness).get("ready"):
        raise RuntimeError("JavaScript solution failed to initialize")

def solution(*args):
    global _request_id
    _start_node()
    _request_id += 1
    _node.stdin.write(json.dumps({
        "id": _request_id,
        "args": _encode(args),
    }, separators=(",", ":"), allow_nan=False) + "\\n")
    _node.stdin.flush()
    line = _protocol.readline()
    if not line:
        raise RuntimeError("JavaScript solution process exited unexpectedly")
    response = json.loads(line)
    if response.get("id") != _request_id:
        raise RuntimeError("JavaScript judge bridge returned an invalid response")
    if not response.get("ok"):
        raise RuntimeError(response.get("error", "JavaScript solution failed"))
    return _decode(response.get("value"), _expected_template())

harness.solution = solution
try:
    _start_node()
    harness.test()
except AssertionError as error:
    sys.stdout.write(${JSON.stringify(HARNESS_RESULT_MARKER)} + json.dumps({
        "passed": False,
        "message": str(error),
    }))
else:
    sys.stdout.write(${JSON.stringify(HARNESS_RESULT_MARKER)} + json.dumps({"passed": True}))
finally:
    if _node is not None and _node.poll() is None:
        _node.terminate()
        try:
            _node.wait(timeout=1)
        except subprocess.TimeoutExpired:
            _node.kill()
            _node.wait()
`;
  const nodeDriver = `const fs = require("node:fs");
const readline = require("node:readline");

const protocolFd = Number(process.env.CODEFORGE_PROTOCOL_FD);
const protocol = fs.createWriteStream(null, { fd: protocolFd, autoClose: false });
const source = fs.readFileSync("/workspace/solution.js", "utf8");
const submissionModule = { exports: {} };
const loaded = new Function(
  "require",
  "module",
  "exports",
  source + "\\nreturn {"
    + "solution: typeof solution === 'undefined' ? undefined : solution,"
    + "Solution: typeof Solution === 'undefined' ? undefined : Solution,"
    + "TreeNode: typeof TreeNode === 'undefined' ? undefined : TreeNode,"
    + "GraphNode: typeof GraphNode === 'undefined' ? undefined : GraphNode,"
    + "Node: typeof Node === 'undefined' ? undefined : Node"
    + "};"
)(require, submissionModule, submissionModule.exports);

let solutionFunction =
  loaded.solution || submissionModule.exports.solution || submissionModule.exports;
if (typeof solutionFunction !== "function" && typeof loaded.Solution === "function") {
  const instance = new loaded.Solution();
  if (typeof instance.solution === "function") {
    solutionFunction = instance.solution.bind(instance);
  }
}
if (typeof solutionFunction !== "function") {
  throw new Error("Submission must define a callable solution function");
}

const classes = {
  TreeNode: loaded.TreeNode,
  GraphNode: loaded.GraphNode,
  Node: loaded.Node
};

function decode(value, seen) {
  if (value === null || typeof value !== "object") return value;
  if (value.$cf_number !== undefined) {
    return { Infinity: Infinity, "-Infinity": -Infinity, NaN: NaN }[value.$cf_number];
  }
  if (value.$cf_bigint !== undefined) return BigInt(value.$cf_bigint);
  if (value.$cf_ref !== undefined) return seen.get(value.$cf_ref);
  const kind = value.$cf_type;
  if (kind === "Array" || kind === "Tuple" || kind === "Set") {
    const result = [];
    if (value.$cf_id !== undefined) seen.set(value.$cf_id, result);
    result.push(...(value.$cf_items || []).map((item) => decode(item, seen)));
    return result;
  }
  const Type = classes[kind];
  const result = Type ? Object.create(Type.prototype) : {};
  if (value.$cf_id !== undefined) seen.set(value.$cf_id, result);
  for (const [name, item] of Object.entries(value.$cf_fields || {})) {
    result[name] = decode(item, seen);
  }
  return result;
}

function encode(value, seen) {
  if (value === undefined || value === null) return null;
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : { $cf_number: String(value) };
  }
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return { $cf_bigint: value.toString() };
  if (typeof value !== "object") throw new Error("Unsupported JavaScript return value");
  if (seen.has(value)) return { $cf_ref: seen.get(value) };
  const reference = String(seen.size + 1);
  seen.set(value, reference);
  if (Array.isArray(value)) {
    return {
      $cf_id: reference,
      $cf_type: "Array",
      $cf_items: value.map((item) => encode(item, seen))
    };
  }
  const kind = value.constructor && value.constructor !== Object
    ? value.constructor.name
    : "Dict";
  const fields = {};
  for (const name of Object.keys(value)) fields[name] = encode(value[name], seen);
  return { $cf_id: reference, $cf_type: kind, $cf_fields: fields };
}

async function writeResponse(response) {
  await new Promise((resolve, reject) => {
    protocol.write(JSON.stringify(response) + "\\n", (error) => error ? reject(error) : resolve());
  });
}

(async () => {
  await writeResponse({ ready: true });
  const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of input) {
    const request = JSON.parse(line);
    try {
      const args = decode(request.args, new Map());
      const result = await solutionFunction(...args);
      await writeResponse({ id: request.id, ok: true, value: encode(result, new Map()) });
    } catch (error) {
      await writeResponse({
        id: request.id,
        ok: false,
        error: error && error.stack ? error.stack : String(error)
      });
    }
  }
})();
`;
  return {
    "solution.js": { content: code },
    "python_starter.py": { content: pythonStarter },
    "harness.py": { content: harness },
    "bridge.js": { content: nodeDriver },
    "run.py": { content: pythonDriver },
  };
}

function pythonValues(values: (string | null | boolean)[]): string {
  return `[${values
    .map((value) => {
      if (value === null) return "None";
      if (typeof value === "boolean") return value ? "True" : "False";
      return JSON.stringify(value);
    })
    .join(", ")}]`;
}

function looksLikeCompilationError(run: ContainerResult): boolean {
  return /SyntaxError|IndentationError|TabError/.test(run.stderr);
}

async function runTestCase(
  definition: LanguageDefinition,
  files: Record<string, ContainerFile>,
  entrypoint: string,
  jobId: string,
): Promise<ContainerResult> {
  return runContainer({
    image: definition.image,
    command: definition.run(entrypoint, ""),
    files,
    memoryMb: definition.memoryMb,
    cpuLimit: definition.cpuLimit,
    pidsLimit: definition.pidsLimit,
    timeoutMs: env.judge.timeoutMs,
    maxOutputBytes: env.judge.maxOutputBytes,
    tmpfsMb: env.judge.tmpfsMb,
    jobId,
  });
}

async function evaluateHarnessFiles(
  definition: LanguageDefinition,
  files: Record<string, ContainerFile>,
  jobId: string,
): Promise<JudgeResult> {
  const run = await runTestCase(
    definition,
    files,
    `${SOURCE_DIR}/run.py`,
    jobId,
  );
  const outcome = classify(run);
  const verdict = parseHarnessOutput(run.stdout);
  const status: JudgeStatus =
    outcome === "OK"
      ? verdict
        ? verdict.passed
          ? "Accepted"
          : "Wrong Answer"
        : "Runtime Error"
      : outcome === "Runtime Error" && looksLikeCompilationError(run)
        ? "Compilation Error"
        : outcome;

  const markerIndex = run.stdout.lastIndexOf(HARNESS_RESULT_MARKER);
  const visibleStdout = markerIndex >= 0 ? run.stdout.slice(0, markerIndex) : run.stdout;
  const result: TestResult = {
    passed: status === "Accepted",
    status,
    input: "Complete HumanEval-V test suite",
    expected: "All dataset checks pass",
    actual: verdict
      ? verdict.passed
        ? "All dataset checks passed"
        : verdict.message || "A dataset assertion failed"
      : null,
    stdout: visibleStdout,
    stderr: run.stderr || run.setupError || "",
    runtimeMs: run.runtimeMs,
  };
  const message = run.setupError;

  return {
    status,
    results: [result],
    runtimeMs: run.runtimeMs,
    ...(message ? { message } : {}),
  };
}

async function evaluatePythonHarness(
  definition: LanguageDefinition,
  code: string,
  harness: string,
  jobId: string,
): Promise<JudgeResult> {
  return evaluateHarnessFiles(definition, pythonHarnessFiles(code, harness), jobId);
}

async function evaluateJavaScriptHarness(
  definition: LanguageDefinition,
  code: string,
  harness: string,
  pythonStarter: string,
  jobId: string,
): Promise<JudgeResult> {
  const pythonDefinition = resolveLanguage("python3");
  if (!pythonDefinition) {
    return {
      status: "Judge Error",
      results: [],
      runtimeMs: 0,
      message: "The Python runtime required by this test harness is unavailable",
    };
  }
  const runner = { ...pythonDefinition, memoryMb: definition.memoryMb };
  return evaluateHarnessFiles(
    runner,
    javascriptHarnessFiles(code, harness, pythonStarter),
    jobId,
  );
}

export async function evaluateSubmission(
  language: string,
  code: string,
  problem: any,
  jobId: string,
): Promise<JudgeResult> {
  const definition = resolveLanguage(language);
  if (!definition || !definition.judgeable) {
    return {
      status: "Unsupported Language",
      results: [],
      runtimeMs: 0,
      message: `Language is not supported by the judge: ${language}`,
    };
  }

  const judgeHarness = problem.judgeHarness ?? problem.judge_harness;
  if (judgeHarness !== undefined && judgeHarness !== null) {
    if (typeof judgeHarness !== "string" || !judgeHarness.trim()) {
      return {
        status: "Judge Error",
        results: [],
        runtimeMs: 0,
        message: "The problem has an invalid judge harness",
      };
    }
    if (definition.runtime === "python") {
      return evaluatePythonHarness(definition, code, judgeHarness, jobId);
    }
    if (definition.runtime === "node") {
      const snippets = problem.codeSnippets || problem.code_snippets || {};
      const pythonStarter = snippets.python3;
      if (typeof pythonStarter !== "string" || !pythonStarter.trim()) {
        return {
          status: "Judge Error",
          results: [],
          runtimeMs: 0,
          message: "The JavaScript judge requires the Python starter for this problem",
        };
      }
      return evaluateJavaScriptHarness(
        definition,
        code,
        judgeHarness,
        pythonStarter,
        jobId,
      );
    }
    return {
      status: "Unsupported Language",
      results: [],
      runtimeMs: 0,
      message: "This problem is supported only in Python 3 and JavaScript",
    };
  }

  const testCases: SubmissionTestCase[] = Array.isArray(problem.testCases)
    ? problem.testCases
    : Array.isArray(problem.test_cases)
      ? problem.test_cases
      : [];

  if (testCases.length === 0) {
    return {
      status: "Judge Error",
      results: [],
      runtimeMs: 0,
      message: "This problem has no evaluation test cases",
    };
  }

  const snippets = problem.codeSnippets || problem.code_snippets || {};
  const keys = [language, language.toLowerCase(), definition.id, ...definition.aliases];
  const snippet =
    keys.map((key) => snippets[key]).find((value) => typeof value === "string" && value.length > 0) ?? "";
  const functionName = extractFunctionName(snippet, definition);

  if (!functionName) {
    return {
      status: "Judge Error",
      results: [],
      runtimeMs: 0,
      message: "Could not determine the entry point for this language",
    };
  }

  const signature = parseSignature(snippet, definition.runtime);
  const unordered = isUnordered(problem);

  const results: TestResult[] = [];
  let totalMs = 0;

  for (const testCase of testCases) {
    const files =
      definition.runtime === "python"
        ? pythonFiles(code, testCase, functionName, signature)
        : javascriptFiles(code, testCase, functionName, signature);
    const entrypoint =
      definition.runtime === "python" ? `${SOURCE_DIR}/run.py` : `${SOURCE_DIR}/main.js`;

    const run = await runTestCase(definition, files, entrypoint, jobId);
    totalMs += run.runtimeMs;

    const outcome = classify(run);
    const parsed = parseJudgeOutput(run.stdout);
    const record = recordFromRun(testCase, run, outcome, parsed, unordered);

    // A syntax error aborts before the user's function is ever called; report
    // it as a compilation failure rather than a runtime crash.
    if (record.status === "Runtime Error" && looksLikeCompilationError(run)) {
      record.status = "Compilation Error";
      record.passed = false;
    }

    results.push(record);

    // Deterministic failures stop the loop: repeating them for the remaining
    // test cases only burns the same timeout/compiler run again.
    if (
      record.status === "Compilation Error" ||
      outcome === "Time Limit Exceeded" ||
      outcome === "Memory Limit Exceeded" ||
      outcome === "Output Limit Exceeded" ||
      outcome === "Judge Unavailable"
    ) {
      break;
    }
  }

  const status = summarize(results);
  const unavailable = results.find((result) => result.status === "Judge Unavailable");
  const message = unavailable?.stderr;

  return {
    status,
    results,
    runtimeMs: totalMs,
    ...(message ? { message } : {}),
  };
}
