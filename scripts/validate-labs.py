import sys
import re
from pathlib import Path
import yaml

ROOT = Path("E:/kubernetes-handbook")
LABS_DIR = ROOT / "labs"
CHAPTERS_DIR = ROOT / "src" / "chapters"

NON_K8S_MANIFEST_NAMES = {
    "values.yaml",
    "values-prod.yaml",
    "values-dev.yaml",
    "chart.yaml",
    "kustomization.yaml",
    "kubeadm-config.yaml",
    "kubeadm-join.yaml",
}

errors = []
warnings = []

# 1. Validate all YAML files in labs/
yaml_files = sorted(list(LABS_DIR.rglob("*.yaml")) + list(LABS_DIR.rglob("*.yml")))
if not yaml_files:
    errors.append("No YAML files found under labs/")

for yf in yaml_files:
    raw = yf.read_text(encoding="utf-8")
    # Skip Helm Go-template files that contain {{ ... }} control blocks
    if "{{" in raw and "templates" in [p.lower() for p in yf.parts]:
        continue
    try:
        docs = list(yaml.safe_load_all(raw))
        if not docs:
            errors.append(f"{yf}: empty YAML file")
            continue
        if yf.name.lower() in NON_K8S_MANIFEST_NAMES:
            continue
        is_broken_audit = "ai-audit-broken" in [p.lower() for p in yf.parts]
        for idx, doc in enumerate(docs, start=1):
            if doc is None:
                continue
            if not isinstance(doc, dict):
                errors.append(f"{yf} (doc {idx}): expected mapping, got {type(doc).__name__}")
                continue
            if is_broken_audit:
                continue
            if doc.get("kind") in ("KubeletConfiguration", "ClusterConfiguration", "InitConfiguration", "JoinConfiguration"):
                continue
            for key in ("apiVersion", "kind", "metadata"):
                if key not in doc:
                    errors.append(f"{yf} (doc {idx}): missing required key '{key}'")
    except Exception as exc:
        errors.append(f"{yf}: YAML parse error: {exc}")

print(f"[validate] Checked {len(yaml_files)} YAML files in labs/")

# 2. Validate Day chapters
day_files = sorted(CHAPTERS_DIR.glob("day-*.md"))
if not day_files:
    errors.append("No day-*.md files found under src/chapters/")

required_markers = [
    "Section A",
    "Section B",
    "Section C",
    "Section D",
    "Section E",
    "Section F",
    "Section G",
    "Audit Answer Key",
    "Solution & Verification",
]

total_words = 0
for df in day_files:
    text = df.read_text(encoding="utf-8")
    clean = re.sub(r"<svg[\s\S]*?</svg>", " ", text)
    clean = re.sub(r"<[^>]+>", " ", clean)
    words = len(re.findall(r"\b\w+\b", clean))
    total_words += words
    print(f"[validate] {df.name}: {words} words")
    if words < 1800:
        errors.append(f"{df.name}: word count {words} is below minimum 1800")

    for marker in required_markers:
        if marker not in text:
            errors.append(f"{df.name}: missing required marker '{marker}'")

    in_code = False
    for lineno, line in enumerate(text.splitlines(), start=1):
        if line.strip().startswith("```"):
            in_code = not in_code
            continue
        if in_code and len(line) > 95:
            warnings.append(f"{df.name}:{lineno}: code line length {len(line)} > 95 chars")

print(f"[validate] Total Day chapters: {len(day_files)}, Total words: {total_words:,}")
if warnings:
    print(f"[validate] Code line length warnings (>95 chars): {len(warnings)}")

if errors:
    for e in errors:
        print(f"[ERROR] {e}", file=sys.stderr)
    sys.exit(1)

print("[validate] All checks PASSED.")
