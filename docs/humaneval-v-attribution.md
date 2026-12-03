# HumanEval-V dataset attribution

The HumanEval-V coding tasks and diagrams imported by Codeforge originate from
the [HumanEval-V dataset](https://huggingface.co/datasets/HumanEval-V/HumanEval-V-Benchmark).
Its dataset card declares the dataset to be licensed under
[Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). The dataset's
paper describes the tasks as newly designed coding problems with diagrams made
from basic shapes.

Codeforge adapts the dataset by converting its function signatures and test
scripts to the platform's problem format, storing all 253 diagrams as local
PNG files, generating both Python and JavaScript starters, and adding problem
IDs, tags, and attribution. The original test scripts run as isolated Python
harnesses for both languages; JavaScript submissions are invoked through Node.js
inside the same container. NumPy and Matplotlib are pinned in the Python judge
image for tasks that import them. HumanEval-V does not supply difficulty
ratings, so Codeforge assigns Easy/Medium/Hard using a consistent complexity
rubric based on capability-tag count, required input count, and advanced
structure tags. These are platform categories, not official HumanEval-V ratings.

Problem titles are derived from each source function's description, and source
variants are identified in the title. The problem workspace shows representative
examples extracted from the test harness; the complete original harness remains
the authoritative judge, including for tasks whose generated outputs have no
single fixed expected value. Displayed serials use persistent database IDs so
variant source IDs such as `q1-2` remain unique in the problem list and workspace.

The imported descriptions link to this source and license. A copy of the
Apache-2.0 license is available at
[`/api/problem-assets/humaneval-v/LICENSE-2.0.txt`](../backend/public/problem-assets/humaneval-v/LICENSE-2.0.txt).
