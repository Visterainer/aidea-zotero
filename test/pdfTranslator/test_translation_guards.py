"""Protocol, session isolation and PDF publication regressions; no external API."""

import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import pymupdf as pdf

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "addon" / "scripts"))
import aidea_bridge as bridge
from aidea_completion import IncompleteTranslation, SegmentCache, checked_json
from aidea_pdf_pipeline import finalize_output, restore_navigation
from aidea_scan_ocr import _needs_recognition


class TranslationGuards(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.source = self.root / "source.pdf"
        self.config = dict(provider="openai-compatible", apiBase="https://a.invalid/v1",
                           apiKey="test-credential")
        self.payload = dict(model="fixture", messages=[dict(role="user", content="private prompt")])

    def test_wrapped_warnings_count_once_and_ignore_only_the_output_naming_notice(self):
        log = bridge._EngineErrors()
        for line in [
            "[12/17/26 14:10:05] WARNING  WARNING:babeldoc.format.p translation_config.py:254",
            "                             df.translation_config:Wat",
            "                             ermark output mode is",
            "                             deprecated: it no longer",
            "                             adds a watermark; it",
            "                             still controls output file names and count.",
            "                    WARNING  WARNING:babeldoc.translation_config:Missing font",
            "                    WARNING  Translation result is the sa",
            "                             me as input",
            "                    WARNING  fallback to simple translation",
            "                    INFO     Completed",
            "UserWarning: legacy warning",
            "                    WARNING  translation result edit distance is too small",
        ]:
            log.feed(line)
        self.assertEqual(log.finish(), [])
        self.assertEqual(log.warning_stats, {
            "sameAsInput": 1, "fallbackToSimple": 1, "editDistanceSmall": 1, "other": 2,
        })

    def test_nonterminal_replies_are_never_rewritten_to_stop(self):
        for response in ({"error": {"message": "private prompt"}}, {},
                         {"choices": [{"message": {"content": ""}}]},
                         *({"choices": [dict(finish_reason=reason, message={"content": "partial"})]}
                           for reason in ("length", "content_filter", None, "tool_calls"))):
            proxy = bridge.OAuthCompatProxyServer(self.config)
            with self.subTest(response=response), patch.object(
                bridge, "_http_post_json_with_retry", return_value=json.dumps(response)
            ) as post:
                with self.assertRaises(IncompleteTranslation) as caught:
                    proxy.handle_chat_completion(self.payload)
                self.assertNotIn("private prompt", str(caught.exception))
                with self.assertRaises(IncompleteTranslation):
                    proxy.ensure_complete()
                with self.assertRaises(IncompleteTranslation):
                    proxy.handle_chat_completion(self.payload)
                self.assertEqual(post.call_count, 1)
        for data in (dict(stop_reason="max_tokens"), dict(status="failed"),
                     dict(status="incomplete"), dict(output=[dict(status="incomplete")])):
            with self.assertRaises(IncompleteTranslation):
                checked_json(json.dumps(data))

    def test_length_retries_a_real_budget_once(self):
        proxy = bridge.OAuthCompatProxyServer(self.config)
        with patch.object(bridge, "_http_post_json_with_retry", side_effect=[
            json.dumps({"choices": [dict(finish_reason=reason, message=dict(content=text))]})
            for reason, text in [("length", "part"), ("stop", "whole")]
        ]) as post:
            self.assertEqual(proxy.handle_chat_completion(dict(self.payload, max_tokens=100)), "whole")
            self.assertEqual([c.args[1]["max_tokens"] for c in post.call_args_list], [100, 200])
            proxy.ensure_complete()

    def test_upstream_failure_after_success_stops_further_requests_and_blocks_delivery(self):
        for failure, reason in ((RuntimeError("HTTP 401 from hidden: private"), "HTTP 401"),
                                (RuntimeError("HTTP 403 from hidden"), "HTTP 403"),
                                (RuntimeError("HTTP 429 from hidden"), "HTTP 429"),
                                (RuntimeError("HTTP 503 from hidden"), "HTTP 503"),
                                (OSError("hidden"), "NetworkError"),
                                (RuntimeError("unrecognized hidden response"), "provider_error")):
            proxy = bridge.OAuthCompatProxyServer(self.config)
            with self.subTest(reason=reason), patch.object(
                    proxy, "_dispatch", side_effect=["ok", failure, "should not run"]) as call:
                self.assertEqual(proxy._engine_request(self.payload), "ok")
                with self.assertRaisesRegex(RuntimeError, reason) as error:
                    proxy._engine_request(self.payload)
                self.assertNotIn("hidden", str(error.exception))
                with self.assertRaisesRegex(IncompleteTranslation, reason):
                    proxy._engine_request(self.payload)
                self.assertEqual(call.call_count, 2)
                with self.assertRaisesRegex(IncompleteTranslation, reason):
                    proxy.ensure_complete()

    def test_conflicting_local_limits_block_publication_and_never_reach_the_provider(self):
        proxy = bridge.OAuthCompatProxyServer(self.config)
        with patch.object(proxy, "_dispatch") as call:
            with self.assertRaises(bridge.TokenBudgetConflict):
                proxy._engine_request(dict(self.payload, max_tokens=512, max_completion_tokens=256))
            with self.assertRaisesRegex(IncompleteTranslation, "token_budget_conflict"):
                proxy._engine_request(self.payload)
            call.assert_not_called()
            with self.assertRaisesRegex(IncompleteTranslation, "token_budget_conflict"):
                proxy.ensure_complete()

    def test_codex_stream_requires_completed_event(self):
        delta = 'data: {"type":"response.output_text.delta","delta":"ok"}\n\n'
        for kind in ("response.incomplete", "response.failed", "error", "", "response.completed"):
            proxy = bridge.OAuthCompatProxyServer({"provider": "openai-codex", "accessToken": "mock"})
            with self.subTest(kind=kind), patch.object(bridge, "_http_post_json_with_retry",
                    return_value=delta + "data: " + json.dumps({"type": kind}) + "\n\ndata: [DONE]\n"):
                if kind == "response.completed":
                    self.assertEqual(proxy.handle_chat_completion(self.payload), "ok")
                else:
                    with self.assertRaises(IncompleteTranslation):
                        proxy.handle_chat_completion(self.payload)

    def test_only_verified_segments_resume_with_matching_document_and_route(self):
        self.source.write_bytes(b"stable source")
        checkpoint = self.root / "segments"
        task = dict(pdfPath=self.source, oauthProxy=self.config, providerId="p", targetLang="zh")
        cache = SegmentCache(checkpoint, task)
        with self.assertRaises(IncompleteTranslation):
            cache.put(self.payload, " ")
        cache.put(self.payload, "done")
        self.assertEqual(SegmentCache(checkpoint, task).get(self.payload), "done")
        self.assertIsNone(cache.get(dict(self.payload, model="other")))
        for diff in (dict(providerId="p2"), dict(targetLang="fr"),
                     dict(oauthProxy=dict(self.config, apiBase="https://b.invalid/v1"))):
            self.assertIsNone(SegmentCache(checkpoint, dict(task, **diff)).get(self.payload))
        self.source.write_bytes(b"changed bytes")
        self.assertIsNone(SegmentCache(checkpoint, task).get(self.payload))
        record, = checkpoint.iterdir()
        self.assertNotIn("private prompt", record.read_text())
        self.assertNotIn("test-credential", record.read_text())
        record.write_text(record.read_text().replace("done", "bad"))
        self.assertIsNone(cache.get(self.payload))

    def test_mixed_conclusion_late_reference_and_appendix(self):
        with pdf.open() as source:
            for lines in (["Conclusions"] + ["Important finding"] * 10 + ["References", "[1] Author"],
                          ["2 Taylor, Example paper."], ["3 Author, 2023."],
                          ["Appendix A", "Additional tests"], ["Further results"]):
                p = source.new_page()
                p.insert_text((40, 40), "\n".join(lines))
            source.save(self.source)
        opt_in = bridge.classify_reference_and_appendix_pages(self.source)
        self.assertEqual(opt_in["mixed_pages"], [1])
        self.assertEqual(opt_in["reference_pages"], [2, 3])
        self.assertEqual(opt_in["appendix_pages"], [4, 5])
        self.assertEqual(bridge.classify_reference_and_appendix_pages(self.source, False)["reference_pages"],
                         [2, 3, 4, 5])
        self.assertTrue(bridge.REFERENCE_HEADING_RE.match("参考文献："))

    def test_tiled_scans_and_watermarks_but_not_body_text_or_overlapping_figures(self):
        with pdf.open() as source:
            p = source.new_page(width=300, height=300)
            pix = pdf.Pixmap(pdf.csRGB, (0, 0, 30, 15), False)
            pix.clear_with(255)
            for _ in range(2):
                p.insert_image(pdf.Rect(0, 0, 300, 150), pixmap=pix)
            self.assertFalse(_needs_recognition(p))
            p.insert_image(pdf.Rect(0, 150, 300, 300), pixmap=pix)
            p.insert_text((20, 290), "Downloaded by institution")
            self.assertTrue(_needs_recognition(p))
            p.insert_text((20, 60), "Digital body text.\nA second searchable text line.")
            self.assertFalse(_needs_recognition(p))

    def test_overlay_is_searchable_and_never_applies_unrelated_redactions(self):
        with pdf.open() as source:
            p = source.new_page()
            p.insert_text((30, 60), "old title")
            box = pdf.Rect(15, 35, 300, 90)
            self.assertTrue(bridge._paint_overlay_translation(p, box, "New title"))
            self.assertEqual(p.get_text().strip(), "New title")
            self.assertFalse(bridge._paint_overlay_translation(p, box, "مرحبا"))
            p.insert_text((30, 210), "keep this")
            p.add_redact_annot(pdf.Rect(15, 180, 250, 230))
            self.assertFalse(bridge._paint_overlay_translation(p, box, "Another"))
            self.assertIn("keep this", p.get_text())

    def test_navigation_and_paired_pages(self):
        with pdf.open() as doc:
            doc.new_page()
            doc.new_page()
            doc[0].insert_link({"kind": pdf.LINK_GOTO, "from": pdf.Rect(20, 30, 70, 46),
                                "to": pdf.Point(10, 70), "page": 1})
            doc.set_toc([[1, "Jump", 2]])
            doc.set_page_labels([dict(startpage=0, style="D", prefix="X-", firstpagenum=1)])
            doc.save(self.source)
        with pdf.open(self.source) as source, pdf.open() as target:
            for _ in range(4):
                target.new_page()
            restore_navigation(source, target, dual=True, alternating=True, translated_first=True)
            with pdf.open(stream=target.tobytes(), filetype="pdf") as stored:
                self.assertEqual(stored[1].get_links()[0]["page"], 3)
                self.assertEqual(stored.get_toc()[0][2], 4)
                self.assertEqual([p.get_label() for p in stored], ["X-1", "X-1", "X-2", "X-2"])
        with pdf.open() as partial:
            partial.new_page()
            output = self.root / "short.pdf"
            partial.save(output)
        with self.assertRaises(ValueError):
            finalize_output(self.source, output, dual=False, alternating=False,
                            translated_first=False, log=lambda _: None)
