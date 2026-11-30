"""Create a candidate remote catalog; publishing remains a reviewed PR."""

import hashlib
import json
import pathlib
import re
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[2]
CATALOG = ROOT / "site" / "public" / "translate-env"
manifest_path = CATALOG / "manifest-v2.json"
manifest = json.loads(manifest_path.read_text())
requirements_path = CATALOG / "requirements.in"
requirements = requirements_path.read_text().splitlines()


# Let uv select the two upstream packages together while preserving all
# compatibility pins and preventing downgrades from the published catalog.
tracked = ("pdf2zh-next", "babeldoc")
solver_input = []
for line in requirements:
    name, separator, version = line.partition("==")
    if name in tracked and separator:
        line = f"{name}>={version}"
    solver_input.append(line)

with tempfile.TemporaryDirectory() as temp_dir:
    output = pathlib.Path(temp_dir) / "candidate.lock"
    subprocess.run(
        [
            "uv", "pip", "compile", "-", "--universal", "--python-version", "3.12",
            "--no-annotate", "--no-header", "--only-binary", ":all:",
            "--generate-hashes", "--quiet", "--output-file", str(output),
        ],
        input="\n".join(solver_input) + "\n",
        text=True,
        cwd=ROOT,
        check=True,
    )
    contents = output.read_bytes()


def locked_version(name):
    versions = set(re.findall(rf"^{re.escape(name)}==([^\s;]+)", contents.decode(), re.M))
    if len(versions) != 1:
        raise ValueError(f"Expected one universal version for {name}, got {sorted(versions)}")
    return versions.pop()


updates = {name: locked_version(name) for name in tracked}
candidate = []
for line in requirements:
    name = line.partition("==")[0]
    candidate.append(f"{name}=={updates[name]}" if name in updates else line)

if candidate == requirements:
    print("Translation environment already uses the latest compatible releases")
    raise SystemExit(0)

revision = manifest["revision"] + 1
lock_path = CATALOG / f"requirements-{revision}.lock"
manifest["revision"] = revision
manifest["requirementsUrl"] = (
    "https://visterainer.github.io/aidea-zotero/translate-env/"
    f"requirements-{revision}.lock"
)
manifest["requirementsSha256"] = hashlib.sha256(contents).hexdigest()
manifest["versions"].update(updates)
manifest["versions"]["pymupdf"] = locked_version("pymupdf")
lock_path.write_bytes(contents)
requirements_path.write_text("\n".join(candidate) + "\n")
manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
print(f"Created candidate translation environment revision {revision}")
