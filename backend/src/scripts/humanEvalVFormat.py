import ast
import builtins
import html
import importlib
import inspect
import json
import re
import textwrap
import types


QID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,16}$")
ALLOWED_HARNESS_IMPORTS = {"numpy", "typing"}
ADVANCED_DIFFICULTY_TAGS = {
    "Backtracking",
    "Binary Tree",
    "Dynamic Programming",
    "Graph",
    "Recursion",
    "Shortest Path",
    "Topological Sort",
}
EXAMPLE_COUNT = 3


def parse_signature(source):
    source = source.strip()
    candidate = source

    try:
        tree = ast.parse(candidate)
    except SyntaxError:
        candidate = f"{source}\n    pass"
        tree = ast.parse(candidate)

    functions = [
        node
        for node in tree.body
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
    ]
    if len(functions) != 1 or functions[0].name != "solution":
        raise ValueError("function_signature must define a top-level solution function")
    if any(
        not isinstance(
            node,
            (
                ast.Import,
                ast.ImportFrom,
                ast.ClassDef,
                ast.FunctionDef,
                ast.AsyncFunctionDef,
            ),
        )
        for node in tree.body
    ):
        raise ValueError("function_signature contains unsupported top-level code")
    function = functions[0]

    docstring = ast.get_docstring(function) or ""
    body = function.body[1:] if docstring else function.body
    if not body:
        candidate = f"{source.rstrip()}\n    pass"

    args = function.args
    if args.vararg or args.kwarg or args.kwonlyargs:
        raise ValueError("variadic and keyword-only function parameters are unsupported")

    positional_count = len(args.posonlyargs) + len(args.args)
    optional_count = len(args.defaults)
    return candidate, docstring, positional_count - optional_count, positional_count


def _javascript_literal(node):
    return json.dumps(ast.literal_eval(node), ensure_ascii=False)


def _javascript_class(node):
    initializer = next(
        (
            method
            for method in node.body
            if isinstance(method, ast.FunctionDef) and method.name == "__init__"
        ),
        None,
    )
    if initializer is None:
        raise ValueError(f"{node.name} must define __init__ for JavaScript")

    parameters = initializer.args.args[1:]
    defaults = [None] * (len(parameters) - len(initializer.args.defaults))
    defaults.extend(initializer.args.defaults)
    parameter_names = {parameter.arg for parameter in parameters}
    declarations = []
    for parameter, default in zip(parameters, defaults):
        declaration = parameter.arg
        if default is not None:
            declaration += f" = {_javascript_literal(default)}"
        declarations.append(declaration)

    assignments = []
    for statement in initializer.body:
        if not isinstance(statement, ast.Assign) or len(statement.targets) != 1:
            continue
        target = statement.targets[0]
        if not (
            isinstance(target, ast.Attribute)
            and isinstance(target.value, ast.Name)
            and target.value.id == "self"
        ):
            continue

        value = statement.value
        if isinstance(value, ast.Name) and value.id in parameter_names:
            expression = value.id
        elif (
            isinstance(value, ast.IfExp)
            and isinstance(value.test, ast.Compare)
            and isinstance(value.test.left, ast.Name)
            and len(value.test.ops) == 1
            and isinstance(value.test.ops[0], ast.IsNot)
            and len(value.test.comparators) == 1
            and isinstance(value.test.comparators[0], ast.Constant)
            and value.test.comparators[0].value is None
            and isinstance(value.body, ast.Name)
            and value.body.id in parameter_names
        ):
            expression = f"{value.body.id} ?? {_javascript_literal(value.orelse)}"
        else:
            raise ValueError(
                f"Unsupported JavaScript constructor assignment in {node.name}"
            )
        assignments.append(f"    this.{target.attr} = {expression};")

    if not assignments:
        raise ValueError(f"{node.name} has no supported instance fields")
    return (
        f"class {node.name} {{\n"
        f"  constructor({', '.join(declarations)}) {{\n"
        + "\n".join(assignments)
        + "\n  }\n}"
    )


def javascript_starter(source):
    candidate = source.strip()
    try:
        tree = ast.parse(candidate)
    except SyntaxError:
        candidate += "\n    pass"
        tree = ast.parse(candidate)
    functions = [
        node
        for node in tree.body
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
        and node.name == "solution"
    ]
    if len(functions) != 1:
        raise ValueError("function_signature must define one top-level solution function")

    function = functions[0]
    if function.args.vararg or function.args.kwarg or function.args.kwonlyargs:
        raise ValueError("variadic and keyword-only function parameters are unsupported")
    parameters = [*function.args.posonlyargs, *function.args.args]
    defaults = [None] * (len(parameters) - len(function.args.defaults))
    defaults.extend(function.args.defaults)
    declarations = []
    for parameter, default in zip(parameters, defaults):
        declaration = parameter.arg
        if default is not None:
            declaration += f" = {_javascript_literal(default)}"
        declarations.append(declaration)

    classes = [
        _javascript_class(node)
        for node in tree.body
        if isinstance(node, ast.ClassDef)
    ]
    class_source = "\n\n".join(classes)
    if class_source:
        class_source += "\n\n"
    return (
        f"{class_source}function solution({', '.join(declarations)}) {{\n"
        "  // Implement your solution here.\n"
        "}\n"
    )


def normalize_test_script(test_script):
    tree = ast.parse(test_script)
    if not tree.body:
        raise ValueError("test_script is empty")

    terminal = tree.body[-1]
    if not (
        isinstance(terminal, ast.Expr)
        and isinstance(terminal.value, ast.Call)
        and isinstance(terminal.value.func, ast.Name)
        and terminal.value.func.id == "test"
        and not terminal.value.args
        and not terminal.value.keywords
    ):
        raise ValueError("test_script must end with a test() invocation")

    allowed_nodes = (
        ast.Import,
        ast.ImportFrom,
        ast.FunctionDef,
        ast.AsyncFunctionDef,
        ast.ClassDef,
        ast.Expr,
    )
    if any(not isinstance(node, allowed_nodes) for node in tree.body):
        raise ValueError("test_script contains unsupported top-level code")
    expressions = [node for node in tree.body if isinstance(node, ast.Expr)]
    if expressions != [terminal]:
        raise ValueError("test_script contains unsupported top-level expressions")
    if not any(
        isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
        and node.name == "test"
        for node in tree.body
    ):
        raise ValueError("test_script does not define test()")

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            modules = [alias.name for alias in node.names]
        elif isinstance(node, ast.ImportFrom):
            if node.level:
                raise ValueError("relative imports are unsupported in test_script")
            modules = [node.module or ""]
        else:
            continue
        if any(module not in ALLOWED_HARNESS_IMPORTS for module in modules):
            raise ValueError("test_script imports an unsupported module")

    body = "\n".join(test_script.splitlines()[: terminal.lineno - 1]).rstrip()
    return "from __future__ import annotations\n\n" + body + "\n"


def problem_title(qid, docstring, max_length=80):
    text = " ".join(textwrap.dedent(docstring).split())
    title = re.split(r"(?<=[.!?])\s+", text, maxsplit=1)[0].strip(" .!?")
    if not title:
        title = "Visual reasoning problem"
    title = title[0].upper() + title[1:]

    variant = re.fullmatch(r"q\d+-(\d+)", qid)
    suffix = f" (Variant {variant.group(1)})" if variant else ""
    available_length = max_length - len(suffix)
    if len(title) > available_length:
        title = title[: available_length - 3].rsplit(" ", 1)[0].rstrip(" .!?") + "..."
    return f"{title}{suffix}"


def rate_difficulty(tags, function_signature):
    capabilities = set(flatten_tags(tags))
    capabilities.discard("Visual Reasoning")
    _, _, min_args, _ = parse_signature(function_signature)

    score = max(0, len(capabilities) - 4) + max(0, min_args - 2)
    if capabilities.intersection(ADVANCED_DIFFICULTY_TAGS):
        score += 3

    if score <= 2:
        return "Easy"
    if score <= 5:
        return "Medium"
    return "Hard"


def _fixture_classes(function_signature):
    tree = ast.parse(function_signature)
    classes = {}
    for node in tree.body:
        if not isinstance(node, ast.ClassDef):
            continue
        initializer = next(
            (
                method
                for method in node.body
                if isinstance(method, ast.FunctionDef) and method.name == "__init__"
            ),
            None,
        )
        if initializer is None:
            raise ValueError(f"{node.name} must define __init__ for test examples")

        parameters = [*initializer.args.posonlyargs, *initializer.args.args][1:]
        defaults = [None] * (len(parameters) - len(initializer.args.defaults))
        defaults.extend(initializer.args.defaults)
        parameter_names = {parameter.arg for parameter in parameters}
        fields = []
        for statement in initializer.body:
            if not isinstance(statement, ast.Assign) or len(statement.targets) != 1:
                continue
            target = statement.targets[0]
            if not (
                isinstance(target, ast.Attribute)
                and isinstance(target.value, ast.Name)
                and target.value.id == "self"
            ):
                continue

            value = statement.value
            if isinstance(value, ast.Name) and value.id in parameter_names:
                fields.append((target.attr, value.id, None))
            elif (
                isinstance(value, ast.IfExp)
                and isinstance(value.test, ast.Compare)
                and isinstance(value.test.left, ast.Name)
                and len(value.test.ops) == 1
                and isinstance(value.test.ops[0], ast.IsNot)
                and len(value.test.comparators) == 1
                and isinstance(value.test.comparators[0], ast.Constant)
                and value.test.comparators[0].value is None
                and isinstance(value.body, ast.Name)
                and value.body.id in parameter_names
            ):
                fields.append((target.attr, value.body.id, ast.literal_eval(value.orelse)))
            else:
                raise ValueError(
                    f"Unsupported test fixture constructor assignment in {node.name}"
                )

        parameter_defaults = {
            parameter.arg: default
            for parameter, default in zip(parameters, defaults)
        }

        def initialize(
            self,
            *args,
            _parameters=parameters,
            _defaults=parameter_defaults,
            _fields=fields,
            _class_name=node.name,
        ):
            if len(args) > len(_parameters):
                raise TypeError(f"Too many arguments for {_class_name}")
            values = {}
            for index, parameter in enumerate(_parameters):
                if index < len(args):
                    values[parameter.arg] = args[index]
                elif parameter.arg in _defaults and _defaults[parameter.arg] is not None:
                    values[parameter.arg] = ast.literal_eval(_defaults[parameter.arg])
                else:
                    raise TypeError(f"Missing argument {parameter.arg} for {_class_name}")
            for field, parameter_name, fallback in _fields:
                value = values[parameter_name]
                setattr(self, field, fallback if value is None and fallback is not None else value)

        classes[node.name] = type(node.name, (), {"__init__": initialize})
    return classes


def _json_value(value, seen=None, depth=0):
    if seen is None:
        seen = {}
    if depth > 30:
        raise ValueError("Test example value is nested too deeply")
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if isinstance(value, dict):
        return {
            str(key): _json_value(item, seen, depth + 1)
            for key, item in value.items()
        }
    if isinstance(value, (list, tuple)):
        return [_json_value(item, seen, depth + 1) for item in value]
    if isinstance(value, (set, frozenset)):
        converted = [_json_value(item, seen, depth + 1) for item in value]
        return sorted(converted, key=lambda item: json.dumps(item, sort_keys=True))

    tolist = getattr(value, "tolist", None)
    if callable(tolist):
        return _json_value(tolist(), seen, depth + 1)

    fields = getattr(value, "__dict__", None)
    if isinstance(fields, dict):
        object_id = id(value)
        if object_id in seen:
            return {"$ref": seen[object_id]}
        label = next(
            (str(fields[name]) for name in ("val", "value", "id") if name in fields),
            type(value).__name__,
        )
        seen[object_id] = label
        return {
            str(key): _json_value(item, seen, depth + 1)
            for key, item in fields.items()
            if not key.startswith("_")
        }

    raise ValueError(f"Unsupported test example value: {type(value).__name__}")


def _json_text(value):
    return json.dumps(_json_value(value), ensure_ascii=False, indent=2, allow_nan=False)


def _expression_value(expression, local_values, global_values):
    allowed_nodes = (
        ast.Expression,
        ast.Constant,
        ast.Name,
        ast.Load,
        ast.List,
        ast.Tuple,
        ast.Set,
        ast.Dict,
        ast.BinOp,
        ast.UnaryOp,
        ast.BoolOp,
        ast.Compare,
        ast.IfExp,
        ast.Call,
        ast.keyword,
        ast.Subscript,
        ast.Slice,
        ast.ListComp,
        ast.SetComp,
        ast.DictComp,
        ast.comprehension,
        ast.Add,
        ast.Sub,
        ast.Mult,
        ast.Div,
        ast.FloorDiv,
        ast.Mod,
        ast.Pow,
        ast.UAdd,
        ast.USub,
        ast.Not,
        ast.And,
        ast.Or,
        ast.Eq,
        ast.NotEq,
        ast.Lt,
        ast.LtE,
        ast.Gt,
        ast.GtE,
        ast.In,
        ast.NotIn,
    )
    if any(not isinstance(node, allowed_nodes) for node in ast.walk(expression)):
        raise ValueError("Unsupported expression in expected test output")
    for node in ast.walk(expression):
        if isinstance(node, ast.Call) and not isinstance(node.func, ast.Name):
            raise ValueError("Unsupported call in expected test output")
    code = compile(ast.Expression(expression), "<test-example>", "eval")
    return eval(code, global_values, local_values)


def _expected_from_condition(test_function, frame, global_values):
    call_line = frame.f_lineno
    assigned_names = set()
    for node in ast.walk(test_function):
        if not isinstance(node, ast.Assign) or node.lineno != call_line:
            continue
        if any(
            isinstance(child, ast.Call)
            and isinstance(child.func, ast.Name)
            and child.func.id == "solution"
            for child in ast.walk(node.value)
        ):
            for target in node.targets:
                if isinstance(target, ast.Name):
                    assigned_names.add(target.id)

    local_values = dict(frame.f_locals)
    for conditional in sorted(
        (node for node in ast.walk(test_function) if isinstance(node, ast.If)),
        key=lambda node: node.lineno,
    ):
        if conditional.lineno <= call_line or not isinstance(conditional.test, ast.Compare):
            continue
        comparison = conditional.test
        candidates = [
            (comparison.left, comparator)
            for comparator in comparison.comparators
        ]
        candidates.extend(
            (comparator, comparison.left)
            for comparator in comparison.comparators
        )
        for tested, expected in candidates:
            if not isinstance(tested, ast.Name) or tested.id not in assigned_names:
                continue

            expected_names = {
                node.id for node in ast.walk(expected) if isinstance(node, ast.Name)
            }
            for assignment in sorted(
                (
                    node
                    for node in ast.walk(test_function)
                    if isinstance(node, (ast.Assign, ast.AnnAssign))
                    and call_line < node.lineno < conditional.lineno
                ),
                key=lambda node: node.lineno,
            ):
                value = assignment.value
                targets = assignment.targets if isinstance(assignment, ast.Assign) else [assignment.target]
                if value is None:
                    continue
                target_names = {
                    child.id
                    for target in targets
                    for child in ast.walk(target)
                    if isinstance(child, ast.Name)
                }
                if not target_names.intersection(expected_names):
                    continue
                try:
                    result = _expression_value(value, local_values, global_values)
                except Exception:
                    continue
                for target in targets:
                    if isinstance(target, ast.Name):
                        local_values[target.id] = result

            try:
                return _expression_value(expected, local_values, global_values), True
            except Exception:
                continue

    return None, False


def _assigned_before_call(test_function, name, call_line):
    for node in ast.walk(test_function):
        if isinstance(node, ast.For) and node.lineno < call_line:
            if any(isinstance(child, ast.Name) and child.id == name for child in ast.walk(node.target)):
                return True
        if isinstance(node, (ast.Assign, ast.AnnAssign, ast.AugAssign)) and node.lineno < call_line:
            targets = node.targets if isinstance(node, ast.Assign) else [node.target]
            if any(
                isinstance(child, ast.Name) and child.id == name
                for target in targets
                for child in ast.walk(target)
            ):
                return True
    return False


def extract_visible_test_cases(harness, function_signature, max_examples=EXAMPLE_COUNT):
    if max_examples < 1 or max_examples > EXAMPLE_COUNT:
        raise ValueError(f"max_examples must be between 1 and {EXAMPLE_COUNT}")

    harness_tree = ast.parse(harness)
    test_function = next(
        (
            node
            for node in harness_tree.body
            if isinstance(node, ast.FunctionDef) and node.name == "test"
        ),
        None,
    )
    if test_function is None:
        raise ValueError("judge_harness does not define test()")

    signature_tree = ast.parse(function_signature)
    solution = next(
        node
        for node in signature_tree.body
        if isinstance(node, ast.FunctionDef) and node.name == "solution"
    )
    parameters = [*solution.args.posonlyargs, *solution.args.args]

    numpy_stub = types.ModuleType("numpy")
    numpy_stub.array = lambda value, *args, **kwargs: value
    numpy_stub.array_equal = lambda *args, **kwargs: True
    numpy_stub.__dict__["__getattr__"] = lambda name: (_ for _ in ()).throw(
        RuntimeError(f"NumPy.{name} is unavailable during example extraction")
    )

    def safe_import(name, globals=None, locals=None, fromlist=(), level=0):
        if level or name not in ALLOWED_HARNESS_IMPORTS | {"__future__"}:
            raise ImportError(f"Unsupported import while extracting examples: {name}")
        if name == "numpy":
            return numpy_stub
        return importlib.import_module(name)

    safe_builtins = {
        name: getattr(builtins, name)
        for name in (
            "abs", "all", "any", "bool", "dict", "enumerate", "Exception",
            "BaseException", "filter", "float", "int", "isinstance", "iter", "len", "list",
            "map", "max", "min", "next", "object", "ord", "print", "range",
            "repr", "reversed", "round", "set", "slice", "sorted", "str",
            "sum", "tuple", "type", "ValueError", "TypeError", "zip",
            "AssertionError", "__build_class__",
        )
    }
    safe_builtins["__import__"] = safe_import
    global_values = {"__builtins__": safe_builtins, "__name__": "__main__"}
    global_values.update(_fixture_classes(function_signature))

    exec(compile(harness_tree, "<human-eval-v-harness>", "exec"), global_values)

    class StopExampleCapture(BaseException):
        pass

    class CapturedOutput:
        def __init__(self, expected, example):
            self.expected = expected
            self.example = example

        def __eq__(self, _other):
            return True

        def __ne__(self, other):
            self.example["expected"] = _json_text(other)
            self.example.pop("note", None)
            return False

        def __getattr__(self, name):
            if self.expected is None:
                raise AttributeError(name)
            return getattr(self.expected, name)

        def __getitem__(self, index):
            return self.expected[index]

        def __len__(self):
            return len(self.expected)

        def __iter__(self):
            return iter(self.expected)

        def __bool__(self):
            return bool(self.expected) if self.expected is not None else True

        def __round__(self, digits=None):
            return round(self.expected, digits) if digits is not None else round(self.expected)

    examples = []

    def capture_solution(*arguments, **keyword_arguments):
        frame = inspect.currentframe().f_back
        local_values = frame.f_locals
        expected = None
        has_expected = False

        for name in ("expected_output", "expected_result", "expected"):
            if name in local_values and _assigned_before_call(
                test_function,
                name,
                frame.f_lineno,
            ):
                expected = local_values[name]
                has_expected = True
                break
        if not has_expected and isinstance(local_values.get("test_case"), dict):
            case = local_values["test_case"]
            if "expected" in case:
                expected = case["expected"]
                has_expected = True
        if not has_expected:
            expected_values = local_values.get("expected_results")
            index = local_values.get("index", local_values.get("i"))
            if isinstance(expected_values, (list, tuple)) and isinstance(index, int):
                if 0 <= index < len(expected_values):
                    expected = expected_values[index]
                    has_expected = True
        if not has_expected:
            expected, has_expected = _expected_from_condition(
                test_function,
                frame,
                global_values,
            )

        named_input = {
            parameter.arg: value
            for parameter, value in zip(parameters, arguments)
        }
        named_input.update(keyword_arguments)
        example = {
            "input": _json_text(named_input) if named_input else "No arguments",
            "expected": _json_text(expected) if has_expected else None,
        }
        if not has_expected:
            example["note"] = (
                "The full dataset validator checks this generated output; "
                "there is no single fixed expected value."
            )
        examples.append(example)

        if len(examples) >= max_examples or not has_expected:
            raise StopExampleCapture()
        return CapturedOutput(expected if has_expected else None, example)

    global_values["solution"] = capture_solution
    try:
        global_values["test"]()
    except StopExampleCapture:
        pass
    except Exception as error:
        raise ValueError(f"Could not extract test examples: {error}") from error

    if not examples:
        raise ValueError("The judge harness did not call solution() during example extraction")
    return examples


def flatten_tags(value):
    if isinstance(value, dict):
        return [tag for item in value.values() for tag in flatten_tags(item)]
    if isinstance(value, (list, tuple)):
        return [tag for item in value for tag in flatten_tags(item)]
    if isinstance(value, str) and value.strip():
        return [value.strip()]
    return []


def render_description(qid, docstring, image_src):
    if not QID_PATTERN.fullmatch(qid):
        raise ValueError("qid contains unsupported characters")

    paragraphs = []
    for paragraph in re.split(r"\n\s*\n", textwrap.dedent(docstring).strip()):
        lines = [html.escape(line.strip()) for line in paragraph.splitlines() if line.strip()]
        if lines:
            paragraph_html = "<br>".join(lines)
            paragraphs.append(f"<p>{paragraph_html}</p>")

    if not paragraphs:
        paragraphs.append("<p>Use the diagram and function signature to solve this problem.</p>")

    safe_image_src = html.escape(image_src, quote=True)
    description = "".join(paragraphs)
    description += (
        f'<figure class="problem-diagram"><img src="{safe_image_src}" '
        f'alt="Diagram for HumanEval-V task {html.escape(qid, quote=True)}" '
        'loading="lazy" decoding="async"></figure>'
    )
    description += (
        '<p class="problem-attribution">Adapted from '
        '<a href="https://huggingface.co/datasets/HumanEval-V/HumanEval-V-Benchmark" '
        'rel="noopener noreferrer">HumanEval-V</a>; licensed under '
        '<a href="https://www.apache.org/licenses/LICENSE-2.0" '
        'rel="noopener noreferrer">Apache-2.0</a>. '
        "Problem formatting and test data were adapted for Codeforge. "
        "Difficulty is assigned by Codeforge's complexity rubric; HumanEval-V "
        "does not provide official difficulty ratings.</p>"
    )
    return description
