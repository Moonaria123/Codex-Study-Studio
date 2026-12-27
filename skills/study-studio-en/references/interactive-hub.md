# Interactive Study Hub

Use this reference when the requested Studio Modules include the unified interactive HTML. The bundled engine produces one dependency-free HTML file. It supports:

- expandable, searchable and zoomable mind maps with persisted nodes and camera state plus PNG/SVG export;
- editable flashcard libraries, recall/self-rating, filtering, saved progress and immutable checkpoints;
- four-option A-D MCQs in practice mode and optional timed exam mode;
- automatic and manual progress saving, explicit save/discard on in-app exit, attempt history, printable mistake notebook, complete JSON backup/restore, and optional readable HTML history archives.

The complete JSON backup is the recovery format. The HTML history archive contains history snapshots only and is an optional reading/merge format.

Switch between English and Simplified Chinese in the header. The hub remembers the choice without translating the material, questions or answers. A complete JSON backup includes plan preferences, map reading status and language. The separate HTML report merges history only. A Markdown summary helps a tutor continue the conversation.

Knowledge content in nodes, cards, questions, answers and explanations must be grounded in the target book. An official syllabus may guide coverage, emphasis and assessment format, but must not supply facts absent from the book. Keep source locators and clear original-question labels concise; do not add generic protective disclaimers to learner-facing content.

## Directory and build contract

Keep the hub registry and source JSON inside the course reading folder. Build the single HTML there:

    python "<skill-dir>/scripts/build_study_hub.py" --registry "<course-dir>/study-hub.json" --output "<course-dir>/StudyHub.html"

The builder refuses to replace an existing HTML unless --overwrite is supplied. Before overwriting a delivered hub, preserve the previous file in the course backup area and keep its cloud file ID when updating in place is required.

First replace `--output ...` with `--check` for a read-only report of missing explanations, source indexes, locators and direct links by chapter and ID. Structural checks cannot establish source fidelity. Verify the teaching content against the designated book. The builder also writes `OUTPUT.html.manifest.json` with hashes, the storage namespace and module counts. Inputs are relative to the registry. External inputs list only a filename and an `external` flag.

## Daily planning and review

The optional registry fields `interfaceLanguage` (`en` or `zh-CN`) and `studyPlan` set initial preferences. Choose the requested interface for a new course. Older registries start in English with a flexible daily estimate of 15 minutes. Learners can edit this in **Study plan**. Every plan field is optional in a registry.

- `dailyMinutes` accepts whole minutes from 5 to 180. `studyDays` is a non-empty set of distinct weekday numbers, Monday 1 to Sunday 7. By default all days are available.
- Set `chapterId` to an existing chapter to focus the plan. Omit it for the entire course. Other drafts stay available on Home. History and the notebook retain records from all chapters.
- `focus` accepts `balanced`, `review` (previously studied work only) or `quiz` (questions first). The optional `targetDate` is a real calendar date in `YYYY-MM-DD` format. It counts towards available study time. The pace check estimates first coverage.
- Days follow the course time zone. A map marked as read, a submitted card rating and an answered question count as 3, 1 and 2 estimated minutes respectively. Each item counts once per day. Unsubmitted exams supply no feedback. Saved work comes first and a planned set never silently replaces a draft.
- Missed items become eligible the next day. Correct answers and positive self-ratings on distinct days schedule reviews after 1, 3, 7, 14 and then 30 days. Unanswered items are not mistakes. The seven-day forecast uses observed results without guessing future performance. History records actual active time.

The learner can download a summary of preferences, progress and up to 15 weak or due items with available locators. It excludes submitted responses and details of unfinished exams. For the next session see [planning and tutoring](planning-and-tutoring.md).

## Upgrade an existing hub

Prefer the reviewed registry and original JSON. They can retain links absent from an older HTML. With only the single file, run the following commands.

    python "<skill-dir>/scripts/build_study_hub.py" --upgrade-from "<course-dir>/StudyHub.html" --check
    python "<skill-dir>/scripts/build_study_hub.py" --upgrade-from "<course-dir>/StudyHub.html" --output "<course-dir>/StudyHub-upgraded.html"

The upgrader parses one schema 1 JSON block with `id="hub-content"`, never executes the old scripts and always creates a separate copy. It adjusts relative source paths if the copy changes folders. It cannot reconstruct missing material. If the early shell stored metadata outside the payload, verify the original `courseTitle`, `storageKey`, `timeZone` and `downloadPrefix` before supplying missing fields via `--legacy-settings SETTINGS.json`. Supply a shared `examDurationMinutes` only when verified for the original chapters. Never copy personal settings into the skill.

Export the complete JSON in the original browser, import into the new copy and check the result. Different file paths can have separate storage. Failed imports preserve existing records. Download unreadable original data before restoring a complete backup. A history merge cannot overwrite those records. If two devices have competing final results or a draft and a final result for one session, keep both backups before choosing one complete version.

## Registry

Course-level identifiers are persistence contracts:

- courseId identifies compatible complete backups.
- storageKey is the browser-local persistence namespace. Keep it unchanged across future chapter additions.
- contentVersion identifies the embedded content edition. Increase it when content changes.
- downloadPrefix is a safe filename prefix using letters, digits, period, underscore or hyphen.
- timeZone is the IANA time zone used for displayed timestamps and downloaded dates. Use the user’s chosen course time zone; the UTC value below is an example, not a regional preset.

The builder validates timeZone through Python's standard zoneinfo database. If the host does not provide the requested IANA zone, report the limitation and run the build in an environment with the relevant system time-zone data; do not silently install tzdata.

Each chapter can provide studio, questions, or both. A studio file can contain a mind-map root, cards, or both. Empty or missing content is omitted from that chapter's available modules. examDurationMinutes is optional; omit it to offer untimed practice only.

Registry example:

    {
      "schema": 1,
      "courseId": "sample-biology",
      "courseTitle": "Foundations of Biology",
      "courseSubtitle": "SAMPLE COURSE",
      "contentVersion": "2026-11-01.1",
      "storageKey": "study-studio.sample-biology.v1",
      "downloadPrefix": "Biology",
      "timeZone": "UTC",
      "interfaceLanguage": "en",
      "studyPlan": {"dailyMinutes": 20, "studyDays": [1, 3, 5], "focus": "balanced"},
      "chapters": [
        {
          "id": "1",
          "number": 1,
          "title": "Cells",
          "studio": "Chapter 01/chapter-studio.json",
          "questions": "Chapter 01/chapter-questions.json"
        }
      ]
    }

Relative input paths resolve from the registry directory. Chapter IDs accept letters, digits, period, underscore and hyphen, must start with a letter or digit, and must remain stable.

## Studio JSON

Mind-map node IDs and flashcard IDs must be unique within the chapter and stable across editions. pages always means Arabic-numbered printed source pages and is an array of positive integers. For Roman-numbered front matter, ebook locations, named sections or non-paginated sources, put the locator text in section (or subsection for questions) and use an empty pages array. Empty page arrays are also allowed for clearly marked original or personal material.

    {
      "chapter": "1",
      "title": "Cells",
      "root": {
        "id": "c1-root",
        "label": "Cells",
        "summary": "Cells are the basic structural and functional units of life.",
        "section": "1",
        "pages": [3],
        "children": [
          {
            "id": "c1-membrane",
            "label": "Cell membrane",
            "summary": "A selectively permeable boundary.",
            "section": "1.1",
            "pages": [4],
            "children": []
          }
        ]
      },
      "cards": [
        {
          "id": "C1F01",
          "knowledge_ids": ["c1-membrane"],
          "section": "1.1",
          "topic": "Cell membrane",
          "question": "What is selective permeability?",
          "answer": "It permits some substances to cross more readily than others.",
          "hint": "Think about controlled movement.",
          "explanation": "Membrane composition and transport proteins affect passage.",
          "pitfall": "Selective does not mean completely impermeable.",
          "pages": [4],
          "kind": "Definition"
        }
      ]
    }

root may be omitted for a flashcard-only chapter. cards may be omitted or empty for a mind-map-only chapter. A node may include an optional string exam field.

## Node explanations and source indexes

For every newly authored node, provide a substantive `details` string and a verified `source` object. The short `summary` introduces the idea; `details` explains it in plain-text paragraphs, using only the target source. Explain the definition, mechanism, conditions, distinctions or worked reasoning that the source supports. Do not use generic learning instructions or neighbouring-node lists as a substitute for an explanation.

- `details`: non-empty plain text; separate paragraphs with `\n\n`. No HTML rendering.
- `source.title`: verified book/document title.
- `source.edition`: verified edition or frozen document revision.
- `source.pdfPages`: positive, one-based PDF **file** page numbers; use `[]` for non-PDF material.
- `source.url`: optional HTTP(S) URL or relative document path, such as `../book.pdf#page=18`. Use a frozen source link where possible. Links are opened only when the learner chooses them; the hub does not fetch sources automatically.

Keep `section` for the source section or other locator (including Markdown line ranges), and `pages` for **printed** page numbers. Verify the mapping between printed and PDF file pages against the document. Never infer a universal offset. Keep local book paths in the course data, not in the reusable skill.

The builder preserves older nodes without these fields; they continue to show the existing summary and locators. New nodes must include the full explanation and source index. Stable IDs and the storage key remain unchanged when enriching an existing map.

Interaction: single-click toggles a branch, double-click/double-tap opens details without toggling it, and Shift+Enter opens details from the keyboard. A leaf can also be opened with a single click or Enter. Escape closes the panel and returns focus. On narrow screens the panel is scrollable; changing nodes returns its content to the top.

## Question JSON

The bundled quiz renderer supports one answer chosen from exactly four string options: A, B, C and D. Do not represent multiple-select, free-response, matching or numeric-entry items as if they were supported. Extend and separately test the engine before using a new question type.

    {
      "chapter": "1",
      "title": "Cells",
      "questions": [
        {
          "id": "C1Q01",
          "number": 1,
          "marks": 1,
          "topic": "Cell membrane",
          "subsection": "1.1",
          "pages": [4],
          "learning_objectives": ["LO1"],
          "knowledge_points": ["c1-membrane"],
          "format": "mcq",
          "difficulty": "Foundation",
          "scenario_id": null,
          "scenario_title": null,
          "scenario": null,
          "stem": "Which statement best describes selective permeability?",
          "statements": [],
          "options": {
            "A": "Every substance crosses at the same rate.",
            "B": "No substance can cross.",
            "C": "Some substances cross more readily than others.",
            "D": "Only water can cross."
          },
          "answer": "C",
          "explanation": "A selectively permeable membrane controls relative ease of passage.",
          "option_analysis": {
            "A": "This removes selectivity.",
            "B": "This describes impermeability.",
            "C": "This is the defining idea.",
            "D": "Many substances besides water can cross."
          },
          "steps": ["Identify the meaning of selective.", "Choose the option describing different permeability."],
          "exam_tip": "Distinguish selective permeability from total blockage.",
          "pitfall": "Do not equate selective with water-only.",
          "original": true
        }
      ]
    }

Provide `id`, `stem`, `options`, `answer` and an accurate source locator. Use an empty `pages` list for an unpaginated source.

Link a card’s `knowledge_ids` and a question’s `knowledge_points` to verified node IDs in the same chapter. Only direct matches produce practice links from the map. When IDs are missing, related reading may include concepts from the same printed page or, for unpaginated material, an identical locator. These are candidates. Never treat a shared page as a verified concept match. Keep all four options non-empty. Marks default to one and may be any positive finite value. Missing question numbers follow bank order. A chapter supports up to 5,000 cards and 5,000 questions.

## Adding or revising chapters

1. Preserve courseId, storageKey, existing chapter IDs, node/card/question IDs and answer semantics.
2. Add or revise chapter source JSON, then update the registry. Increase contentVersion.
3. Build to a staging filename without --overwrite.
4. Test existing backup import and saved-session restoration as well as every new module.
5. Preserve the delivered HTML as a backup, then replace or upload the new version as requested. Verify bytes, name, MIME type and parent after a cloud write.

Drafts freeze the chapter content present when an attempt begins. History snapshots remain immutable. Stable IDs let mistake counts, old attempts and future content coexist predictably.

## Verification

At minimum:

- build succeeds and the manifest matches the registry;
- opening the HTML causes no console errors or network requests;
- each available tool opens for every chapter;
- mind-map state survives reload and both export buttons work;
- flashcard rating and quiz selection survive reload, save, resume and discard behave as labelled;
- quiz feedback is hidden during an unfinished exam;
- complete JSON backup round-trips maps, drafts, history, edits, plan, language and theme, including checks for damaged data, failed writes and conflicting sessions;
- verify short sets, days off, review after a day boundary, corrected items leaving the active queue, and navigation from map to practice and back to explanations;
- duplicate history import does not inflate mistakes;
- history snapshot, mistake notebook and browser print output remain readable at desktop and 360 px width.

Browser tabs cannot show a custom three-choice dialog during a direct close. The hub automatically saves on visibility/page lifecycle events; its own Exit action provides Save and exit, Discard progress and Keep studying.
