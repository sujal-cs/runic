import unittest

from humanEvalVFormat import (
    extract_visible_test_cases,
    javascript_starter,
    normalize_test_script,
    parse_signature,
    problem_title,
    rate_difficulty,
    render_description,
)


class HumanEvalVFormatTests(unittest.TestCase):
    def test_signature_is_starter_only_and_docstring_is_extracted(self):
        source = 'def solution(nums):\n    """Sum the values."""'

        starter, docstring, min_args, max_args = parse_signature(source)

        self.assertIn("pass", starter)
        self.assertEqual(docstring, "Sum the values.")
        self.assertEqual((min_args, max_args), (1, 1))

    def test_signature_preserves_dataset_starter_body(self):
        source = 'def solution(start, end):\n    """Find a path."""\n    graph = {}'

        starter, docstring, _, _ = parse_signature(source)

        self.assertIn("graph = {}", starter)
        self.assertEqual(docstring, "Find a path.")

    def test_signature_preserves_supporting_classes(self):
        source = (
            "class TreeNode:\n"
            "    def __init__(self, value):\n"
            "        self.value = value\n\n"
            "def solution(root: TreeNode):\n"
            '    """Process a tree."""'
        )

        starter, docstring, _, _ = parse_signature(source)

        self.assertIn("class TreeNode:", starter)
        self.assertIn("def solution(root: TreeNode):", starter)
        self.assertEqual(docstring, "Process a tree.")

    def test_javascript_starter_preserves_parameters_and_supporting_class_fields(self):
        source = (
            "class TreeNode:\n"
            "    def __init__(self, value, children=[None, None]):\n"
            "        self.value = value\n"
            "        self.children = children\n\n"
            "def solution(root: TreeNode):\n"
            '    """Process a tree."""'
        )

        starter = javascript_starter(source)

        self.assertIn("class TreeNode", starter)
        self.assertIn("this.children = children", starter)
        self.assertIn("function solution(root)", starter)

    def test_harness_removes_only_the_terminal_test_invocation(self):
        script = (
            "import numpy as np\n\n"
            "def test():\n"
            "    assert solution() == 1\n\n"
            "test()\n"
        )

        harness = normalize_test_script(script)

        self.assertIn("def test():", harness)
        self.assertNotIn("\ntest()\n", harness)

    def test_harness_defers_annotations_for_submission_types(self):
        script = (
            "def tree_depth(root: TreeNode):\n"
            "    return 0\n\n"
            "def test():\n"
            "    assert tree_depth(None) == 0\n\n"
            "test()\n"
        )

        harness = normalize_test_script(script)

        self.assertTrue(harness.startswith("from __future__ import annotations\n"))

    def test_harness_rejects_unapproved_imports_and_top_level_execution(self):
        with self.assertRaisesRegex(ValueError, "unsupported module"):
            normalize_test_script("import os\ndef test():\n    pass\ntest()\n")
        with self.assertRaisesRegex(ValueError, "unsupported top-level"):
            normalize_test_script("def test():\n    pass\nprint('unsafe')\ntest()\n")

    def test_examples_capture_literal_inputs_and_expected_outputs(self):
        source = (
            "def solution(value):\n"
            '    """Transform a value."""\n'
        )
        script = (
            "def test():\n"
            "    test_cases = [(2, 4), (3, 9)]\n"
            "    for value, expected_output in test_cases:\n"
            "        output = solution(value)\n"
            "        if output != expected_output:\n"
            "            raise AssertionError()\n"
            "test()\n"
        )

        examples = extract_visible_test_cases(
            normalize_test_script(script),
            source,
        )

        self.assertEqual(len(examples), 2)
        self.assertEqual(examples[0]["input"], '{\n  "value": 2\n}')
        self.assertEqual(examples[0]["expected"], "4")
        self.assertEqual(examples[1]["expected"], "9")

    def test_examples_resolve_computed_expected_values(self):
        source = "def solution(n):\n    pass\n"
        script = (
            "def reference(n):\n"
            "    return n * n\n\n"
            "def test():\n"
            "    for n in range(1, 4):\n"
            "        result = solution(n)\n"
            "        expected = reference(n)\n"
            "        if result != expected:\n"
            "            raise AssertionError()\n"
            "test()\n"
        )

        examples = extract_visible_test_cases(
            normalize_test_script(script),
            source,
        )

        self.assertEqual([example["expected"] for example in examples], ["1", "4", "9"])

    def test_examples_capture_expected_values_built_after_the_solution_call(self):
        source = "def solution(matrix):\n    pass\n"
        script = (
            "def test():\n"
            "    for matrix in [[[1, 2], [3, 4]]]:\n"
            "        original = [row[:] for row in matrix]\n"
            "        result = solution(matrix)\n"
            "        expected = []\n"
            "        for row_index in range(len(original) - 1, -1, -1):\n"
            "            expected.append(list(reversed(original[row_index])))\n"
            "        if result != expected:\n"
            "            raise AssertionError()\n"
            "test()\n"
        )

        examples = extract_visible_test_cases(
            normalize_test_script(script),
            source,
        )

        self.assertEqual(examples[0]["expected"], "[\n  [\n    4,\n    3\n  ],\n  [\n    2,\n    1\n  ]\n]")

    def test_examples_mark_generated_outputs_without_fixed_expectations(self):
        source = "def solution():\n    pass\n"
        script = (
            "import numpy as np\n\n"
            "def test():\n"
            "    output = np.array(solution())\n"
            "    if output.shape != (1, 2):\n"
            "        raise AssertionError()\n"
            "test()\n"
        )

        examples = extract_visible_test_cases(
            normalize_test_script(script),
            source,
        )

        self.assertEqual(examples[0]["input"], "No arguments")
        self.assertIsNone(examples[0]["expected"])
        self.assertIn("no single fixed expected value", examples[0]["note"])

    def test_graph_examples_serialize_cycles_as_references(self):
        source = (
            "class GraphNode:\n"
            "    def __init__(self, value, connected=None):\n"
            "        self.value = value\n"
            "        self.connected = connected if connected is not None else []\n\n"
            "def solution(start, path):\n"
            "    pass\n"
        )
        script = (
            "def test():\n"
            "    first = GraphNode(1)\n"
            "    second = GraphNode(2)\n"
            "    first.connected = [second]\n"
            "    second.connected = [first]\n"
            "    output = solution(first, [1, 2])\n"
            "    if output != True:\n"
            "        raise AssertionError()\n"
            "test()\n"
        )

        examples = extract_visible_test_cases(
            normalize_test_script(script),
            source,
        )

        self.assertIn('"$ref": "1"', examples[0]["input"])
        self.assertEqual(examples[0]["expected"], "true")

    def test_titles_use_the_problem_description_and_mark_variants_consistently(self):
        description = "Transform the input matrix based on the pattern shown in the figure."

        self.assertEqual(
            problem_title("q12", description),
            "Transform the input matrix based on the pattern shown in the figure",
        )
        self.assertEqual(
            problem_title("q12-2", description),
            "Transform the input matrix based on the pattern shown in the figure (Variant 2)",
        )
        self.assertEqual(problem_title("q99", ""), "Visual reasoning problem")

    def test_difficulty_rubric_assigns_all_three_levels(self):
        signature = "def solution(value):\n    pass\n"
        self.assertEqual(rate_difficulty(["Square", "Line"], signature), "Easy")
        self.assertEqual(
            rate_difficulty(
                ["Square", "Line", "Circle", "Grid", "Path", "Point", "Arrow"],
                signature,
            ),
            "Medium",
        )
        self.assertEqual(
            rate_difficulty(
                ["Binary Tree", "Square", "Line", "Circle", "Grid", "Path", "Point"],
                "def solution(root, target):\n    pass\n",
            ),
            "Hard",
        )

    def test_description_escapes_text_and_keeps_image_inline_between_content_and_credit(self):
        description = render_description(
            "q1",
            "Compare <left> & right.",
            "/api/problem-assets/humaneval-v/q1.png",
        )

        self.assertIn("Compare &lt;left&gt; &amp; right.", description)
        self.assertLess(description.index('src="/api/problem-assets/humaneval-v/q1.png"'), description.index("Adapted from"))
        self.assertNotIn("leetcode.com", description)
        self.assertIn("Codeforge's complexity rubric", description)
        self.assertIn("does not provide official difficulty ratings", description)


if __name__ == "__main__":
    unittest.main()
