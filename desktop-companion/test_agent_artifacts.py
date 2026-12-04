"""Tests for local Word and PowerPoint artifact generation."""
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import agent_artifacts


class ArtifactTests(unittest.TestCase):
    def test_document_is_created_and_verified(self):
        with tempfile.TemporaryDirectory() as folder:
            with patch.object(agent_artifacts, "_allowed_directory", return_value=Path(folder)), patch.object(agent_artifacts.os, "startfile", create=True):
                result = agent_artifacts.create_document({
                    "title": "Research Brief",
                    "filename": "brief.docx",
                    "sections": [{"heading": "Findings", "body": "Evidence-backed text."}],
                })
            self.assertTrue(result["success"], result)
            self.assertTrue(result["verified"])
            with zipfile.ZipFile(result["path"]) as archive:
                self.assertIsNone(archive.testzip())
                xml = archive.read("word/document.xml").decode("utf-8")
                self.assertIn("Research Brief", xml)
                self.assertIn("Evidence-backed text.", xml)

    def test_presentation_contains_requested_slides(self):
        with tempfile.TemporaryDirectory() as folder:
            with patch.object(agent_artifacts, "_allowed_directory", return_value=Path(folder)), patch.object(agent_artifacts.os, "startfile", create=True):
                result = agent_artifacts.create_presentation({
                    "title": "Research Deck",
                    "filename": "research.pptx",
                    "slides": [
                        {"title": "Overview", "bullets": ["Finding one", "Finding two"]},
                        {"title": "Conclusion", "bullets": ["Next steps"]},
                    ],
                })
            self.assertTrue(result["success"], result)
            self.assertTrue(result["verified"])
            self.assertEqual(result["slides"], 2)
            with zipfile.ZipFile(result["path"]) as archive:
                self.assertIsNone(archive.testzip())
                slide_files = [name for name in archive.namelist() if name.startswith("ppt/slides/slide") and name.endswith(".xml")]
                self.assertEqual(len(slide_files), 2)
                first = archive.read("ppt/slides/slide1.xml").decode("utf-8")
                self.assertIn("Overview", first)
                self.assertIn("Finding one", first)

    def test_existing_artifact_is_not_overwritten_without_confirmation(self):
        with tempfile.TemporaryDirectory() as folder:
            existing = Path(folder) / "existing.pptx"
            existing.write_bytes(b"keep this file")
            with patch.object(agent_artifacts, "_allowed_directory", return_value=Path(folder)), patch.object(agent_artifacts.os, "startfile", create=True):
                result = agent_artifacts.create_presentation({
                    "filename": "existing.pptx",
                    "slides": [{"title": "No overwrite", "bullets": []}],
                })
            self.assertTrue(result["requires_confirmation"])
            self.assertEqual(existing.read_bytes(), b"keep this file")


if __name__ == "__main__":
    unittest.main()
