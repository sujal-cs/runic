import argparse
import hashlib
import json
import re
from pathlib import Path

from humanEvalVFormat import (
    QID_PATTERN,
    extract_visible_test_cases,
    flatten_tags,
    javascript_starter,
    normalize_test_script,
    parse_signature,
    problem_title,
    rate_difficulty,
    render_description,
)


DATASET_NAME = "HumanEval-V/HumanEval-V-Benchmark"
DATASET_REVISION = "51d998ed8a0d7f4afe340a821b21cf685ad1a81b"
DATASET_URL = f"https://huggingface.co/datasets/{DATASET_NAME}"
LICENSE = "Apache-2.0"
SNAPSHOT_SHA256 = "e7a05a272627bc9c4abe9518be5344279e1b9970682f8d8db56f519c329386c1"


def safe_slug(qid):
    slug = re.sub(r"[^a-z0-9-]+", "-", qid.lower()).strip("-")
    if not slug:
        raise ValueError(f"Invalid problem id: {qid!r}")
    return f"humaneval-v-{slug}"


def prepare_record(record, assets_dir):
    qid = str(record.get("qid", ""))
    if not QID_PATTERN.fullmatch(qid):
        raise ValueError(f"Invalid HumanEval-V qid: {qid!r}")

    source_signature = record.get("function_signature")
    test_script = record.get("test_script")
    if not isinstance(source_signature, str) or not isinstance(test_script, str):
        raise ValueError(f"{qid}: missing function_signature or test_script")

    starter, docstring, _, _ = parse_signature(source_signature)
    javascript = javascript_starter(source_signature)
    harness = normalize_test_script(test_script)
    test_cases = extract_visible_test_cases(harness, source_signature)
    diagram = record.get("diagram")
    image_bytes = diagram.get("bytes") if isinstance(diagram, dict) else None
    if not isinstance(image_bytes, bytes) or not image_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError(f"{qid}: missing or unsupported PNG diagram image")

    image_name = f"{qid}.png"
    image_path = assets_dir / image_name
    image_path.write_bytes(image_bytes)
    image_src = f"/api/problem-assets/humaneval-v/{image_name}"

    capabilities = flatten_tags(record.get("capability_aspects", {}))
    tags = list(dict.fromkeys(["Visual Reasoning", *capabilities]))

    return {
        "source_id": qid,
        "frontend_id": f"HEV-{qid}",
        "title": problem_title(qid, docstring),
        "slug": safe_slug(qid),
        "difficulty": rate_difficulty(tags, source_signature),
        "description": render_description(qid, docstring, image_src),
        "examples": [],
        "constraints": [],
        "test_cases": test_cases,
        "code_snippets": {"javascript": javascript, "python3": starter},
        "judge_harness": harness,
        "tags": tags,
        "acceptance_rate": None,
    }


def main():
    parser = argparse.ArgumentParser(
        description="Normalize a local HumanEval-V Parquet snapshot for Codeforge."
    )
    parser.add_argument("--parquet", required=True, type=Path)
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "data" / "humaneval-v",
    )
    args = parser.parse_args()
    if not args.parquet.is_file():
        parser.error(f"Parquet file does not exist: {args.parquet}")
    snapshot_sha256 = hashlib.sha256(args.parquet.read_bytes()).hexdigest()
    if snapshot_sha256 != SNAPSHOT_SHA256:
        raise RuntimeError(
            f"Unexpected dataset snapshot checksum {snapshot_sha256}; "
            f"expected {SNAPSHOT_SHA256}."
        )

    import pyarrow.parquet as parquet

    args.output_dir.mkdir(parents=True, exist_ok=True)
    assets_dir = args.output_dir / "assets"
    assets_dir.mkdir(parents=True, exist_ok=True)

    table = parquet.read_table(args.parquet)
    required_columns = {"qid", "function_signature", "test_script", "diagram"}
    missing_columns = required_columns.difference(table.column_names)
    if missing_columns:
        raise RuntimeError(f"Parquet snapshot is missing required columns: {sorted(missing_columns)}")

    rows = []
    seen_qids = set()
    for record in table.to_pylist():
        try:
            row = prepare_record(record, assets_dir)
        except Exception as error:
            qid = record.get("qid", "<unknown>")
            raise RuntimeError(f"Could not prepare HumanEval-V record {qid}: {error}") from error
        qid = str(record["qid"])
        if qid in seen_qids:
            raise RuntimeError(f"Duplicate HumanEval-V qid: {qid}")
        seen_qids.add(qid)
        rows.append(row)

    if not rows:
        raise RuntimeError("The HumanEval-V snapshot contains no problems")

    problems_path = args.output_dir / "problems.jsonl"
    with problems_path.open("w", encoding="utf-8") as output:
        for row in rows:
            output.write(json.dumps(row, ensure_ascii=False) + "\n")

    manifest = {
        "dataset": DATASET_NAME,
        "revision": DATASET_REVISION,
        "source_url": DATASET_URL,
        "license": LICENSE,
        "license_url": "https://www.apache.org/licenses/LICENSE-2.0",
        "record_count": len(rows),
        "judge_harness_version": 2,
        "snapshot_sha256": SNAPSHOT_SHA256,
    }
    (args.output_dir / "source.json").write_text(
        json.dumps(manifest, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Prepared {len(rows)} HumanEval-V problems in {args.output_dir}")


if __name__ == "__main__":
    main()
