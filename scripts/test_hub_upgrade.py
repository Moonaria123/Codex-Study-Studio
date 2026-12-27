"""Check the planner and the non-executing migration path with synthetic courses."""

from __future__ import annotations

import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
BUILDER = ROOT / "skills/study-studio-en/scripts/build_study_hub.py"
SPEC = importlib.util.spec_from_file_location("hub_builder", BUILDER)
builder = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(builder)


class HubUpgradeTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="study-upgrade-")
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.old = self.root / "original.html"
        self.out = self.root / "output" / "copy.html"
        self.registry = self.root / "registry.json"
        self.definition = {
            "schema": 1, "courseId": "demo", "courseTitle": "A & B", "contentVersion": "2",
            "storageKey": "demo.1", "downloadPrefix": "Demo", "timeZone": "UTC",
            "interfaceLanguage": "zh-CN", "studyPlan": {"dailyMinutes": 10, "studyDays": [5, 1, 4]},
            "chapters": [{"id": "intro", "number": 1, "studio": "notes.json", "questions": "items.json"}],
        }
        self.write("registry.json", self.definition)
        self.write("notes.json", {
            "chapter": "intro", "title": "Untrusted </script><img src=x> & __APP__",
            "root": {"id": "term", "label": "History", "section": "1", "details": "Line 1\n\nLine 2",
                     "pages": [6], "source": {"title": "Book", "edition": "First", "pdfPages": [10],
                                               "url": "Book%20Name.pdf#page=10"}},
            "cards": [{"id": "f1", "question": "Home", "answer": "Check answer", "knowledge_ids": ["term"]}]
        })
        self.write("items.json", {"chapter": "intro", "questions": [
            {"id": "q1", "stem": "Check answer", "options": dict(zip("ABCD", "abcd")),
             "marks": 2.5, "answer": "C", "knowledge_points": ["term"], "pages": [6]}
        ]})

    def write(self, name, obj):
        path = self.root / name
        path.write_text(json.dumps(obj, ensure_ascii=False), encoding="utf-8")
        return path

    def embed(self, obj):
        payload = json.dumps(obj).replace("<", "\\u003c")
        self.old.write_text('<script>alert("do-not-copy")</script>'
                            '<script type="application/json" id="hub-content">' + payload + '</script>', encoding="utf-8")

    def test_registry_defaults_validation_and_link_coverage(self):
        data, _ = builder.load_course(self.registry)
        self.assertEqual(data["interfaceLanguage"], "zh-CN")
        self.assertEqual(data["studyPlan"]["studyDays"], [1, 4, 5])
        chapter = builder.coverage(data)["chapters"][0]
        self.assertEqual(chapter["cards"]["linkedToMap"], 1)
        self.assertEqual(chapter["questions"]["linkedToMap"], 1)
        self.assertEqual(chapter["cards"]["withoutLocator"], ["f1"])
        self.assertEqual(chapter["nodesMissingSource"], [])
        self.assertEqual(data["chapters"][0]["questions"][0]["number"], 1)
        self.assertEqual(data["chapters"][0]["questions"][0]["marks"], 2.5)
        for value in [[], {"studyDays": [1, 1]}, {"studyDays": [True]}, {"studyDays": []}, {"dailyMinutes": -1},
                      {"dailyMinutes": 2.5}, {"dailyMinutes": 181}, {"focus": "unknown"}, {"targetDate": "2027-02-29"},
                      {"targetDate": "2026-W01-4"}, {"unrecognised": True}]:
            with self.subTest(plan=value), self.assertRaises(builder.BuildError):
                builder.study_plan(value)
        with self.assertRaises(builder.BuildError):
            builder.load_course(self.write("wrong.json", {**self.definition, "interfaceLanguage": "bad"}))
        with self.assertRaises(builder.BuildError):
            builder.load_course(self.write("unknown-chapter.json", {**self.definition, "studyPlan": {"chapterId": "missing"}}))
        self.assertFalse(self.out.exists())

    def test_upgrade_preserves_course_and_rebases_links_without_executing_source(self):
        manifest = builder.build(self.registry, self.old, False)
        self.assertEqual([i["file"] for i in manifest["inputs"]], ["registry.json", "notes.json", "items.json"])
        self.assertNotIn(str(self.root), json.dumps(manifest))
        before = self.old.read_bytes()
        self.assertNotIn(b"</script><img src=x>", before)
        builder.build(self.old, self.out, False, upgrade=True)
        revised = builder.embedded_course(self.out, None)
        original = builder.embedded_course(self.old, None)
        self.assertEqual(revised["chapters"][0]["root"]["source"]["url"], "../Book%20Name.pdf#page=10")
        revised["chapters"][0]["root"]["source"]["url"] = "Book%20Name.pdf#page=10"
        self.assertEqual(revised, original)
        self.assertEqual(before, self.old.read_bytes())
        self.assertIn("Required Notice: Copyright", self.out.read_text(encoding="utf-8"))

    def test_duplicate_or_ambiguous_html_markers_are_rejected(self):
        element = '<script type="application/json" id="hub-content">{}</script>'
        for markup in ["", element + element, element[:-9], element.replace("application/json", "text/javascript"),
                       element.replace('id="hub-content"', 'id="x" id="hub-content"'), "<!--" + element + "-->"]:
            self.old.write_text(markup, encoding="utf-8")
            with self.subTest(markup=markup), self.assertRaises(builder.BuildError):
                builder.build(self.old, self.out, False, upgrade=True)
        self.assertFalse(self.out.exists())

    def test_legacy_hub_takes_explicit_metadata_only_and_never_opens_chapter_paths(self):
        data, _ = builder.load_course(self.registry)
        for key in ["storageKey", "courseTitle", "timeZone", "downloadPrefix"]:
            del data[key]
        del data["chapters"][0]["examDurationMinutes"]
        self.embed(data)
        with self.assertRaisesRegex(builder.BuildError, "verified --legacy-settings"):
            builder.build(self.old, self.out, False, upgrade=True)
        settings = {key: self.definition[key] for key in ["storageKey", "courseTitle", "timeZone", "downloadPrefix"]}
        settings["examDurationMinutes"] = 19.5
        legacy = self.write("legacy.json", settings)
        builder.build(self.old, self.out, False, upgrade=True, legacy_settings=legacy)
        upgraded = builder.embedded_course(self.out, None)
        self.assertEqual(upgraded["storageKey"], "demo.1")
        self.assertEqual(upgraded["chapters"][0]["examDurationMinutes"], 19.5)
        self.assertNotIn("do-not-copy", self.out.read_text(encoding="utf-8"))
        data["chapters"][0]["questions"] = "do-not-open.json"
        self.embed(data)
        with self.assertRaisesRegex(builder.BuildError, "inline chapter data"):
            builder.load_course(self.old, upgrade=True, legacy_settings=legacy)
        self.write("legacy.json", {**settings, "moduleId": "change-id"})
        with self.assertRaisesRegex(builder.BuildError, "unknown fields"):
            builder.load_course(self.old, upgrade=True, legacy_settings=legacy)

    def test_on_upgrade_no_clobber_source_or_output(self):
        builder.build(self.registry, self.old, False)
        expected = self.old.read_bytes()
        for target, overwrite in [(self.old, False), (self.old, True), (self.out, True)]:
            with self.assertRaises(builder.BuildError):
                builder.build(self.old, target, overwrite, upgrade=True)
        self.out.parent.mkdir(exist_ok=True)
        self.out.write_text("preserve this", encoding="utf-8")
        with self.assertRaises(builder.BuildError):
            builder.build(self.old, self.out, False, upgrade=True)
        self.assertEqual(self.out.read_text(), "preserve this")
        self.assertEqual(self.old.read_bytes(), expected)

    def test_check_is_read_only_even_with_output_and_legacy_data(self):
        before = {p.name:p.read_bytes() for p in self.root.iterdir()}
        args = ["builder", "--check", "--registry", str(self.registry), "--output", str(self.out)]
        with patch("sys.argv", args), patch("builtins.print") as out:
            self.assertEqual(builder.main(), 0)
            self.assertEqual(json.loads(out.call_args.args[0])["structure"], "valid")
        self.assertEqual(before, {p.name:p.read_bytes() for p in self.root.iterdir()})

    def test_invalid_numbers_and_blank_options_fail_before_writes(self):
        for raw in ["NaN", "Infinity", "-Infinity", "1e400"]:
            with self.assertRaises(builder.BuildError):
                builder.parse_json(raw, "test")
        with self.assertRaises(builder.BuildError):
            builder.normalize_question({"id":"a", "stem":"question", "answer":"A", "options":dict(zip("ABCD", "a bc"))}, "q")
        for fields in [{"pages": [100001]}, {"id": "x" * 161}, {"explanation": "🐦" * 10001}]:
            with self.assertRaises(builder.BuildError):
                builder.normalize_card({"id": "x", "question": "q", "answer": "a", **fields}, "card")


if __name__ == "__main__":
    unittest.main()
