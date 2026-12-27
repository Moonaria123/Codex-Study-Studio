# Rebuild the open-course demonstration

Run from the repository root. The skill itself does not require these media-production dependencies; they are used only to reproduce this example.

## Teaching content and study hub

The reviewed source extracts, course index and generator are included. The full upstream READMEs and third-party diagrams used during review are not published.

```sh
python examples/ai-agents-tool-use/_studio/validate_content.py
python skills/study-studio-en/scripts/build_study_hub.py --registry examples/ai-agents-tool-use/study-hub.json --check
python skills/study-studio-en/scripts/build_study_hub.py --registry examples/ai-agents-tool-use/study-hub.json --output /your/staging/StudyHub.html
```

Build into a new staging location. The builder refuses an existing output unless `--overwrite` is explicitly supplied. The manifest lists paths relative to the registry and records the engine version separately from the unchanged lesson edition. Check the HTML and manifest before copying them into the example. The published demo uses the same HTML bytes.

`author_demo.py` regenerates the reviewed data and foundation documents from the bundled extracts. Running it replaces those generated files and resets their production statuses, so use a separate copy when experimenting. Preserve the course, chapter, question and card IDs when updating a live course.

The map's detailed explanations live in `node-details.json`, keyed by the stable node IDs. `author_demo.py` includes them and adds frozen source links when generating `chapter-studio.json`. Check each explanation against the included source excerpts before rebuilding the hub.

## Media production used for this release

The release was produced on Windows with Python 3.12, `python-pptx`, ReportLab, Pillow, Microsoft PowerPoint, Windows Speech, FFmpeg and an existing Playwright/Edge installation. These dependencies are not installed automatically. The video uses Microsoft Zira (en-US).

```powershell
python scripts/media_build.py prepare --course ai-agents-tool-use
powershell -File scripts/media_windows.ps1 -Stage render -Course ai-agents-tool-use
powershell -File scripts/media_windows.ps1 -Stage audio -Course ai-agents-tool-use
node scripts/media_overview.cjs --course ai-agents-tool-use
python scripts/media_build.py assemble --course ai-agents-tool-use
python scripts/media_verify.py --course ai-agents-tool-use
```

Use a Python environment that already provides the named packages. The verifier additionally uses `pypdf`. `NODE_PATH` can point to an existing Playwright installation. Rendering intermediates remain under `_studio/render/`; deliverables go into the manifest's `chapter_dir`.

Review rendered slides, PDF pages, diagrams, video frames and narration before publishing a revision. Automated decoding does not establish pronunciation quality. Copy the final preview into `docs/demo/Lecture_Preview_15s.mp4` and the validated hub into `docs/demo/StudyHub.html`.

## Showcase and release packages

```sh
python scripts/build_showcase.py
python scripts/package_skills.py
python scripts/check_repository.py
python scripts/test_hub_upgrade.py
node --test scripts/test_planner.cjs
node scripts/qa_planner.cjs
```

The showcase reads sample counts from its content data. Packaging writes two skill ZIPs, the offline example ZIP and SHA-256 checksums under `dist/` and copies them to `docs/downloads/`. The explicit file lists in `scripts/package_skills.py` exclude notebooks, local records and rendering intermediates. The release check compares every archive member with its source. Run `node scripts/qa_hub_upgrade.cjs OLD.html NEW.html` only on trusted copies of this lesson to test an upgrade in fresh browser profiles.
