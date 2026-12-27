"""Check release invariants with the Python standard library."""

import ast
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import tempfile
import zipfile
from urllib.parse import unquote

from package_skills import SAMPLE_FILES, SKILL_FILES

ROOT = Path(__file__).resolve().parents[1]


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def main():
    checks = []
    required_notices = [line for line in (ROOT / "LICENSE").read_text(encoding="utf-8").splitlines()
                        if line.startswith("Required Notice:")]
    require(any("Moonaria123" in line for line in required_notices), "Original author notice missing")
    for filename in ("NOTICE.md", "LICENSING.md"):
        contents = (ROOT / filename).read_text(encoding="utf-8")
        require(all(line in contents.splitlines() for line in required_notices), "Required author notice drift")
    for path in (ROOT / "scripts").glob("*.py"):
        ast.parse(path.read_text(encoding="utf-8"), filename=path.name)
    checks.append("Python helper syntax")
    for language in ("en", "zh"):
        skill = ROOT / "skills" / f"study-studio-{language}"
        text = (skill / "SKILL.md").read_text(encoding="utf-8")
        require(text.startswith(f"---\nname: study-studio-{language}\n"), "Skill identity mismatch")
        require((skill / "LICENSE").read_bytes() == (ROOT / "LICENSE").read_bytes(), "Missing package licence")
        require((skill / "LICENSING.md").read_bytes() == (ROOT / "LICENSING.md").read_bytes(), "Package licensing policy drift")
        require(all(line in (skill / "NOTICE.md").read_text(encoding="utf-8").splitlines()
                    for line in required_notices), "Package author notice missing")
        for script in (skill / "scripts").glob("*.py"):
            ast.parse(script.read_text(encoding="utf-8"), filename=script.name)
        for doc in [skill / "SKILL.md", *(skill / "references").glob("*.md")]:
            for target in re.findall(r"\]\(([^)]+)\)", doc.read_text(encoding="utf-8")):
                if "://" not in target and not target.startswith("#"):
                    linked = (doc.parent / unquote(target.split("#")[0])).resolve()
                    require(linked.is_relative_to(skill) and linked.is_file(), f"Broken skill link in {doc.name}: {target}")
    en = ROOT / "skills/study-studio-en"
    zh = ROOT / "skills/study-studio-zh"
    for folder in ("scripts", "assets/study-hub"):
        paths = {Path(member) for member in SKILL_FILES if member.startswith(folder + "/")}
        for skill in (en, zh):
            files = {p.relative_to(skill) for p in (skill / folder).rglob("*")
                     if p.is_file() and "__pycache__" not in p.parts}
            require(files == paths, f"Review runtime file list for {skill.name}/{folder}")
        for path in paths:
            require((en / path).read_bytes() == (zh / path).read_bytes(), f"Runtime language drift: {path.name}")
    checks.append("Two complete licensed skill packages with identical runtimes")
    downloads = ROOT / "docs/downloads"
    expected_archives = {"study-studio-en.zip", "study-studio-zh.zip", "ai-agents-tool-use-example.zip"}
    checksums = dict(line.split(maxsplit=1)[::-1] for line in (downloads / "SHA256SUMS.txt").read_text().splitlines())
    require(set(checksums) == expected_archives, "Published archive list mismatch")
    for name, expected_hash in checksums.items():
        path = downloads / name
        require(hashlib.sha256(path.read_bytes()).hexdigest() == expected_hash, "Published archive checksum mismatch")
        prefix = name.removesuffix(".zip").removesuffix("-example")
        licence_name = "PROJECT-LICENSE.txt" if name.endswith("-example.zip") else "LICENSE"
        with zipfile.ZipFile(path) as archive:
            require(archive.testzip() is None, "Published archive is corrupt")
            for archived, source in ((licence_name, "LICENSE"), ("LICENSING.md", "LICENSING.md")):
                contents = archive.read(f"{prefix}/{archived}").decode("utf-8").replace("\r\n", "\n")
                require(contents == (ROOT / source).read_text(encoding="utf-8"), "Published archive licensing drift")
            notice_name = "PROJECT-NOTICE.md" if name.endswith("-example.zip") else "NOTICE.md"
            notice = archive.read(f"{prefix}/{notice_name}").decode("utf-8").splitlines()
            require(all(line in notice for line in required_notices), "Published archive author notice missing")
            sample = name.endswith("-example.zip")
            base = ROOT / ("examples" if sample else "skills") / prefix
            expected = {filename: base / filename for filename in (SAMPLE_FILES if sample else SKILL_FILES)}
            if sample:
                expected.update({"PROJECT-LICENSE.txt": ROOT / "LICENSE", "LICENSING.md": ROOT / "LICENSING.md",
                                 "PROJECT-NOTICE.md": en / "NOTICE.md"})
            require(sorted(archive.namelist()) == sorted(f"{prefix}/{member}" for member in expected),
                    f"Unreviewed, duplicate or missing files in {name}")
            for member, source in expected.items():
                packaged, current = archive.read(f"{prefix}/{member}"), source.read_bytes()
                if member in ("LICENSE", "PROJECT-LICENSE.txt"):
                    packaged, current = (value.replace(b"\r\n", b"\n") for value in (packaged, current))
                require(packaged == current, f"Stale package file in {name}: {member}")
    checks.append("Published downloads, checksums and embedded licensing policy")
    spec = importlib.util.spec_from_file_location("installer", ROOT / "scripts/install.py")
    installer = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(installer)
    with tempfile.TemporaryDirectory(prefix="study-studio-install-test-") as directory:
        destination = Path(directory) / "skills"
        paths = installer.install("both", destination)
        require(len(paths) == 2 and all((p / "SKILL.md").is_file() for p in paths), "Installation incomplete")
        sentinel = paths[0] / "user-note.txt"
        sentinel.write_text("preserve user work", encoding="utf-8")
        try:
            installer.install("both", destination)
        except FileExistsError:
            pass
        else:
            raise RuntimeError("Installer overwrote an existing skill")
        require(sentinel.read_text() == "preserve user work", "Existing content changed")
        second = Path(directory) / "partial"
        (second / "study-studio-zh").mkdir(parents=True)
        try:
            installer.install("both", second)
        except FileExistsError:
            pass
        else:
            raise RuntimeError("Installer ignored a second-target collision")
        require(not (second / "study-studio-en").exists(), "Preflight changed the first target before finding a conflict")
    checks.append("Real installation, no-overwrite and both-package preflight")
    for name in ("README.md", "README.zh-CN.md", "NOTICE.md", "LICENSING.md"):
        for target in re.findall(r"\]\(([^)]+)\)", (ROOT / name).read_text(encoding="utf-8")):
            if "://" not in target and not target.startswith("#"):
                require((ROOT / unquote(target.split("#")[0])).is_file(), f"Broken link in {name}: {target}")
    checks.append("README and attribution local links")
    course = ROOT / "examples/ai-agents-tool-use"
    manifest = json.loads((course / "StudyHub.html.manifest.json").read_text(encoding="utf-8"))
    require(hashlib.sha256((course / "StudyHub.html").read_bytes()).hexdigest() == manifest["sha256"], "Hub checksum mismatch")
    for item in manifest["inputs"]:
        require(not Path(item["file"]).is_absolute() and ":" not in item["file"], "Private absolute source path")
        require(hashlib.sha256((course / item["file"]).read_bytes()).hexdigest() == item["sha256"], "Source checksum mismatch")
    require((ROOT / "docs/demo/StudyHub.html").read_bytes() == (course / "StudyHub.html").read_bytes(), "Hosted hub drift")
    checks.append("Portable source manifest and hosted hub byte parity")
    spec = importlib.util.spec_from_file_location("builder", en / "scripts/build_study_hub.py")
    builder = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(builder)
    data, _ = builder.load_course(course / "study-hub.json")
    require(data["moduleId"] == "study-studio-ai-agents-tool-use"
            and data["storageKey"] == "study-studio.ai-agents-tool-use.v1"
            and data["timeZone"] == "UTC" and data["studyPlan"] == builder.study_plan({})
            and [chapter["id"] for chapter in data["chapters"]] == ["4"],
            "The public demo must contain only the reviewed lesson and default plan")
    chapter = builder.coverage(data)["chapters"][0]
    require(not chapter["nodesMissingDetails"] and not chapter["nodesMissingSource"]
            and all(not chapter[key]["withoutMapLink"] and not chapter[key]["withoutLocator"]
                    for key in ("cards", "questions")), "The sample has unlinked practice or missing sources")
    require(manifest["runtimeVersion"] == builder.RUNTIME_VERSION == (ROOT / "VERSION").read_text().strip(),
            "Study Hub engine version drift")
    with tempfile.TemporaryDirectory(prefix="study-studio-rebuild-") as directory:
        rebuilt = Path(directory) / "StudyHub.html"
        builder.build(course / "study-hub.json", rebuilt, False)
        require(rebuilt.read_bytes() == (course / "StudyHub.html").read_bytes(), "Demo was not rebuilt from the current engine")
        require(all(line in rebuilt.read_text(encoding="utf-8").splitlines() for line in required_notices),
                "Standalone study hub is missing the original author notice")
    checks.append("Fresh build matches demo and both skill archives match source")
    result = {"status": "PASS", "checks": checks}
    print(json.dumps(result, indent=2))
    return result


if __name__ == "__main__":
    main()
