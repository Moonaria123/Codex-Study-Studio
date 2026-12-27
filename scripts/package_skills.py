"""Package self-contained language skills and record release checksums."""

import hashlib
from pathlib import Path
import shutil
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SKILL_FILES = (
    "SKILL.md", "LICENSE", "LICENSING.md", "NOTICE.md", "agents/openai.yaml",
    "scripts/build_study_hub.py", "scripts/split_pdf.py",
    "references/delivery-and-checks.md", "references/interactive-hub.md",
    "references/planning-and-tutoring.md", "references/source-and-review.md", "references/studio-modules.md",
    "assets/document-templates/CharpterReview.md", "assets/document-templates/Outline.md",
    "assets/document-templates/Syllabus.md",
    *("assets/study-hub/" + name for name in (
        "dashboard.css", "dashboard.js", "flashcards.css", "flashcards.js", "history_archive.js",
        "hub.css", "hub.js", "hub_template.html", "i18n.js", "mindmap.css", "mindmap.js",
        "planner.js", "quiz.css", "quiz.js")),
)
SAMPLE_FILES = (
    "Outline.md", "README.md", "SOURCE.md", "Studio.json", "StudyHub.html",
    "StudyHub.html.manifest.json", "Syllabus.md", "study-hub.json",
    "_source/MICROSOFT-MIT-LICENSE.txt", "_source/curriculum-index.json",
    "_source/original-sha256.json", "_source/selected-excerpts.json",
    "_studio/BUILD.md", "_studio/CONTENT_VALIDATION.md", "_studio/author_demo.py",
    "_studio/chapter-questions.json", "_studio/chapter-studio.json", "_studio/content-validation.json",
    "_studio/freeze_source.py", "_studio/node-details.json", "_studio/slide-content.json",
    "_studio/validate_content.py",
    *("Chapter 04 - Tool Use/" + name for name in (
        "Chapter_Source.md", "CharpterReview.md", "Knowledge_Overview.png", "Knowledge_Overview.svg",
        "Lecture.mp4", "Lecture.pdf", "Lecture.pptx", "Lecture.srt", "LectureScript.md",
        "Lecture_Preview_15s.mp4", "Practice_and_Answers.pdf")),
)


def add_files(archive, directory, names):
    # A learner can keep local notes and exports alongside a course. Only ship reviewed files.
    for name in sorted(names):
        path = directory / name
        if not path.is_file() or path.resolve() != path.absolute():
            raise RuntimeError(f"Missing or redirected package file: {name}")
        archive.write(path, f"{directory.name}/{name}")


def main():
    output = ROOT / "dist"
    output.mkdir(exist_ok=True)
    checksums = []
    for language in ("en", "zh"):
        name = f"study-studio-{language}"
        source = ROOT / "skills" / name
        if not all((source / filename).is_file() for filename in ("LICENSE", "LICENSING.md", "NOTICE.md")):
            raise RuntimeError("Every skill archive must include its licence, policy and author notice")
        destination = output / f"{name}.zip"
        with zipfile.ZipFile(destination, "w", zipfile.ZIP_DEFLATED) as archive:
            add_files(archive, source, SKILL_FILES)
        with zipfile.ZipFile(destination) as archive:
            if archive.testzip() is not None:
                raise RuntimeError(f"Archive verification failed: {name}")
        checksums.append(f"{hashlib.sha256(destination.read_bytes()).hexdigest()}  {destination.name}")
        print(f"Packaged {destination.name}: {destination.stat().st_size} bytes")
    course = ROOT / "examples/ai-agents-tool-use"
    destination = output / "ai-agents-tool-use-example.zip"
    with zipfile.ZipFile(destination, "w", zipfile.ZIP_DEFLATED) as archive:
        add_files(archive, course, SAMPLE_FILES)
        archive.write(ROOT / "LICENSE", "ai-agents-tool-use/PROJECT-LICENSE.txt")
        archive.write(ROOT / "LICENSING.md", "ai-agents-tool-use/LICENSING.md")
        archive.write(ROOT / "skills/study-studio-en/NOTICE.md", "ai-agents-tool-use/PROJECT-NOTICE.md")
    with zipfile.ZipFile(destination) as archive:
        if archive.testzip() is not None:
            raise RuntimeError("Sample archive verification failed")
    checksums.append(f"{hashlib.sha256(destination.read_bytes()).hexdigest()}  {destination.name}")
    print(f"Packaged {destination.name}: {destination.stat().st_size} bytes")
    (output / "SHA256SUMS.txt").write_text("\n".join(checksums) + "\n", encoding="utf-8", newline="\n")
    published = ROOT / "docs/downloads"
    published.mkdir(exist_ok=True)
    for name in ("study-studio-en.zip", "study-studio-zh.zip", "ai-agents-tool-use-example.zip", "SHA256SUMS.txt"):
        shutil.copyfile(output / name, published / name)


if __name__ == "__main__":
    main()
