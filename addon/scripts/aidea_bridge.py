#!/usr/bin/env python3
"""
aidea_bridge.py - bridge between AIdea Zotero plugin and pdf2zh_next CLI

Usage: python aidea_bridge.py <task.json>
"""

import base64

from aidea_completion import (
    IncompleteTranslation, SegmentCache, checked_json, checked_responses, validate_segment,
)
import hmac
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
import uuid
import random
import threading
from collections import deque, OrderedDict
from pathlib import Path
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    import pymupdf as fitz
except Exception:
    fitz = None


def _ensure_loopback_no_proxy(env):
    entries = []
    seen = set()
    for key in ("NO_PROXY", "no_proxy"):
        for entry in re.split(r"[,;\s]+", str(env.get(key, "") or "")):
            value = entry.strip()
            normalized = value.lower()
            if value and normalized not in seen:
                entries.append(value)
                seen.add(normalized)
    for value in ("localhost", "127.0.0.1", "::1"):
        if value.lower() not in seen:
            entries.append(value)
            seen.add(value.lower())
    bypass = ",".join(entries)
    env["NO_PROXY"] = bypass
    env["no_proxy"] = bypass
    return env


def _is_persian_layout_target(lang):
    return str(lang or "").strip().lower().replace("_", "-") in ("fa", "fa-ir")


def _prepare_pdf2zh_runtime_env(target_lang="", scan_ocr=False, translate_table_text=False, rust=False):
    """
    Build a subprocess env for pdf2zh_next that injects a sitecustomize patch.

    Rationale:
    babeldoc may select the `modelscope` upstream for model assets; its RapidOCR
    URL can return 404 in some regions. We remap modelscope model URLs to the
    known-good huggingface URLs at interpreter startup.
    """
    patch_dir = tempfile.mkdtemp(prefix="aidea-pdf2zh-patch-")
    sitecustomize_path = os.path.join(patch_dir, "sitecustomize.py")
    patch_code = (
        "import sys\n"
        "try:\n"
        "    from babeldoc.assets import embedding_assets_metadata as _m\n"
        "    _hf_rapid = _m.TABLE_DETECTION_RAPIDOCR_MODEL_URL.get('huggingface')\n"
        "    if _hf_rapid:\n"
        "        _m.TABLE_DETECTION_RAPIDOCR_MODEL_URL['modelscope'] = _hf_rapid\n"
        "    _hf_doc = _m.DOC_LAYOUT_ONNX_MODEL_URL.get('huggingface')\n"
        "    if _hf_doc:\n"
        "        _m.DOC_LAYOUT_ONNX_MODEL_URL['modelscope'] = _hf_doc\n"
        "except Exception:\n"
        "    pass\n"
    )
    if not rust:
        patch_code += (
            "\n"
            "try:\n"
            "    import importlib.util\n"
            "    from pathlib import Path\n"
            "    _spec = importlib.util.find_spec('babeldoc.format.pdf.document_il.midend.il_translator_llm_only')\n"
            "    if _spec and _spec.origin:\n"
            "        _path = Path(_spec.origin)\n"
            "        _text = _path.read_text(encoding='utf-8')\n"
            "        _bad = \"            for input_ in inputs:\\n                input_[2].unicode = input_[5]\\n\"\n"
            "        _good = (\n"
            "            \"            for input_index, input_ in enumerate(inputs):\\n\"\n"
            "            \"                original_unicodes = input_[5]\\n\"\n"
            "            \"                if isinstance(original_unicodes, list) and input_index < len(original_unicodes):\\n\"\n"
            "            \"                    input_[2].unicode = original_unicodes[input_index]\\n\"\n"
            "        )\n"
            "        if _bad in _text:\n"
            + (
                # For Persian the adapter already runs in an isolated worker. Keep
                # the existing batch-retry fix in memory too; do not write into a
                # managed/read-only environment or race another running Zotero.
                "            import importlib.machinery as _im\n"
                "            class _FixedLoader(_im.SourceFileLoader):\n"
                "                def get_code(self, fullname):\n"
                "                    return compile(_text.replace(_bad, _good, 1), self.path, 'exec')\n"
                "            class _OneModuleFinder:\n"
                "                def find_spec(self, fullname, path, target=None):\n"
                "                    if fullname == _spec.name:\n"
                "                        return importlib.util.spec_from_file_location(fullname, _spec.origin, loader=_FixedLoader(fullname, _spec.origin))\n"
                "            sys.meta_path.insert(0, _OneModuleFinder())\n"
                if _is_persian_layout_target(target_lang) else
                "            _path.write_text(_text.replace(_bad, _good, 1), encoding='utf-8')\n"
                "            print('[aidea_bridge] Applied BabelDOC fallback restore compatibility patch', file=sys.stderr, flush=True)\n"
                "        _cache_dir = _path.parent / '__pycache__'\n"
                "        if _cache_dir.exists():\n"
                "            for _pyc in _cache_dir.glob('il_translator_llm_only*.pyc'):\n"
                "                try:\n"
                "                    _pyc.unlink()\n"
                "                except Exception:\n"
                "                    pass\n"
            )
            + "except Exception as _err:\n"
            "    print(f'[aidea_bridge] BabelDOC fallback compatibility patch skipped: {_err}', file=sys.stderr, flush=True)\n"
        )
    if not rust and _is_persian_layout_target(target_lang):
        # Expose only our shipped helpers, in this child's private import path.
        # Do not install packages or patch files in the user's Python env.
        try:
            for name in ("aidea_persian_backend.py", "aidea_persian_render.py", "aidea_persian_text.py"):
                shutil.copyfile(os.path.join(os.path.dirname(os.path.abspath(__file__)), name), os.path.join(patch_dir, name))
        except Exception:
            shutil.rmtree(patch_dir, ignore_errors=True)
            raise
        patch_code += (
            "\ntry:\n"
            "    from aidea_persian_backend import install as _aidea_install_persian\n"
            "    _aidea_persian_ready = _aidea_install_persian(target_language='fa')\n"
            "except Exception as e:\n"
            "    raise SystemExit(f'AIdea Persian PDF layout initialization failed: {e}')\n"
            "if not _aidea_persian_ready:\n"
            "    raise SystemExit('AIdea Persian PDF layout requires the verified translation environment')\n"
        )
    name = "aidea_pdf_text.py"
    shutil.copyfile(os.path.join(os.path.dirname(__file__), name), os.path.join(patch_dir, name))
    if rust:
        patch_code += (
            "\ntry:\n"
            "    from aidea_pdf_text import install_rust_data_preservation\n"
            "    install_rust_data_preservation()\n"
            "except (ImportError, AttributeError) as e:\n"
            "    raise SystemExit(f'AIdea table protection initialization failed: {e}')\n"
        )
    else:
        patch_code += (
            "\ntry:\n"
            "    from aidea_pdf_text import install_data_paragraph_preservation, install_space_mapping\n"
            "    install_space_mapping()\n"
            "    install_data_paragraph_preservation()\n"
            "except (ImportError, AttributeError) as e:\n"
            "    print(f'[aidea_bridge] PDF space mapping unavailable: {e}', file=sys.stderr, flush=True)\n"
        )
    if not rust and translate_table_text:
        patch_code += (
            "\ntry:\n"
            "    from aidea_pdf_text import install_table_cell_bounds\n"
            "    install_table_cell_bounds()\n"
            "except (ImportError, AttributeError) as e:\n"
            "    print(f'[aidea_bridge] Table cell bounds unavailable: {e}', file=sys.stderr, flush=True)\n"
        )
    if not rust and scan_ocr:
        name = "aidea_scan_ocr.py"
        shutil.copyfile(os.path.join(os.path.dirname(__file__), name), os.path.join(patch_dir, name))
        patch_code += (
            "\ntry:\n"
            "    from aidea_scan_ocr import install_page_overlay\n"
            "    install_page_overlay()\n"
            "except Exception as e:\n"
            "    raise SystemExit(f'AIdea scan OCR layout initialization failed: {e}')\n"
        )
    with open(sitecustomize_path, "w", encoding="utf-8") as f:
        f.write(patch_code)

    env = _ensure_loopback_no_proxy(dict(os.environ))
    # The bridge decodes the child's output as UTF-8; without this a Windows
    # child writes in the ANSI code page.
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUTF8"] = "1"
    existing = env.get("PYTHONPATH", "").strip()
    env["PYTHONPATH"] = (
        patch_dir if not existing else f"{patch_dir}{os.pathsep}{existing}"
    )
    return env, patch_dir


def _log_runtime_package_versions(log_line):
    try:
        import importlib.metadata as metadata
    except Exception:
        metadata = None
    if metadata is None:
        return
    parts = []
    for pkg in ("pdf2zh-next", "babeldoc", "PyMuPDF"):
        try:
            parts.append(f"{pkg}={metadata.version(pkg)}")
        except Exception:
            parts.append(f"{pkg}=unknown")
    log_line("Runtime packages: " + ", ".join(parts))


def write_progress(path, data):
    """Atomic write: write to .tmp then rename."""
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    # On Windows os.replace fails with PermissionError while the plugin's
    # poller has the destination open. Retry briefly; a skipped intermediate
    # update is harmless, but a terminal status must not be lost silently.
    for attempt in range(8):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            if attempt == 7:
                if data.get("status") == "running":
                    return
                raise
            time.sleep(0.05)


def make_progress(status, progress=0, message="", **kwargs):
    d = {"status": status, "progress": progress, "message": message}
    d.update(kwargs)
    return d


PROGRESS_PATTERNS = [
    re.compile(r"(\d+)/(\d+)"),
    re.compile(r"(\d+)%"),
]
RICH_TIMESTAMP_RE = re.compile(
    r"\[\d{1,2}/\d{1,2}/\d{2,4}\s+\d{1,2}:\d{2}:\d{2}\]\s*"
)

TRANSLATION_STATS_RE = re.compile(
    r"Total:\s*(\d+),\s*Successful:\s*(\d+),\s*Fallback:\s*(\d+)",
    re.IGNORECASE,
)


def parse_progress(line):
    # Rich log lines start with dates such as ``[07/21/26 10:08:04]``.
    # Strip that prefix before looking for N/M progress so the date is not
    # misreported as page 7/21. Any real progress later on the line is kept.
    progress_text = RICH_TIMESTAMP_RE.sub("", str(line or ""))

    m = PROGRESS_PATTERNS[0].search(progress_text)
    if m:
        current, total = int(m.group(1)), int(m.group(2))
        if total > 0 and 0 <= current <= total:
            pct = min(round(current / total * 100), 100)
            return current, total, pct

    m = PROGRESS_PATTERNS[1].search(progress_text)
    if m:
        pct = min(int(m.group(1)), 100)
        return None, None, pct

    return None


# pdf2zh-next uses RichHandler: the level is on the first physical line,
# while the exception and its HTTP status often wrap onto subsequent lines.
_ENGINE_LEVEL = re.compile(
    r"^\s*(?:" + RICH_TIMESTAMP_RE.pattern + r")?"
    r"(DEBUG|INFO|WARNING|ERROR|CRITICAL)(?=[:\s]|$)"
)


class _EngineErrors:
    """Count Rich log records once, even when the message wraps across lines."""

    def __init__(self):
        self.count = 0
        self.samples = deque(maxlen=12)
        self.current = None
        self.service_error = None
        self.level_column = None
        self.warning = None
        self.warning_stats = {}

    def feed(self, line):
        level = _ENGINE_LEVEL.match(line)
        if level and line.lstrip().startswith("["):
            self.level_column = level.start(1)
        elif level and self.level_column is not None and level.start(1) > self.level_column:
            # Indented under Rich's message column, not its severity column.
            level = None
        if level:
            self._end_record()
            if level[1] == "WARNING":
                self.warning = line.strip()[:2000]
            elif level[1] == "ERROR":
                self.count += 1
                self.current = _sanitize_log_line(line.strip(), max_len=2000)
                return True
        elif self.warning is not None and line[:1].isspace():
            self.warning = (self.warning + " " + line.strip())[:2000]
        elif self.current is not None:
            if line[:1].isspace() or re.match(r"^[\w.]+(?:Error|Exception):", line):
                # Keep the exception end, not an unbounded echoed paragraph or traceback.
                self.current = (self.current + " " + line.strip()[-2000:])[-2000:]
            else:
                self._end_record()
        else:
            self._end_record()
            self._count_warning(line)  # legacy plain-text warnings
        return False

    def _count_warning(self, message):
        key = _categorize_warning_line(message)
        if key:
            self.warning_stats[key] = self.warning_stats.get(key, 0) + 1

    def _end_record(self):
        if self.warning is not None:
            self._count_warning(self.warning)
            self.warning = None
        if self.current is None:
            return
        # The simple translator quotes the entire source paragraph before the
        # exception. Don't treat a status mentioned by the PDF as an HTTP error.
        message = self.current.rsplit("). Error:", 1)[-1].strip()
        self.samples.append(message)
        # Keep a representative explicit service failure even when later layout
        # errors fill the rolling sample. Retries logged at WARNING never enter it.
        if re.search(r"\b(?:HTTP(?:/\d(?:\.\d)?)?\s+|(?:Error code|Status(?: code)?)\s*[:=]?\s*)(?:401|403|429|502|503|504)\b|"
                     r"(?:Authentication|RateLimit|APIConnection|APITimeout)Error\b|"
                     r"\b(?:urlopen error|connection refused|connection reset by peer)\b",
                     message, re.IGNORECASE):
            self.service_error = message
        self.current = None

    def finish(self):
        self._end_record()
        lines = list(self.samples)
        if self.service_error is not None and self.service_error not in lines:
            lines.insert(0, self.service_error)
        return lines


def _categorize_warning_line(line):
    text = str(line or "")
    lower = text.lower()
    # Rich can split a single word in two. BabelDOC 0.7 prints this
    # deprecation on every run. Keep it in the log, not the quality summary.
    compact = re.sub(r"\s+", "", lower)
    if ("translation_config" in compact
            and "watermarkoutputmodeisdeprecated:itnolongeraddsawatermark" in compact):
        return None
    if "translationresultisthesameasinput" in compact:
        return "sameAsInput"
    if "translationresultistoolongortooshort" in compact:
        return "lengthMismatch"
    if "translationresulteditdistanceistoosmall" in compact:
        return "editDistanceSmall"
    if "fallbacktosimpletranslation" in compact:
        return "fallbackToSimple"
    if "warning" in lower:
        return "other"
    return None


REFERENCE_HEADING_RE = re.compile(
    r"(?i)^\s*(?:\d+[.)]?\s+)?(?:references|bibliography|works\s+cited|参考文献|参考资料|參考文獻|參考資料)[:：]?\s*$"
)
APPENDIX_HEADING_RE = re.compile(
    r"(?i)^\s*(?:appendix(?:es)?\b|appendices\b|supplementary(?:\s+materials?)?\b|附录|附錄|补充材料|補充材料)"
)
CONTROL_CHAR_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b")
PERSON_LINE_RE = re.compile(
    r"^[A-Z][A-Za-z'’.\-]+(?:\s+[A-Z][A-Za-z'’.\-]+){1,4}(?:\s*[\*\u2020\u2021\d]+)?$"
)
ORG_KEYWORD_RE = re.compile(
    r"(university|institute|laboratory|lab|department|school|research|academy|college|google|microsoft|meta|openai|大学|学院|研究所|实验室|研究中心)",
    re.IGNORECASE,
)


PERSON_TOKEN_RE = re.compile(r"^[A-Z][A-Za-z'’.\-]*$")
AUTHOR_MARKER_RE = re.compile(r"[\*\u2020\u2021\d]+$")
AUTHOR_ENTITY_SPLIT_RE = re.compile(r"[;,|/]+")
PERSON_NAME_STOPWORDS = {
    "Abstract",
    "All",
    "And",
    "Attention",
    "Figure",
    "Introduction",
    "Need",
    "Provided",
    "The",
    "You",
}
LICENSE_LINE_RE = re.compile(
    r"(provided\s+proper\s+attribution|grants?\s+permission|journalistic|scholarly\s+works?|reproduce\s+the\s+tables?\s+and\s+figures?)",
    re.IGNORECASE,
)


def _as_bool(value, default=False):
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    if isinstance(value, str):
        v = value.strip().lower()
        if v in ("true", "1", "yes", "y", "on"):
            return True
        if v in ("false", "0", "no", "n", "off"):
            return False
    return default


def _sanitize_text(value, max_len=180):
    text = str(value or "")
    text = CONTROL_CHAR_RE.sub("", text)
    text = text.replace("\u2028", " ").replace("\u2029", " ")
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) > max_len:
        text = text[:max_len].rstrip()
    return text


def _sanitize_log_line(value, max_len=4000):
    text = str(value or "")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = CONTROL_CHAR_RE.sub("", text)
    if len(text) > max_len:
        text = text[-max_len:]
    return text


def _json_debug_status(text):
    raw = str(text or "").strip()
    if not raw:
        return "empty"
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            return f"json_ok:list:{len(parsed)}"
        if isinstance(parsed, dict):
            return f"json_ok:dict:{','.join(list(parsed.keys())[:5])}"
        return f"json_ok:{type(parsed).__name__}"
    except Exception as err:
        return f"json_error:{type(err).__name__}:{err}"


def _dedupe_repeated_json_text(text):
    raw = str(text or "").strip()
    if not raw:
        return raw

    decoder = json.JSONDecoder()
    values = []
    index = 0
    length = len(raw)
    while index < length:
        while index < length and raw[index].isspace():
            index += 1
        if index >= length:
            break
        try:
            value, end = decoder.raw_decode(raw, index)
        except Exception:
            return raw
        values.append(value)
        index = end

    if len(values) <= 1:
        return raw
    first = values[0]
    if all(value == first for value in values[1:]):
        return json.dumps(first, ensure_ascii=False, separators=(",", ":"))
    return json.dumps(values[-1], ensure_ascii=False, separators=(",", ":"))


def _dedupe_repeated_plain_text(text):
    raw = str(text or "").strip()
    if len(raw) < 4:
        return raw

    mid = len(raw) // 2
    start = max(1, mid - 12)
    end = min(len(raw) - 1, mid + 12)
    for split in range(start, end + 1):
        left = raw[:split].rstrip()
        right = raw[split:].lstrip()
        has_boundary_space = (
            (split > 0 and raw[split - 1].isspace())
            or (split < len(raw) and raw[split].isspace())
        )
        if left and left == right and has_boundary_space:
            return left
    return raw


def _dedupe_repeated_response_text(text):
    normalized = _dedupe_repeated_json_text(text)
    if normalized != str(text or "").strip():
        return normalized
    return _dedupe_repeated_plain_text(text)


def _messages_text_for_prompt_detection(messages):
    parts = []
    if isinstance(messages, list):
        for msg in messages:
            if not isinstance(msg, dict):
                continue
            text = _extract_text_from_openai_content(msg.get("content")).strip()
            if text:
                parts.append(text)
    return "\n\n".join(parts)


def _prompt_requests_json_array(messages):
    prompt = _messages_text_for_prompt_detection(messages).lower()
    return (
        "return a json array" in prompt
        or "json array of the same length" in prompt
        or '"layout_label"' in prompt
    )


def _codex_input_mentions_json(messages):
    input_parts = []
    if isinstance(messages, list):
        for msg in messages:
            if not isinstance(msg, dict) or msg.get("role") not in ("user", "assistant"):
                continue
            text = _extract_text_from_openai_content(msg.get("content")).strip()
            if text:
                input_parts.append(text)
    return bool(re.search(r"\bjson\b", "\n\n".join(input_parts), re.IGNORECASE))


def _unique_keep_order(items):
    out = []
    seen = set()
    for item in items:
        key = _sanitize_text(item)
        if not key or key in seen:
            continue
        seen.add(key)
        out.append(key)
    return out


def _is_appendix_letter_heading(head_lines, letter_re):
    """Detect standalone appendix letter headings.

    Matches patterns like:
      A                          (line by itself)
      Factor Expression...       (descriptive title follows)

    Skips common false positives: paper title/author header lines.
    Only matches single uppercase letters A-Z (not "I" which is too ambiguous).
    """
    if not head_lines:
        return False
    # Skip header/footer lines (common in preprints: "Preprint, ,", "Wang et al.")
    content_lines = []
    for line in head_lines:
        stripped = line.strip()
        if not stripped:
            continue
        # Skip obvious header/footer patterns
        if stripped.lower().startswith(("preprint", "accepted", "published")):
            continue
        if "et al" in stripped.lower():
            continue
        content_lines.append(stripped)
        if len(content_lines) >= 3:
            break

    if len(content_lines) < 2:
        return False

    first = content_lines[0]
    second = content_lines[1]
    # First line must be a single uppercase letter (A-Z, skip I)
    if len(first) == 1 and first.isalpha() and first.isupper() and first != "I":
        # Second line should be a descriptive title (starts with uppercase, multi-word)
        if second and second[0].isupper() and len(second.split()) >= 2:
            return True
    return False


def classify_reference_and_appendix_pages(pdf_path, keep_appendix_translated=True):
    """Keep boundary pages containing body text, even when headings are far down."""
    result = {"total_pages": 0, "reference_pages": [], "appendix_pages": [], "mixed_pages": []}
    if fitz is None:
        return result
    try:
        doc = fitz.open(pdf_path)
    except Exception:
        return result

    page_number = re.compile(r"^(?:[-–—]\s*)?\d+(?:\s*[-–—])?$")
    citation = re.compile(
        r"(?i)^(?:\[\s*\d+|\d+[.)]?\s+[A-Z][a-z]+)|"
        r"(?:\b(?:19|20)\d{2}[a-z]?\b|doi:|arxiv:|\bet al\.)"
    )
    other = re.compile(
        r"(?i)^(?:\d+\.?\s+)?(?:conclusions?|discussion|limitations?|acknowledge?ments?|"
        r"author contributions?|funding|data availability|about the authors?|致谢|结论|局限性)[:：]?$"
    )
    section = "body"
    try:
        result["total_pages"] = len(doc)
        for number, page in enumerate(doc, 1):
            try:
                lines = [line.strip() for line in page.get_text("text").splitlines()
                         if line.strip() and not page_number.fullmatch(line.strip())]
            except Exception:
                continue
            if not lines:
                continue
            # A numeric bibliography entry (e.g. "2 Taylor") is not a new section.
            ref = next((i for i, line in enumerate(lines) if REFERENCE_HEADING_RE.match(line)), None)
            appendix = next((i for i, line in enumerate(lines)
                             if len(line) < 100 and APPENDIX_HEADING_RE.match(line)), None)
            if appendix is None and section == "references" and _is_appendix_letter_heading(lines[:6], None):
                appendix = 0
            if ref is not None:
                section = "references"
            if appendix is not None and section in ("references", "appendix") and (ref is None or appendix > ref):
                section = "appendix"
                if appendix > 0:
                    result["mixed_pages"].append(number)
                    continue
            if any(other.fullmatch(line) for line in lines[(ref + 1 if ref is not None else 0):]):
                section = "body"
                continue
            if section == "appendix":
                result["appendix_pages"].append(number)
                if not keep_appendix_translated:
                    result["reference_pages"].append(number)
                continue
            if section != "references":
                continue
            if ref is not None and ref > 0:
                result["mixed_pages"].append(number)
                continue
            if ref == 0 or any(citation.search(line) for line in lines):
                result["reference_pages"].append(number)
    finally:
        doc.close()
    return result


def build_pages_spec(page_numbers):
    pages = sorted(set(int(p) for p in page_numbers if int(p) > 0))
    if not pages:
        return ""
    ranges = []
    start = pages[0]
    prev = pages[0]
    for p in pages[1:]:
        if p == prev + 1:
            prev = p
            continue
        ranges.append((start, prev))
        start = p
        prev = p
    ranges.append((start, prev))
    return ",".join(f"{s}-{e}" if s != e else str(s) for s, e in ranges)


def _looks_like_person_name(line):
    cleaned = _sanitize_text(line, max_len=180)
    if not cleaned or LICENSE_LINE_RE.search(cleaned):
        return False
    if ORG_KEYWORD_RE.search(cleaned):
        return False
    tokens = cleaned.split()
    if len(tokens) < 2 or len(tokens) > 5:
        return False
    normalized = []
    for token in tokens:
        stripped = AUTHOR_MARKER_RE.sub("", token).strip("()[]{}.,:")
        if not stripped:
            continue
        if not PERSON_TOKEN_RE.match(stripped):
            return False
        if stripped in PERSON_NAME_STOPWORDS:
            return False
        normalized.append(stripped)
    return len(normalized) >= 2


def _collect_author_block_terms_from_lines(lines, max_terms=60):
    terms = []
    for raw_line in lines[:140]:
        line = _sanitize_text(raw_line, max_len=180)
        if not line:
            continue
        lower = line.lower()
        if lower.startswith(("abstract", "keywords", "introduction")):
            break
        if len(line) > 140 or LICENSE_LINE_RE.search(line):
            continue
        if "@" in line:
            for m in EMAIL_RE.finditer(line):
                terms.append(m.group(0))
            continue
        if ORG_KEYWORD_RE.search(line) and len(line.split()) <= 8:
            terms.append(line)
            continue
        if AUTHOR_ENTITY_SPLIT_RE.search(line):
            for chunk in AUTHOR_ENTITY_SPLIT_RE.split(line):
                chunk = _sanitize_text(chunk, max_len=120)
                if _looks_like_person_name(chunk):
                    terms.append(chunk)
            continue
        if _looks_like_person_name(line):
            terms.append(line)
        if len(terms) >= max_terms:
            break
    return _unique_keep_order(terms)[:max_terms]


def extract_author_block_terms(pdf_path, max_pages=2, max_terms=60):
    if fitz is None:
        return []
    try:
        doc = fitz.open(pdf_path)
    except Exception:
        return []

    try:
        for page_index in range(min(max_pages, len(doc))):
            text = doc[page_index].get_text("text") or ""
            lines = [line for line in text.splitlines() if _sanitize_text(line)]
            terms = _collect_author_block_terms_from_lines(lines, max_terms=max_terms)
            if terms:
                return terms[:max_terms]
    finally:
        doc.close()

    return []


def build_author_protection_prompt(terms):
    lines = [
        "Translation constraints:",
        "1. Do NOT translate person names, institutional names, email addresses, URLs, DOI/arXiv IDs.",
        "2. You MAY translate surrounding title-page prose, copyright notices, headings, and abstract text.",
        "3. Preserve footnote markers in author metadata (*, †, ‡, superscript numbers).",
    ]
    lines.append(
        "4. Keep only the protected entities below exactly as-is; do not preserve the full surrounding line unless every token is protected."
    )
    protected = _unique_keep_order(terms)
    if protected:
        lines.append("Protected terms (keep exactly as-is):")
        for term in protected[:60]:
            lines.append(f"- {term}")
    return "\n".join(lines)


def _sanitize_multiline_prompt(text):
    raw = str(text or "")
    raw = CONTROL_CHAR_RE.sub("", raw)
    raw = raw.replace("\r\n", "\n").replace("\r", "\n")
    lines = [_sanitize_text(line, max_len=300) for line in raw.split("\n")]
    return "\n".join(line for line in lines if line).strip()


OVERLAY_FONT_CANDIDATES = [
    os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts", "msyh.ttc"),
    os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts", "msyh.ttf"),
    os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts", "simsun.ttc"),
    os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts", "simhei.ttf"),
    "/System/Library/Fonts/PingFang.ttc",
    "/System/Library/Fonts/STHeiti Medium.ttc",
    "/Library/Fonts/Arial Unicode.ttf",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
]
FORMULAISH_TEXT_RE = re.compile(
    r"(?:\bsoftmax\b|\bffn\b|\bsin\b|\bcos\b|[=^_{}\\]|[A-Z]\s*\()",
    re.IGNORECASE,
)
URLISH_RE = re.compile(r"(https?://|www\.|doi:|arxiv:)", re.IGNORECASE)


def _count_ascii_letters(text):
    return sum(ch.isascii() and ch.isalpha() for ch in str(text or ""))


def _count_cjk_chars(text):
    return sum("\u4e00" <= ch <= "\u9fff" for ch in str(text or ""))


def _normalize_overlay_text(text):
    cleaned = _sanitize_log_line(text, max_len=2000)
    cleaned = cleaned.replace("\u00ad", "")
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def _join_overlay_words(words):
    ordered = sorted(words, key=lambda item: item["x0"])
    text = " ".join(item["text"] for item in ordered if item["text"])
    text = re.sub(r"\s+([,.;:!?])", r"\1", text)
    text = re.sub(r"([(<\[])\s+", r"\1", text)
    text = re.sub(r"\s+([)\]>])", r"\1", text)
    return _normalize_overlay_text(text)


def _group_overlay_words_into_lines(words, y_tolerance=20.0):
    items = []
    for word in words or []:
        if len(word) < 5:
            continue
        x0, y0, x1, y1, text = word[:5]
        normalized = _normalize_overlay_text(text)
        if not normalized:
            continue
        items.append({
            "x0": float(x0),
            "y0": float(y0),
            "x1": float(x1),
            "y1": float(y1),
            "text": normalized,
            "cy": (float(y0) + float(y1)) / 2.0,
        })

    items.sort(key=lambda item: (item["cy"], item["x0"]))
    groups = []
    current = None
    for item in items:
        if current is None:
            current = {"cy": item["cy"], "words": [item]}
            continue
        if abs(item["cy"] - current["cy"]) <= y_tolerance:
            current["words"].append(item)
            current["cy"] = sum(w["cy"] for w in current["words"]) / len(current["words"])
            continue
        groups.append(current["words"])
        current = {"cy": item["cy"], "words": [item]}
    if current and current["words"]:
        groups.append(current["words"])

    lines = []
    for group in groups:
        if not group:
            continue
        text = _join_overlay_words(group)
        if not text:
            continue
        xs0 = [item["x0"] for item in group]
        ys0 = [item["y0"] for item in group]
        xs1 = [item["x1"] for item in group]
        ys1 = [item["y1"] for item in group]
        lines.append({
            "text": text,
            "bbox": (
                min(xs0),
                min(ys0),
                max(xs1),
                max(ys1),
            ),
            "wordCount": len(group),
        })
    return lines


def _group_overlay_words_into_regions(words, y_gap_threshold=70.0):
    items = []
    for word in words or []:
        if len(word) < 5:
            continue
        x0, y0, x1, y1, text = word[:5]
        normalized = _normalize_overlay_text(text)
        if not normalized:
            continue
        items.append({
            "x0": float(x0),
            "y0": float(y0),
            "x1": float(x1),
            "y1": float(y1),
            "text": normalized,
        })

    items.sort(key=lambda item: (item["y0"], item["x0"]))
    groups = []
    current = []
    current_bottom = None
    for item in items:
        if not current:
            current = [item]
            current_bottom = item["y1"]
            continue
        if item["y0"] - current_bottom <= y_gap_threshold:
            current.append(item)
            current_bottom = max(current_bottom, item["y1"])
            continue
        groups.append(current)
        current = [item]
        current_bottom = item["y1"]
    if current:
        groups.append(current)

    regions = []
    for group in groups:
        text = _join_overlay_words(group)
        if not text:
            continue
        xs0 = [item["x0"] for item in group]
        ys0 = [item["y0"] for item in group]
        xs1 = [item["x1"] for item in group]
        ys1 = [item["y1"] for item in group]
        regions.append({
            "text": text,
            "bbox": (
                min(xs0),
                min(ys0),
                max(xs1),
                max(ys1),
            ),
            "wordCount": len(group),
        })
    return regions


def _extract_text_block_lines(block):
    out = []
    for line in block.get("lines", []):
        spans = []
        for span in line.get("spans", []):
            text = _normalize_overlay_text(span.get("text"))
            if text:
                spans.append(text)
        if spans:
            out.append(" ".join(spans))
    return out


def _is_title_page_overlay_candidate(text):
    clean = _normalize_overlay_text(text)
    if not clean or "@" in clean or _looks_like_person_name(clean) or ORG_KEYWORD_RE.search(clean):
        return False
    if LICENSE_LINE_RE.search(clean) or "permission to" in clean.lower():
        return True
    return (len(clean) <= 240 and _count_ascii_letters(clean) >= 12 and
            len(clean.split()) >= 3 and _count_cjk_chars(clean) == 0)


def _is_figure_overlay_page_text(text):
    return bool(re.search(r"(?im)^\s*(?:fig(?:ure)?\.?|table)\s+\d+[a-z]?\s*[.:\-–]?", text or ""))


def _should_translate_overlay_line(page_number, text, bbox, reference_pages, candidate_kind=None):
    clean = _normalize_overlay_text(text)
    if not clean:
        return False
    if page_number in set(reference_pages or []):
        return False
    lower = clean.lower()
    if "@" in clean or EMAIL_RE.search(clean) or URLISH_RE.search(lower):
        return False
    if candidate_kind != "figure" and ("<eos>" in lower or "<pad>" in lower):
        return False
    if FORMULAISH_TEXT_RE.search(clean):
        return False
    if candidate_kind == "figure":
        letters = _count_ascii_letters(clean)
        words = re.findall(r"[A-Za-z][A-Za-z'.-]*", clean)
        return letters >= 20 and len(words) >= 5
    if page_number == 1 and _is_title_page_overlay_candidate(clean):
        return True
    letters = _count_ascii_letters(clean)
    cjk = _count_cjk_chars(clean)
    if letters < 12 or letters <= cjk * 2:
        return False
    words = re.findall(r"[A-Za-z][A-Za-z'.-]*", clean)
    if len(words) < 3:
        return False
    if page_number == 1:
        if _looks_like_person_name(clean):
            return False
        if ORG_KEYWORD_RE.search(clean) and not _is_title_page_overlay_candidate(clean):
            return False
        return _is_title_page_overlay_candidate(clean)
    if lower.strip() in {"references", "bibliography"}:
        return False
    return True


def _collect_overlay_candidates_for_page(page, page_number, reference_pages):
    # Only translate self-contained text blocks. Do not join labels across
    # columns, infer captions from token names, or edit a raster diagram.
    if page_number in reference_pages:
        return []
    candidates = []
    blocks = page.get_text("dict", flags=fitz.TEXTFLAGS_DICT & ~fitz.TEXT_PRESERVE_IMAGES)["blocks"]
    for block in blocks:
        if block.get("type") != 0 or any(line.get("dir") != (1, 0) for line in block["lines"]):
            continue
        bbox = block["bbox"]
        text = " ".join(_extract_text_block_lines(block))
        if not text or len(text) > 440 or _count_cjk_chars(text) or not text.isascii():
            continue
        if _is_figure_overlay_page_text(text):
            kind = "figure"
        elif page_number == 1 and LICENSE_LINE_RE.search(text):
            kind = "license"
        elif page_number == 1 and bbox[1] < page.rect.height * 0.30:
            sizes = [s["size"] for line in block["lines"] for s in line["spans"] if s.get("text", "").strip()]
            if not sizes or min(sizes) < 13 or len(block["lines"]) > 4:
                continue
            kind = "title"
        else:
            continue
        if _should_translate_overlay_line(page_number, text, bbox, reference_pages, kind):
            candidates.append({"text": text, "bbox": tuple(bbox), "align": int(kind == "title"), "kind": kind})
    return candidates


def _find_overlay_fontfile(text):
    if text.isascii() or fitz is None:
        return None
    directory = Path.home() / ".cache" / "babeldoc" / "fonts"
    names = ["NotoSans-Regular", "GoNotoKurrent-Regular"]
    if re.search(r"[\u3040-\u30ff]", text):
        names.insert(0, "SourceHanSansJP-Regular")
    if re.search(r"[\uac00-\ud7af]", text):
        names.insert(0, "SourceHanSansKR-Regular")
    names.extend(("SourceHanSansCN-Regular", "SourceHanSansJP-Regular", "SourceHanSansKR-Regular"))
    for path in [*(directory / f"{name}.ttf" for name in names), *OVERLAY_FONT_CANDIDATES]:
        if not path or not os.path.isfile(path):
            continue
        try:
            font = fitz.Font(fontfile=str(path))
            if all(font.has_glyph(ord(c)) for c in set(text) if not c.isspace()):
                return str(path)
        except (RuntimeError, ValueError, OSError):
            continue
    return None


def _build_overlay_textbox_kwargs(translated_text):
    fontfile = _find_overlay_fontfile(translated_text)
    if fontfile:
        return {"fontname": "aidea_overlay_font", "fontfile": fontfile}
    return {"fontname": "helv"}


def _translate_overlay_text(proxy, model_id, source_lang, target_lang, text, cache, candidate_kind=None):
    cache_key = (source_lang, target_lang, candidate_kind or "", text)
    if cache_key in cache:
        return cache[cache_key]
    if proxy is None or not model_id:
        cache[cache_key] = ""
        return ""
    prompt = (
        f"Translate the following {source_lang} text into {target_lang}. "
        "Return only the translated text. Preserve tags such as <EOS> and <pad>, "
        "and keep emails, URLs, DOI/arXiv identifiers unchanged."
    )
    if candidate_kind == "title":
        prompt = (
            f"Translate the following academic paper title from {source_lang} into {target_lang}. "
            f"Do not keep the {source_lang} title. Return only the translated title in {target_lang}."
        )
    elif candidate_kind == "figure":
        prompt = (
            f"Translate the following figure text from {source_lang} into {target_lang}. "
            f"Return only the translated sentence in natural {target_lang}."
        )
    translated = proxy.handle_chat_completion({
        "model": model_id,
        "messages": [
            {"role": "system", "content": "You are a precise PDF text translation engine."},
            {"role": "user", "content": f"{prompt}\n\n{text}"},
        ],
        "max_tokens": max(96, min(512, len(text) * 4)),
        "stream": False,
    })
    translated = _normalize_overlay_text(translated)
    if translated == text:
        translated = ""
    cache[cache_key] = translated
    return translated


def _paint_overlay_translation(page, bbox, translated_text, align=0):
    if not translated_text:
        return False
    import unicodedata
    if any(unicodedata.bidirectional(c) in ("AL", "R", "AN") for c in translated_text):
        return False  # Do not paint RTL without shaping / a correct extraction map.
    if next(page.annots(types=(fitz.PDF_ANNOT_REDACT,)), None) is not None:
        return False  # Never apply somebody else's pending redactions.
    target = fitz.Rect(bbox)
    if any(target.intersects(link["from"]) for link in page.get_links()):
        return False
    if any(target.intersects(fitz.Rect(image["bbox"])) for image in page.get_image_info()):
        return False
    for word in page.get_text("words"):
        word_rect = fitz.Rect(word[:4])
        if word_rect.intersects(target) and (word_rect & target).get_area() < word_rect.get_area() * 0.85:
            return False
    rect = fitz.Rect(bbox)
    rect.x0 -= 2
    rect.x1 += 2
    rect.y0 -= 1
    rect.y1 += 1
    font_kwargs = _build_overlay_textbox_kwargs(translated_text)
    if not translated_text.isascii() and "fontfile" not in font_kwargs:
        return False
    if font_kwargs.get("fontfile"):
        # Separate resources if a page uses more than one script.
        import hashlib
        font_kwargs["fontname"] += hashlib.sha256(font_kwargs["fontfile"].encode()).hexdigest()[:10]
    # Check both fit and actual extractable glyphs before touching the page.
    fit_fontsize = None
    with fitz.open() as probe_doc:
        probe_page = probe_doc.new_page(
            width=max(rect.x1 + 10, 100),
            height=max(rect.y1 + 10, 100),
        )
        fontsize = min(max(rect.height * 0.45, 8.5), 16)
        while fontsize >= 6.0:
            result = probe_page.insert_textbox(
                rect,
                translated_text,
                fontsize=fontsize,
                color=(0, 0, 0),
                align=align,
                lineheight=1.0,
                **font_kwargs,
            )
            if result >= 0:
                def compact(s):
                    return "".join(unicodedata.normalize("NFKC", s).split())
                if compact(probe_page.get_text()) != compact(translated_text):
                    return False
                fit_fontsize = fontsize
                break
            fontsize -= 0.5
    if fit_fontsize is None:
        return False
    page.add_redact_annot(target, fill=False, cross_out=False)
    page.apply_redactions(images=0, graphics=0)
    result = page.insert_textbox(
        rect,
        translated_text,
        fontsize=fit_fontsize,
        color=(0, 0, 0),
        align=align,
        lineheight=1.0,
        overlay=True,
        **font_kwargs,
    )
    if result < 0:
        raise ValueError("Overlay did not fit. Keeping the previous PDF.")
    return True


def _collect_output_files(output_dir, pdf_path, baseline=None):
    if not os.path.isdir(output_dir):
        return []
    source_stem = os.path.splitext(os.path.basename(pdf_path))[0]
    out = []
    for fn in sorted(os.listdir(output_dir)):
        lower = fn.lower()
        if not lower.endswith(".pdf"):
            continue
        if "mono" not in lower and "dual" not in lower:
            continue
        if source_stem and not fn.startswith(source_stem):
            continue
        if baseline is not None:
            try:
                stat = os.stat(os.path.join(output_dir, fn))
                signature = (int(stat.st_size), int(stat.st_mtime_ns))
            except OSError:
                continue
            if baseline.get(fn) == signature:
                continue
        out.append(fn)
    return out


def _snapshot_output_files(output_dir, pdf_path):
    snapshot = {}
    for fn in _collect_output_files(output_dir, pdf_path):
        try:
            stat = os.stat(os.path.join(output_dir, fn))
            snapshot[fn] = (int(stat.st_size), int(stat.st_mtime_ns))
        except OSError:
            continue
    return snapshot


def _extract_engine_error_summary(lines):
    text = " ".join(_sanitize_log_line(line, max_len=1000) for line in lines)
    compact = re.sub(r"\s+", " ", text).strip()
    if not compact:
        return ""

    status_match = re.search(
        r"(?:\bHTTP\s+|\bError\s+code:\s*)(\d{3})\b",
        compact,
        re.IGNORECASE,
    )
    initialization_failed = bool(
        re.search(r"(?:subprocess|engine)\s+initialization\s+error", compact, re.IGNORECASE)
    )
    if status_match:
        status_code = status_match.group(1)
        if initialization_failed:
            return f"translation engine initialization failed (HTTP {status_code})"
        return f"translation service returned HTTP {status_code}"
    if initialization_failed:
        return "translation engine initialization failed"
    return ""


def _make_no_output_error_progress(last_pct, tail_lines, log_file):
    summary = _extract_engine_error_summary(tail_lines)
    message = "Translation failed: no translated PDF was generated"
    if summary:
        message = f"{message} ({summary})"
    detail = "\n".join(
        _sanitize_log_line(line, max_len=500) for line in tail_lines
    ).strip()
    return make_progress(
        "error",
        last_pct,
        message,
        error="no_output_generated",
        errorDetail=detail,
        logFile=log_file,
        stage="error",
    )


def _postprocess_mono_pdf(
    pdf_file,
    proxy,
    model_id,
    source_lang,
    target_lang,
    reference_pages,
    log_line,
):
    # This legacy residual-text overlay paints LTR and cannot supply the RTL
    # selection map. Never overlay it on top of the corrected Persian page.
    if (str(source_lang).split("-")[0].lower() not in ("auto", "en") or
            str(target_lang).split("-")[0].lower() in ("en", "ar", "fa", "he", "ur")
            or fitz is None or proxy is None or not model_id):
        return 0
    doc = fitz.open(pdf_file)
    translation_cache = {}
    changed = 0
    try:
        for page_index, page in enumerate(doc):
            page_number = page_index + 1
            candidates = _collect_overlay_candidates_for_page(
                page,
                page_number,
                reference_pages,
            )
            for candidate in candidates:
                translated = _translate_overlay_text(
                    proxy,
                    model_id,
                    source_lang,
                    target_lang,
                    candidate["text"],
                    translation_cache,
                    candidate.get("kind"),
                )
                if not translated or translated.strip() == candidate["text"].strip():
                    continue
                if _paint_overlay_translation(
                    page,
                    candidate["bbox"],
                    translated,
                    align=candidate.get("align", 0),
                ):
                    changed += 1
                    log_line(f"Overlay translated page {page_number}.")
                else:
                    log_line(f"Overlay skipped on page {page_number}: glyphs or layout could not be verified.")
        if changed <= 0:
            return 0
        tmp_pdf = pdf_file + ".overlay.tmp"
        doc.save(tmp_pdf, garbage=3, deflate=True)
    finally:
        doc.close()
    if changed > 0:
        os.replace(tmp_pdf, pdf_file)
    return changed


def _rewrite_translation_custom_prompt(config_file, prompt, *, append=False):
    with open(config_file, "r", encoding="utf-8") as f:
        toml = f.read()

    prompt_pattern = r'(?ms)^custom_system_prompt\s*=\s*("(?:[^"\\]|\\.)*")\s*$\n?'
    current = re.search(prompt_pattern, toml)
    if append and current:
        prompt = "\n".join((json.loads(current[1]), prompt))
    prompt_literal = json.dumps(_sanitize_multiline_prompt(prompt), ensure_ascii=False)
    target_line = f"custom_system_prompt = {prompt_literal}"
    # Remove any pre-existing custom_system_prompt line/block first.
    # This also heals malformed multi-line prompt strings from previous runs.
    cleaned = re.sub(
        prompt_pattern,
        "",
        toml,
    )

    # Insert after [translation].
    if "[translation]" in cleaned:
        replaced = cleaned.replace("[translation]\n", f"[translation]\n{target_line}\n", 1)
    else:
        replaced = cleaned + f"\n[translation]\n{target_line}\n"

    with open(config_file, "w", encoding="utf-8") as f:
        f.write(replaced)


def _extract_text_from_openai_content(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = []
        for item in content:
            if not isinstance(item, dict):
                continue
            if item.get("type") == "text" and isinstance(item.get("text"), str):
                parts.append(item["text"])
        return "\n".join(parts)
    return ""


def _http_post_json(url, payload, headers, timeout=180):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read()
            return body.decode("utf-8", errors="replace")
    except urllib.error.HTTPError as err:
        body = err.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {err.code} from {url}: {body}") from err


_RETRYABLE_HTTP_STATUS_CODES = {408, 409, 425, 429, 500, 502, 503, 504}
_RETRYABLE_ERROR_MESSAGE_FRAGMENTS = (
    "unexpected_eof_while_reading",
    "eof occurred in violation of protocol",
    "remote end closed connection without response",
    "connection reset by peer",
    "connection aborted",
    "temporarily unavailable",
    "tlsv1 alert",
    "sslv3 alert",
    "timed out",
    "timeout",
)


def _extract_http_status_code(exc):
    if isinstance(exc, urllib.error.HTTPError):
        return int(exc.code)
    if not isinstance(exc, RuntimeError):
        return None
    match = re.search(r"\bHTTP\s+(\d{3})\b", str(exc))
    if not match:
        return None
    try:
        return int(match.group(1))
    except Exception:
        return None


def _is_retryable_transport_error(exc):
    status_code = _extract_http_status_code(exc)
    if status_code in _RETRYABLE_HTTP_STATUS_CODES:
        return True
    message = str(exc).lower()
    return any(fragment in message for fragment in _RETRYABLE_ERROR_MESSAGE_FRAGMENTS)


def _is_api_reasoning_rejection(exc, wire):
    if wire not in ("reasoning_effort", "reasoning", "verbosity") or _extract_http_status_code(exc) not in (400, 422):
        return False
    message = str(exc).lower()
    parameter_matches = False
    try:
        parsed = json.loads(message[message.index("{"):])
        err = parsed.get("error", parsed)
        if err.get("param"):
            parameter_matches = err["param"] == wire or (wire == "reasoning" and err["param"] == "reasoning.effort")
            if not parameter_matches:
                return False
        message = err.get("message", message)
    except (ValueError, TypeError, AttributeError):
        pass
    if not parameter_matches and re.search(r"temperature|max_tokens|max_completion_tokens|max_output_tokens", message):
        return False
    return bool((parameter_matches or re.search(r"\b" + re.escape(wire) + r"\b", message)) and re.search(
        r"unsupported|not supported|not allowed|unknown|unrecognized|invalid|allowed values|must be|extra (?:inputs|fields).*not permitted", message))


def _is_codex_reasoning_rejection(exc):
    status_code = _extract_http_status_code(exc)
    if status_code not in (400, 422):
        return False
    message = str(exc).lower()
    return "reasoning" in message or "effort" in message


def _http_post_json_with_retry(
    url,
    payload,
    headers,
    timeout=180,
    max_attempts=4,
    base_delay_sec=1.0,
):
    attempt = 1
    while True:
        try:
            return _http_post_json(url, payload, headers, timeout=timeout)
        except Exception as exc:
            if attempt >= max_attempts or not _is_retryable_transport_error(exc):
                raise
            wait_sec = min(base_delay_sec * (2 ** (attempt - 1)), 6.0)
            wait_sec += random.uniform(0.0, 0.25)
            status_code = _extract_http_status_code(exc)
            error_category = (
                f"http_{status_code}"
                if status_code is not None
                else type(exc).__name__.lower()
            )
            print(
                f"[AIdea] transient upstream error; retrying "
                f"{attempt}/{max_attempts - 1} in {wait_sec:.2f}s "
                f"category={error_category}",
                file=sys.stderr,
            )
            time.sleep(wait_sec)
            attempt += 1


_BENIGN_PDF2ZH_CLEANUP_TRACE_FRAGMENTS = (
    "ERROR:asyncio:Task exception",
    "was never retrieved",
    "future: <Task finished",
    "name='Task-",
    "coro=<<async_generator_athrow",
    "exception=SubprocessCrashError",
    "Traceback (most recent call last):",
    "GeneratorExit",
    "During handling of the above exception",
    "Translation subprocess crashed with exit code -15",
    "exit code: -15",
    "high_level.py\", line",
)


def _is_benign_pdf2zh_cleanup_trace_line(line):
    text = str(line or "")
    return any(fragment in text for fragment in _BENIGN_PDF2ZH_CLEANUP_TRACE_FRAGMENTS)


def _build_codex_instructions(messages):
    system_parts = []
    for msg in messages:
        if not isinstance(msg, dict):
            continue
        if msg.get("role") != "system":
            continue
        text = _extract_text_from_openai_content(msg.get("content"))
        if text.strip():
            system_parts.append(text.strip())
    if system_parts:
        return "\n\n".join(system_parts)
    return "You are a helpful AI assistant."


def _build_codex_input(messages):
    out = []
    for msg in messages:
        if not isinstance(msg, dict):
            continue
        role = msg.get("role")
        if role not in ("user", "assistant"):
            continue
        text = _extract_text_from_openai_content(msg.get("content")).strip()
        if not text:
            continue
        if role == "assistant":
            out.append({
                "type": "message",
                "role": "assistant",
                "content": [{"type": "output_text", "text": text}],
            })
        else:
            out.append({
                "type": "message",
                "role": "user",
                "content": [{"type": "input_text", "text": text}],
            })
    if not out:
        out.append({
            "type": "message",
            "role": "user",
            "content": [{"type": "input_text", "text": "Translate this text."}],
        })
    return out


CODEX_OAUTH_USER_AGENT = "codex_cli_rs/0.0.0 (AIdea)"


def _extract_codex_account_id(access_token):
    try:
        encoded_payload = str(access_token or "").split(".")[1]
        encoded_payload += "=" * (-len(encoded_payload) % 4)
        payload = base64.urlsafe_b64decode(encoded_payload.encode("ascii"))
        claims = json.loads(payload.decode("utf-8"))
        auth_claims = claims.get("https://api.openai.com/auth")
        if not isinstance(auth_claims, dict):
            return ""
        return str(auth_claims.get("chatgpt_account_id") or "").strip()
    except Exception:
        return ""


def _build_codex_oauth_headers(access_token, account_id=""):
    headers = {
        "Authorization": f"Bearer {access_token}",
        "User-Agent": CODEX_OAUTH_USER_AGENT,
        "originator": "codex_cli_rs",
    }
    resolved_account_id = str(account_id or "").strip()
    if not resolved_account_id:
        resolved_account_id = _extract_codex_account_id(access_token)
    if resolved_account_id:
        headers["ChatGPT-Account-ID"] = resolved_account_id
    return headers


def _extract_codex_output_text(data):
    def normalize_image_mime_type(value):
        raw = str(value or "").strip().lower()
        if not raw:
            return "image/png"
        if raw.startswith("image/"):
            return raw
        if raw == "jpg":
            return "image/jpeg"
        if raw in ("png", "jpeg", "webp", "gif"):
            return f"image/{raw}"
        return "image/png"

    def image_markdown(part, index):
        if not isinstance(part, dict):
            return ""
        part_type = str(part.get("type", ""))
        if (
            "image" not in part_type
            and part_type != "image_generation_call"
            and "image_url" not in part
        ):
            return ""
        alt = (
            f"Generated image {index}"
            if part_type == "image_generation_call"
            else f"Image {index}"
        )
        image_url = part.get("image_url")
        if isinstance(image_url, dict):
            image_url = image_url.get("url")
        if not isinstance(image_url, str):
            image_url = part.get("url")
        if isinstance(image_url, str) and image_url.strip():
            return f"![{alt}]({image_url.strip()})"

        base64_data = part.get("result")
        if not isinstance(base64_data, str):
            base64_data = part.get("b64_json")
        if not isinstance(base64_data, str):
            base64_data = part.get("data")
        if not isinstance(base64_data, str) or not base64_data.strip():
            return ""
        base64_data = base64_data.strip()
        if base64_data.startswith("data:image/"):
            return f"![{alt}]({base64_data})"
        mime_type = normalize_image_mime_type(
            part.get("mime_type")
            or part.get("media_type")
            or part.get("output_format")
            or part.get("format")
        )
        return f"![{alt}](data:{mime_type};base64,{base64_data})"

    if isinstance(data, dict):
        direct = data.get("output_text")
        chunks = []
        has_output_content_text = False
        image_index = 1

        response = data.get("response")
        if isinstance(response, dict):
            rt = response.get("output_text")
            if isinstance(rt, str) and rt.strip():
                direct = rt

        output = data.get("output")
        if isinstance(output, list):
            for item in output:
                if not isinstance(item, dict):
                    continue
                image = image_markdown(item, image_index)
                if image:
                    chunks.append(image)
                    image_index += 1
                content = item.get("content")
                if not isinstance(content, list):
                    continue
                for part in content:
                    if not isinstance(part, dict):
                        continue
                    part_type = str(part.get("type", ""))
                    text = part.get("text")
                    if part_type in ("output_text", "text") and isinstance(text, str):
                        chunks.append(text)
                        has_output_content_text = True
                        continue
                    image = image_markdown(part, image_index)
                    if image:
                        chunks.append(image)
                        image_index += 1
        if isinstance(direct, str) and direct.strip() and not has_output_content_text:
            chunks.insert(0, direct)
        if chunks:
            return "\n\n".join(chunks)
    return ""


def _extract_codex_output_text_from_sse(raw):
    out = []
    completed_text = ""
    text_delta_seen = False
    emitted_images = set()

    def emit_image(part):
        if not isinstance(part, dict):
            return
        payload = {"output": [part]}
        markdown = _extract_codex_output_text(payload).strip()
        if not markdown or markdown in emitted_images:
            return
        emitted_images.add(markdown)
        out.append(("\n\n" if out else "") + markdown)

    for line in raw.splitlines():
        trimmed = line.strip()
        if not trimmed.startswith("data:"):
            continue
        payload = trimmed[5:].strip()
        if not payload or payload == "[DONE]":
            continue
        try:
            event = json.loads(payload)
        except Exception:
            continue

        if (
            isinstance(event, dict)
            and event.get("type") == "response.output_text.delta"
            and isinstance(event.get("delta"), str)
        ):
            text_delta_seen = True
            out.append(event["delta"])
            continue

        if (
            isinstance(event, dict)
            and event.get("type") == "response.completed"
            and isinstance(event.get("response"), dict)
            and isinstance(event["response"].get("output_text"), str)
        ):
            completed_text = event["response"]["output_text"]

        if (
            isinstance(event, dict)
            and event.get("type") in ("response.output_item.done", "response.completed")
        ):
            item = event.get("item")
            if isinstance(item, dict):
                emit_image(item)
                content = item.get("content")
                if isinstance(content, list):
                    for part in content:
                        emit_image(part)
            response = event.get("response")
            outputs = response.get("output") if isinstance(response, dict) else None
            if isinstance(outputs, list):
                for output in outputs:
                    emit_image(output)
                    content = output.get("content") if isinstance(output, dict) else None
                    if isinstance(content, list):
                        for part in content:
                            emit_image(part)

    joined = "".join(out).strip()
    completed = completed_text.strip()
    if joined and completed and not text_delta_seen:
        # Responses SSE can expose the same text twice: once on the completed
        # response object and once on the completed output item. Returning both
        # produces two JSON documents concatenated together, which BabelDOC
        # rejects as "Extra data" and then falls back to lower quality paths.
        normalized_joined = _dedupe_repeated_response_text(joined)
        normalized_completed = _dedupe_repeated_response_text(completed)
        if normalized_joined == normalized_completed:
            return normalized_completed
        if normalized_joined in normalized_completed:
            return normalized_completed
        if normalized_completed in normalized_joined:
            return normalized_joined
        return normalized_joined
    if joined:
        return _dedupe_repeated_response_text(joined)
    return _dedupe_repeated_response_text(completed)


def _generate_prompt_id():
    suffix = "".join(f"{random.randint(0, 255):02x}" for _ in range(8))
    return f"aidea-{int(time.time())}-{suffix}"


COPILOT_EDITOR_VERSION = "vscode/1.96.2"
COPILOT_USER_AGENT = "GitHubCopilotChat/0.26.7"
COPILOT_DEFAULT_API_BASE = "https://api.individual.githubcopilot.com"


def _build_copilot_ide_headers():
    return {
        "Editor-Version": COPILOT_EDITOR_VERSION,
        "User-Agent": COPILOT_USER_AGENT,
    }


def _build_copilot_dynamic_headers():
    headers = dict(_build_copilot_ide_headers())
    headers["Copilot-Integration-Id"] = "vscode-chat"
    headers["Openai-Intent"] = "conversation-edits"
    return headers


def _derive_copilot_api_base_url(token):
    token_text = str(token or "").strip()
    match = re.search(r"(?:^|;)\s*proxy-ep=([^;\s]+)", token_text, re.IGNORECASE)
    proxy_ep = match.group(1).strip() if match else ""
    if not proxy_ep:
        return COPILOT_DEFAULT_API_BASE
    host = re.sub(r"^https?://", "", proxy_ep, flags=re.IGNORECASE)
    host = re.sub(r"^proxy\.", "api.", host, flags=re.IGNORECASE)
    return f"https://{host}" if host else COPILOT_DEFAULT_API_BASE


def _normalize_copilot_supported_endpoints(values):
    if not isinstance(values, list):
        return []
    normalized = []
    for value in values:
        text = str(value or "").strip().lower()
        if text:
            normalized.append(text)
    return normalized


def _is_copilot_claude_model(model):
    return str(model or "").strip().lower().startswith("claude-")


def _resolve_copilot_transport_kind(model, supported_endpoints=None):
    if _is_copilot_claude_model(model):
        return "anthropic-messages"

    supported = set(_normalize_copilot_supported_endpoints(supported_endpoints))
    if "/responses" in supported:
        return "responses"
    if "/chat/completions" in supported:
        return "chat-completions"

    normalized = str(model or "").strip().lower()
    if (
        normalized.startswith("gemini-")
        or normalized.startswith("grok-")
        or normalized.startswith("gpt-4")
        or normalized.startswith("gpt-3.5")
    ):
        return "chat-completions"

    return "responses"


def _build_copilot_instructions(messages):
    parts = []
    for msg in messages:
        if not isinstance(msg, dict):
            continue
        if str(msg.get("role", "")).strip().lower() != "system":
            continue
        text = _extract_text_from_openai_content(msg.get("content")).strip()
        if text:
            parts.append(text)
    if parts:
        return "\n\n".join(parts)
    return ""


def _build_copilot_responses_input(messages):
    items = []
    for msg in messages:
        if not isinstance(msg, dict):
            continue
        role = str(msg.get("role", "")).strip().lower()
        if role not in ("user", "assistant"):
            continue
        text = _extract_text_from_openai_content(msg.get("content")).strip()
        if not text:
            continue
        content_type = "output_text" if role == "assistant" else "input_text"
        items.append({
            "role": role,
            "content": [{"type": content_type, "text": text}],
        })
    if not items:
        items.append({
            "role": "user",
            "content": [{"type": "input_text", "text": "Translate this text."}],
        })
    return items


def _build_copilot_anthropic_messages(messages):
    anthropic_messages = []
    for msg in messages:
        if not isinstance(msg, dict):
            continue
        role = str(msg.get("role", "")).strip().lower()
        if role == "system":
            continue
        if role not in ("user", "assistant"):
            role = "user"
        text = _extract_text_from_openai_content(msg.get("content")).strip()
        if not text:
            continue
        last = anthropic_messages[-1] if anthropic_messages else None
        if last and last.get("role") == role:
            last["content"] += f"\n{text}"
        else:
            anthropic_messages.append({"role": role, "content": text})
    if not anthropic_messages:
        anthropic_messages.append({"role": "user", "content": "Translate this text."})
    return anthropic_messages


def _extract_openai_chat_text(data):
    if not isinstance(data, dict):
        return ""
    choices = data.get("choices")
    if not isinstance(choices, list):
        return ""
    for choice in choices:
        if not isinstance(choice, dict):
            continue
        message = choice.get("message")
        if not isinstance(message, dict):
            continue
        content = message.get("content")
        if isinstance(content, str) and content.strip():
            return content
        if isinstance(content, list):
            parts = []
            for part in content:
                if not isinstance(part, dict):
                    continue
                text = part.get("text")
                if isinstance(text, str):
                    parts.append(text)
            if parts:
                return "\n".join(parts)
    return ""


_MODEL_REASONING_TAG_NAMES = ("think", "thought")


def _normalize_model_output(text):
    raw = (
        text
        if isinstance(text, str)
        else str(text)
        if isinstance(text, (int, float, bool))
        else ""
    )
    first_non_whitespace = next(
        (index for index, char in enumerate(raw) if not char.isspace()),
        -1,
    )
    if first_non_whitespace < 0:
        return {
            "text": "",
            "filtered_reasoning_chars": 0,
            "warnings": [],
        }

    lower = raw.lower()
    active_tag = None
    open_length = 0
    for tag_name in _MODEL_REASONING_TAG_NAMES:
        open_tag = f"<{tag_name}>"
        if lower.startswith(open_tag, first_non_whitespace):
            active_tag = tag_name
            open_length = len(open_tag)
            break
    if active_tag is None:
        return {
            "text": raw,
            "filtered_reasoning_chars": 0,
            "warnings": [],
        }

    filtered = first_non_whitespace + open_length
    cursor = first_non_whitespace + open_length
    visible_parts = []
    warnings = []
    while True:
        close_tag = f"</{active_tag}>"
        close_index = lower.find(close_tag, cursor)
        if close_index < 0:
            filtered += len(raw) - cursor
            warnings.append("unclosed-reasoning-tag")
            break
        filtered += close_index - cursor + len(close_tag)
        cursor = close_index + len(close_tag)

        next_open = None
        for tag_name in _MODEL_REASONING_TAG_NAMES:
            open_tag = f"<{tag_name}>"
            open_index = lower.find(open_tag, cursor)
            if open_index >= 0 and (
                next_open is None or open_index < next_open[0]
            ):
                next_open = (open_index, tag_name, len(open_tag))
        if next_open is None:
            visible_parts.append(raw[cursor:])
            break
        visible_parts.append(raw[cursor:next_open[0]])
        filtered += next_open[2]
        cursor = next_open[0] + next_open[2]
        active_tag = next_open[1]

    visible = "".join(visible_parts)
    if not visible and filtered > 0:
        warnings.append("reasoning-only")
    return {
        "text": visible,
        "filtered_reasoning_chars": filtered,
        "warnings": list(dict.fromkeys(warnings)),
    }


def _is_official_minimax_reasoning_model(base_url, model):
    try:
        parsed = urllib.parse.urlparse(str(base_url or ""))
    except Exception:
        return False
    if str(parsed.hostname or "").lower() not in (
        "api.minimaxi.com",
        "api.minimax.io",
    ):
        return False
    return bool(
        re.match(
            r"^minimax-m(?:2(?:\.\d+)?|3)(?:[-_.]|$)",
            str(model or "").strip(),
            re.IGNORECASE,
        )
    )


def _is_minimax_reasoning_split_rejection(exc):
    return (
        _extract_http_status_code(exc) in (400, 422)
        and "reasoning_split" in str(exc).lower()
    )


def _extract_anthropic_text(data):
    if not isinstance(data, dict):
        return ""
    content = data.get("content")
    if not isinstance(content, list):
        return ""
    parts = []
    for part in content:
        if not isinstance(part, dict):
            continue
        if str(part.get("type", "")).strip().lower() == "text":
            text = part.get("text")
            if isinstance(text, str):
                parts.append(text)
    return "\n".join(parts).strip()


def _coerce_max_output_tokens(value, default_value):
    if isinstance(value, (int, float)):
        return max(16, int(value))
    return default_value


def _to_openai_completion_text_response(model, text):
    return {
        "id": f"chatcmpl-{uuid.uuid4().hex}",
        "object": "chat.completion",
        "created": int(time.time()),
        "model": model,
        "choices": [
            {
                "index": 0,
                "message": {"role": "assistant", "content": text},
                "finish_reason": "stop",
            }
        ],
    }


def _to_openai_completion_stream_chunks(model, text):
    cid = f"chatcmpl-{uuid.uuid4().hex}"
    created = int(time.time())
    first = {
        "id": cid,
        "object": "chat.completion.chunk",
        "created": created,
        "model": model,
        "choices": [
            {
                "index": 0,
                "delta": {"role": "assistant", "content": text},
                "finish_reason": None,
            }
        ],
    }
    done = {
        "id": cid,
        "object": "chat.completion.chunk",
        "created": created,
        "model": model,
        "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}],
    }
    return [first, done]



_TOKEN_FIELDS = ("max_tokens", "max_completion_tokens")
_token_parameter_cache = OrderedDict()
_token_parameter_lock = threading.Lock()


class TokenBudgetConflict(ValueError):
    """A local request error, safe to return without any provider data."""


def _token_budget(payload):
    a, b = payload.get("max_tokens"), payload.get("max_completion_tokens")
    if a is not None and b is not None and a != b:
        raise TokenBudgetConflict("Conflicting max_tokens and max_completion_tokens budgets")
    value = a if a is not None else b
    if (isinstance(value, (int, float)) and not isinstance(value, bool)
            and float("-inf") < value < float("inf")):
        return value
    return None


def _replacement_token_field(status, body, current):
    if status not in (400, 422):
        return None
    message = body
    try:
        parsed = json.loads(body[body.index("{"):])
        error = parsed.get("error", parsed)
        if error.get("param") and error["param"] != current:
            return None
        if isinstance(error.get("message"), str):
            message = error["message"]
    except (ValueError, TypeError, AttributeError):
        pass
    other = next(field for field in _TOKEN_FIELDS if field != current)
    text = message.lower()
    quoted = rf"['\"`]?{current}['\"`]?"
    rejected = re.search(
        rf"(?:unsupported|unknown|unrecognized|not supported|not allowed)"
        rf"(?:\s+(?:parameter|argument|field))?\s*:?\s*{quoted}\b|"
        rf"{quoted}\s+(?:parameter\s+)?(?:is\s+)?"
        rf"(?:not supported|unsupported|not allowed|unknown)", text,
    )
    requested = re.search(
        rf"(?:use|replace\s+(?:it\s+)?with|instead\s+use)\s+['\"`]?{other}\b",
        text,
    )
    return other if rejected and requested else None


class _TokenParameterPolicy:
    """One policy per logical request; only successful explicit corrections are cached."""

    def __init__(self, provider, url, model):
        parsed = urllib.parse.urlparse(url)
        self.enabled = bool(re.search(r"/chat/completions/?$", parsed.path))
        self.key = (provider, url, model)
        name = model.strip().lower()
        gpt = re.match(r"^gpt-(\d+)(?:[.\-]|$)", name)
        modern = (gpt and int(gpt[1]) >= 5) or re.match(r"^o\d+(?:[.\-]|$)", name)
        default = (
            "max_completion_tokens"
            if parsed.hostname == "api.openai.com" or modern else "max_tokens"
        )
        with _token_parameter_lock:
            self.field = _token_parameter_cache.get(self.key, default)
        self.corrected = False

    def apply(self, payload):
        if not self.enabled:
            return payload
        value = _token_budget(payload)
        if value is None:
            return payload
        result = {key: value for key, value in payload.items() if key not in _TOKEN_FIELDS}
        result[self.field] = value
        return result

    def recover(self, error, payload):
        if not self.enabled or _token_budget(payload) is None:
            return False
        message = str(error)
        status = re.search(r"^(\d{3})\b|\bHTTP\s+(\d{3})\b", message, re.I)
        replacement = _replacement_token_field(
            int(status.group(1) or status.group(2)) if status else None,
            message, self.field,
        )
        if not replacement:
            return False
        with _token_parameter_lock:
            _token_parameter_cache.pop(self.key, None)
        if self.corrected:
            return False
        self.field, self.corrected = replacement, True
        return True

    def accept(self):
        if self.corrected:
            with _token_parameter_lock:
                _token_parameter_cache.pop(self.key, None)
                _token_parameter_cache[self.key] = self.field
                if len(_token_parameter_cache) > 256:
                    _token_parameter_cache.popitem(last=False)


class OAuthCompatProxyServer:
    """Temporary local OpenAI-compatible adapter for OAuth and proxied API providers."""

    CODEX_URL = "https://chatgpt.com/backend-api/codex/responses"

    def __init__(self, proxy_cfg, debug_log=None, debug_enabled=False, auth_token=None,
                 *, workers=1, cache=None):
        self._slots = threading.BoundedSemaphore(max(1, int(workers)))
        self._cache = cache
        self._incomplete = None
        # When set, every request must present this bearer token. The proxy
        # spends the user's credentials, so other local processes must not
        # be able to use it just by finding the port.
        self.auth_token = auth_token
        self.proxy_cfg = proxy_cfg or {}
        self.httpd = None
        self.thread = None
        self.port = None
        self.debug_log = debug_log
        self.debug_enabled = bool(debug_enabled)
        self._debug_lock = threading.Lock()
        self._debug_call_count = 0
        self._debug_json_error_count = 0
        self._debug_json_dedupe_count = 0
        self._debug_plain_dedupe_count = 0
        self._state_lock = threading.Lock()
        self._unsupported_minimax_reasoning_split = set()
        self._codex_reasoning_rejected = False
        self._api_reasoning_rejected = set()
        # Each translation task owns a provider configuration; never key caches by secrets.
        self._token_policy_id = uuid.uuid4().hex

    def _debug(self, message):
        if not self.debug_enabled:
            return
        line = f"[OAuth proxy] {message}"
        try:
            if self.debug_log:
                self.debug_log(line)
        except Exception:
            pass
        try:
            print(f"[aidea_bridge] {line}", flush=True)
        except Exception:
            pass

    def _debug_response(
        self,
        provider,
        model,
        request_json_mode,
        transport,
        raw,
        text,
        filtered_reasoning_chars=0,
    ):
        if not self.debug_enabled:
            return
        with self._debug_lock:
            self._debug_call_count += 1
            call_no = self._debug_call_count
        json_status = _json_debug_status(text) if request_json_mode else "not_requested"
        is_json_error = json_status.startswith("json_error")
        json_error_no = 0
        if is_json_error:
            with self._debug_lock:
                self._debug_json_error_count += 1
                json_error_no = self._debug_json_error_count

        should_log = call_no <= 8 or (is_json_error and json_error_no <= 12)
        if not should_log:
            return

        self._debug(
            "call={call} provider={provider} model={model} transport={transport} "
            "json_mode={json_mode} raw_len={raw_len} text_len={text_len} "
            "filtered_reasoning_chars={filtered} text_json={text_json}".format(
                call=call_no,
                provider=provider,
                model=model,
                transport=transport,
                json_mode=bool(request_json_mode),
                raw_len=len(str(raw or "")),
                text_len=len(str(text or "")),
                filtered=max(0, int(filtered_reasoning_chars or 0)),
                text_json=json_status,
            )
        )

    def _normalize_json_response_text(self, text):
        normalized = _dedupe_repeated_json_text(text)
        if normalized == str(text or "").strip():
            return text

        with self._debug_lock:
            self._debug_json_dedupe_count += 1
            dedupe_no = self._debug_json_dedupe_count
        if dedupe_no <= 20:
            self._debug(
                "normalized multi-value JSON response #{no} text_len={old_len} "
                "normalized_len={new_len} normalized_json={status}".format(
                    no=dedupe_no,
                    old_len=len(str(text or "")),
                    new_len=len(normalized),
                    status=_json_debug_status(normalized),
                )
            )
        return normalized

    def _normalize_plain_response_text(self, text):
        normalized = _dedupe_repeated_plain_text(text)
        if normalized == str(text or "").strip():
            return text

        with self._debug_lock:
            self._debug_plain_dedupe_count += 1
            dedupe_no = self._debug_plain_dedupe_count
        if dedupe_no <= 20:
            self._debug(
                "deduped repeated plain response #{no} text_len={old_len} "
                "normalized_len={new_len}".format(
                    no=dedupe_no,
                    old_len=len(str(text or "")),
                    new_len=len(normalized),
                )
            )
        return normalized

    @property
    def base_url(self):
        if self.port is None:
            raise RuntimeError("Proxy server not started")
        return f"http://127.0.0.1:{self.port}/v1"

    def start(self):
        parent = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, format_, *args):
                return

            def _send_json(self, status, payload):
                data = json.dumps(payload).encode("utf-8")
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_POST(self):
                if self.path.rstrip("/") != "/v1/chat/completions":
                    self._send_json(404, {"error": {"message": f"Unsupported path: {self.path}"}})
                    return
                # A request carrying Origin comes from a web page, never from
                # the translation engine.
                if self.headers.get("Origin"):
                    self._send_json(403, {"error": {"message": "Forbidden"}})
                    return
                if parent.auth_token:
                    supplied = str(self.headers.get("Authorization", ""))
                    expected = f"Bearer {parent.auth_token}"
                    if not hmac.compare_digest(
                        supplied.encode("utf-8"), expected.encode("utf-8")
                    ):
                        self._send_json(401, {"error": {"message": "Unauthorized"}})
                        return
                try:
                    length = int(self.headers.get("Content-Length", "0"))
                    raw = self.rfile.read(length) if length > 0 else b"{}"
                    payload = json.loads(raw.decode("utf-8", errors="replace"))
                    model = str(payload.get("model", "")).strip() or "unknown-model"
                    text = parent._engine_request(payload)
                    stream = bool(payload.get("stream"))
                    if stream:
                        self.send_response(200)
                        self.send_header("Content-Type", "text/event-stream")
                        self.send_header("Cache-Control", "no-cache")
                        self.send_header("Connection", "close")
                        self.end_headers()
                        for chunk in _to_openai_completion_stream_chunks(model, text):
                            line = f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n"
                            self.wfile.write(line.encode("utf-8"))
                        self.wfile.write(b"data: [DONE]\n\n")
                        return
                    self._send_json(200, _to_openai_completion_text_response(model, text))
                except ValueError as err:
                    self._send_json(400, {"error": {"message": str(err)}})
                except Exception as err:
                    # Propagate upstream terminal client/rate-limit statuses so
                    # the OpenAI SDK does not endlessly retry 401/403/400 as 500.
                    status_match = re.search(r"\bHTTP\s+(\d{3})\b", str(err))
                    upstream_status = int(status_match.group(1)) if status_match else 500
                    reply_status = (
                        upstream_status
                        if upstream_status in (400, 401, 403, 404, 422, 429)
                        else 500
                    )
                    self._send_json(reply_status, {"error": {"message": str(err)}})

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = int(self.httpd.server_address[1])
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def stop(self):
        if self.httpd:
            self.httpd.shutdown()
            self.httpd.server_close()
            self.httpd = None
        if self.thread and self.thread.is_alive():
            self.thread.join(timeout=2)
        self.thread = None

    def ensure_complete(self):
        with self._state_lock:
            if self._incomplete:
                raise IncompleteTranslation(self._incomplete)

    def _engine_request(self, payload):
        """Only failures handed back to the engine invalidate the PDF.

        The adapter can negotiate capabilities and retry *before* this boundary.
        Once the engine sees an error it may replace a paragraph with source
        text, return success, and omit the error from its progress report.
        """
        try:
            return self.handle_chat_completion(payload)
        except TokenBudgetConflict:
            # Rejected locally, but the engine can still hide the failed
            # segment just as it can hide a provider-side error.
            with self._state_lock:
                self._incomplete = self._incomplete or "token_budget_conflict"
            raise
        except IncompleteTranslation:
            raise
        except Exception as exc:
            status = _extract_http_status_code(exc)
            if status and 400 <= status <= 599:
                reason = f"HTTP {status}"
            elif isinstance(exc, OSError) or _is_retryable_transport_error(exc):
                reason = "NetworkError"
            else:
                reason = "provider_error"
            with self._state_lock:
                self._incomplete = self._incomplete or reason
            # Do not pass the endpoint, query parameters, or response body
            # through the SDK to engine logs or persisted queue preferences.
            raise RuntimeError(f"Translation request failed ({reason})") from None

    def handle_chat_completion(self, payload):
        budget = _token_budget(payload)
        with self._slots:
            self.ensure_complete()
            if self._cache is not None:
                cached = self._cache.get(payload)
                if cached is not None:
                    return cached
            try:
                request = payload
                try:
                    text = self._dispatch(request)
                except IncompleteTranslation as exc:
                    # Retry explicit output limits once when we can increase
                    # a real budget. Never repeat a refusal or a filtered call.
                    if (exc.reason != "length" or not budget or not 0 < budget < 8192
                            or self.proxy_cfg.get("provider") == "openai-codex"):
                        raise
                    request = dict(payload)
                    for field in ("max_tokens", "max_completion_tokens"):
                        if field in request:
                            request[field] = min(int(budget * 2), 8192)
                    text = self._dispatch(request)
                validate_segment(text, payload)
            except IncompleteTranslation as exc:
                # The engine may fall back to the original text and still exit 0.
                # Retain this failure until the main thread verifies publication.
                with self._state_lock:
                    self._incomplete = self._incomplete or exc.reason
                raise
            if self._cache is not None:
                try:
                    self._cache.put(payload, text)
                except OSError:
                    self._debug("Checkpoint unavailable. Resuming may repeat this segment.")
            return text

    def _dispatch(self, payload):
        provider = str(self.proxy_cfg.get("provider", "")).strip()
        if provider == "openai-compatible":
            return self._forward_openai_compatible(payload)
        if provider == "openai-codex":
            return self._forward_codex(payload)
        if provider == "github-copilot":
            return self._forward_copilot(payload)
        raise RuntimeError(f"Unsupported OAuth proxy provider: {provider}")

    def _normalize_provider_output(self, text):
        return _normalize_model_output(text)

    def _post_chat_with_token_policy(self, url, payload, headers, minimax_key=None, reasoning_wire=None):
        policy = _TokenParameterPolicy(
            f"{self.proxy_cfg.get('provider', '')}:{self._token_policy_id}",
            url, str(payload.get("model", "")),
        )
        request_payload = dict(payload)
        removed_reasoning_split = False
        for attempt in range(4):  # Token, output capability, and reasoning corrections at most once each.
            request_payload = policy.apply(request_payload)
            try:
                raw = _http_post_json_with_retry(url, request_payload, headers, timeout=300)
                policy.accept()
                return raw
            except Exception as exc:
                if attempt == 3:
                    raise
                if policy.recover(exc, request_payload):
                    continue
                if reasoning_wire in request_payload and _is_api_reasoning_rejection(exc, reasoning_wire):
                    with self._state_lock:
                        self._api_reasoning_rejected.add(str(payload.get("model", "")))
                    request_payload.pop(reasoning_wire, None)
                    continue
                if (minimax_key is not None and not removed_reasoning_split
                        and "reasoning_split" in request_payload
                        and _is_minimax_reasoning_split_rejection(exc)):
                    with self._state_lock:
                        self._unsupported_minimax_reasoning_split.add(minimax_key)
                    request_payload.pop("reasoning_split", None)
                    removed_reasoning_split = True
                    continue
                raise

    def _forward_openai_compatible(self, payload):
        base_url = str(self.proxy_cfg.get("apiBase", "")).strip().rstrip("/")
        if not base_url:
            raise RuntimeError("Missing API base URL for openai-compatible proxy")
        response_format = payload.get("response_format")
        request_json_mode = (
            isinstance(response_format, dict)
            and str(response_format.get("type", "")).strip().lower() == "json_object"
        )

        api_key = str(self.proxy_cfg.get("apiKey", "")).strip()
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json",
        }
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"

        model = str(payload.get("model", "")).strip()
        capability_key = (
            (urllib.parse.urlparse(base_url).hostname or "").lower(),
            "/chat/completions",
        )
        request_payload = dict(payload)
        # Proxy parses JSON from upstream and synthesizes SSE for streaming callers.
        request_payload["stream"] = False
        effort = str(self.proxy_cfg.get("reasoningEffort") or "").strip()
        wire = self.proxy_cfg.get("reasoningWire")
        with self._state_lock:
            reasoning_rejected = model in self._api_reasoning_rejected
            minimax_rejected = capability_key in self._unsupported_minimax_reasoning_split
        if effort and wire in ("reasoning_effort", "reasoning", "verbosity") and not reasoning_rejected:
            request_payload[wire] = {"effort": effort} if wire == "reasoning" else effort
        if _is_official_minimax_reasoning_model(base_url, model):
            if minimax_rejected:
                request_payload.pop("reasoning_split", None)
            else:
                request_payload["reasoning_split"] = True
        raw = self._post_chat_with_token_policy(
            f"{base_url}/chat/completions", request_payload, headers,
            minimax_key=capability_key, reasoning_wire=wire,
        )
        data = checked_json(raw)
        normalized_output = self._normalize_provider_output(
            _extract_openai_chat_text(data)
        )
        text = normalized_output["text"]
        if request_json_mode:
            text = self._normalize_json_response_text(text)
        self._debug_response(
            "openai-compatible",
            model,
            request_json_mode,
            "chat-completions",
            raw,
            text,
            normalized_output["filtered_reasoning_chars"],
        )
        return text

    def _forward_codex(self, payload):
        access_token = str(self.proxy_cfg.get("accessToken", "")).strip()
        if not access_token:
            raise RuntimeError("Missing OAuth access token for openai-codex")
        model = str(payload.get("model", "")).strip()
        messages = payload.get("messages")
        if not isinstance(messages, list):
            messages = []
        response_format = payload.get("response_format")
        request_json_mode = (
            isinstance(response_format, dict)
            and str(response_format.get("type", "")).strip().lower() == "json_object"
        )
        prompt_requests_json_array = _prompt_requests_json_array(messages)
        input_mentions_json = _codex_input_mentions_json(messages)

        req_body = {
            "model": model,
            "instructions": _build_codex_instructions(messages),
            "input": _build_codex_input(messages),
            "store": False,
            "stream": True,
        }
        reasoning_effort = str(self.proxy_cfg.get("reasoningEffort") or "").strip()
        with self._state_lock:
            codex_rejected = self._codex_reasoning_rejected
        if reasoning_effort and not codex_rejected:
            req_body["reasoning"] = {"effort": reasoning_effort}
        if request_json_mode and input_mentions_json and not prompt_requests_json_array:
            req_body["text"] = {"format": {"type": "json_object"}}
        elif request_json_mode:
            reason = (
                "JSON-array batch request"
                if prompt_requests_json_array
                else "prompt does not request JSON"
            )
            self._debug(
                f"skipped Codex json_object response format because {reason}"
            )
        self._debug(
            "Codex request model={model} json_mode={json_mode} "
            "input_mentions_json={input_json} json_array={json_array}".format(
                model=model,
                json_mode=request_json_mode,
                input_json=input_mentions_json,
                json_array=prompt_requests_json_array,
            )
        )
        headers = {
            **_build_codex_oauth_headers(
                access_token,
                self.proxy_cfg.get("accountId", ""),
            ),
            "Content-Type": "application/json",
            "Accept": "text/event-stream",
        }

        try:
            raw = _http_post_json_with_retry(
                self.CODEX_URL,
                req_body,
                headers,
                timeout=300,
                max_attempts=6,
            )
        except Exception as exc:
            if "reasoning" not in req_body or not _is_codex_reasoning_rejection(exc):
                raise
            self._debug(f"Codex rejected reasoning effort {reasoning_effort}; using model default")
            req_body.pop("reasoning", None)
            raw = _http_post_json_with_retry(
                self.CODEX_URL,
                req_body,
                headers,
                timeout=300,
                max_attempts=6,
            )
            # Only a retry that succeeds proves the effort was the cause; an
            # unrelated 400 must not drop the effort for the rest of the task.
            with self._state_lock:
                self._codex_reasoning_rejected = True
        text = checked_responses(
            raw, _extract_codex_output_text, _extract_codex_output_text_from_sse,
        )
        normalized_output = self._normalize_provider_output(text)
        text = normalized_output["text"]
        if request_json_mode:
            text = self._normalize_json_response_text(text)
        else:
            text = self._normalize_plain_response_text(text)
        self._debug_response(
            "openai-codex",
            model,
            request_json_mode,
            "codex-responses-sse",
            raw,
            text,
            normalized_output["filtered_reasoning_chars"],
        )
        return text

    def _forward_copilot(self, payload):
        access_token = str(self.proxy_cfg.get("accessToken", "")).strip()
        if not access_token:
            raise RuntimeError("Missing OAuth access token for github-copilot")

        base_url = str(self.proxy_cfg.get("apiBase", "")).strip()
        if not base_url:
            base_url = _derive_copilot_api_base_url(access_token)
        base_url = base_url.rstrip("/")

        model = str(payload.get("model", "")).strip()
        messages = payload.get("messages")
        if not isinstance(messages, list):
            messages = []

        headers = {
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
            "Accept": "application/json",
            **_build_copilot_dynamic_headers(),
        }
        transport_kind = _resolve_copilot_transport_kind(
            model,
            self.proxy_cfg.get("supportedEndpoints"),
        )
        max_tokens = _token_budget(payload)
        response_format = payload.get("response_format")

        if transport_kind == "anthropic-messages":
            req_body = {
                "model": model,
                "messages": _build_copilot_anthropic_messages(messages),
                "max_tokens": _coerce_max_output_tokens(max_tokens, 8192),
                "stream": False,
            }
            instructions = _build_copilot_instructions(messages)
            if instructions:
                req_body["system"] = instructions
            raw = _http_post_json_with_retry(
                f"{base_url}/v1/messages",
                req_body,
                headers,
                timeout=300,
            )
            data = checked_json(raw)
            normalized_output = self._normalize_provider_output(
                _extract_anthropic_text(data)
            )
            text = normalized_output["text"]
            self._debug_response(
                "github-copilot",
                model,
                False,
                "anthropic-messages",
                raw,
                text,
                normalized_output["filtered_reasoning_chars"],
            )
            return text

        if transport_kind == "chat-completions":
            req_body = {
                "model": model,
                "messages": messages,
                "stream": False,
            }
            if isinstance(max_tokens, (int, float)):
                req_body["max_tokens"] = max(1, int(max_tokens))
            if isinstance(response_format, dict) and response_format:
                req_body["response_format"] = response_format
            raw = self._post_chat_with_token_policy(
                f"{base_url}/chat/completions",
                req_body,
                headers,
            )
            data = checked_json(raw)
            normalized_output = self._normalize_provider_output(
                _extract_openai_chat_text(data)
            )
            text = normalized_output["text"]
            self._debug_response(
                "github-copilot",
                model,
                isinstance(response_format, dict),
                "chat-completions",
                raw,
                text,
                normalized_output["filtered_reasoning_chars"],
            )
            return text

        req_body = {
            "model": model,
            "input": _build_copilot_responses_input(messages),
            "stream": False,
        }
        instructions = _build_copilot_instructions(messages)
        if instructions:
            req_body["instructions"] = instructions
        if isinstance(max_tokens, (int, float)):
            req_body["max_output_tokens"] = _coerce_max_output_tokens(max_tokens, 16)
        if (
            isinstance(response_format, dict)
            and str(response_format.get("type", "")).strip().lower() == "json_object"
        ):
            req_body["text"] = {"format": {"type": "json_object"}}
        raw = _http_post_json_with_retry(
            f"{base_url}/responses",
            req_body,
            headers,
            timeout=300,
        )
        data = checked_json(raw)
        normalized_output = self._normalize_provider_output(
            _extract_codex_output_text(data)
        )
        text = normalized_output["text"]
        self._debug_response(
            "github-copilot",
            model,
            isinstance(response_format, dict),
            "responses",
            raw,
            text,
            normalized_output["filtered_reasoning_chars"],
        )
        return text


def _rewrite_openai_api_key(config_file, api_key):
    """Point the engine's API key at the proxy's per-run token."""
    with open(config_file, "r", encoding="utf-8") as f:
        toml = f.read()

    line = f'openai_compatible_api_key = "{api_key}"'
    replaced, count = re.subn(
        r'(?m)^openai_compatible_api_key\s*=\s*".*?"\s*$',
        lambda _m: line,
        toml,
    )
    if not count:
        replaced = toml + f"\n{line}\n"

    with open(config_file, "w", encoding="utf-8") as f:
        f.write(replaced)


def _rewrite_openai_base_url(config_file, base_url):
    with open(config_file, "r", encoding="utf-8") as f:
        toml = f.read()

    replaced = re.sub(
        r'(?m)^openai_compatible_base_url\s*=\s*".*?"\s*$',
        f'openai_compatible_base_url = "{base_url}"',
        toml,
    )
    if replaced == toml:
        replaced = toml + f'\nopenai_compatible_base_url = "{base_url}"\n'

    with open(config_file, "w", encoding="utf-8") as f:
        f.write(replaced)


def _use_per_page_ocr(config_file):
    # The engine otherwise re-enables its document-wide OCR detection even
    # when --skip-scanned-detection was passed by the bridge.
    with open(config_file, "r", encoding="utf-8") as f:
        config = f.read()
    config = re.sub(
        r"(?m)^(auto_enable_ocr_workaround|ocr_workaround)[ \t]*=[ \t]*true\b",
        r"\1 = false",
        config,
    )
    with open(config_file, "w", encoding="utf-8") as f:
        f.write(config)


def main():
    if len(sys.argv) < 2:
        print("Usage: aidea_bridge.py <task.json>", file=sys.stderr)
        sys.exit(1)

    task_file = sys.argv[1]
    with open(task_file, "r", encoding="utf-8") as f:
        task = json.load(f)
    # The task file carries the access token / API key in plaintext. It has
    # been read into memory, so do not leave it in the temp directory.
    try:
        os.remove(task_file)
    except OSError:
        pass

    # Set only proxy keys in this child, never in the Zotero process.
    for name, value in (task.pop("childProxy", {}) or {}).items():
        if name.lower() in {"http_proxy", "https_proxy", "all_proxy", "no_proxy"}:
            os.environ[name] = str(value)
    os.environ.update(_ensure_loopback_no_proxy(dict(os.environ)))

    # Lead our own process group so the plugin can stop the bridge together
    # with the translation engine and its workers (POSIX only).
    if hasattr(os, "setsid"):
        try:
            os.setsid()
        except OSError:
            pass

    progress_file = task["progressFile"]
    pdf2zh_bin = task["pdf2zhBin"]
    pdf_path = task["pdfPath"]
    output_dir = task["outputDir"]
    config_file = task["configFile"]
    model_id = str(task.get("modelId", "") or "").strip()
    source_lang = task.get("sourceLang", "en")
    target_lang = task.get("targetLang", "zh-CN")
    qps = task.get("qps", 10)
    pool_max_worker = max(1, int(task.get("poolMaxWorker", 1) or 1))
    no_dual = _as_bool(task.get("noDual", False))
    no_mono = _as_bool(task.get("noMono", False))
    no_watermark = _as_bool(task.get("noWatermark", True), True)
    disable_rich_text_translate = _as_bool(task.get("disableRichTextTranslate", False))
    enhance_compatibility = _as_bool(task.get("enhanceCompatibility", False))
    translate_table_text = _as_bool(task.get("translateTableText", False))
    ocr_workaround = _as_bool(task.get("ocr", False))
    auto_ocr_workaround = _as_bool(task.get("autoOcr", False))
    save_glossary = _as_bool(task.get("saveGlossary", False))
    disable_glossary = _as_bool(task.get("disableGlossary", False))
    dual_mode = str(task.get("dualMode", "LR") or "LR").strip().upper()
    trans_first = _as_bool(task.get("transFirst", False))
    skip_clean = _as_bool(task.get("skipClean", False))
    font_family = str(task.get("fontFamily", "auto") or "auto").strip().lower()
    skip_references_auto = _as_bool(task.get("skipReferencesAuto", False))
    keep_appendix_translated = _as_bool(task.get("keepAppendixTranslated", True), True)
    protect_author_block = _as_bool(task.get("protectAuthorBlock", False))
    reference_policy_debug = _as_bool(task.get("referencePolicyDebug", False))
    oauth_proxy_debug = _as_bool(task.get("oauthProxyDebug", False)) or str(
        os.environ.get("AIDEA_OAUTH_PROXY_DEBUG", "")
    ).strip() in ("1", "true", "TRUE", "yes", "YES")
    oauth_proxy_cfg = task.get("oauthProxy")

    os.makedirs(output_dir, exist_ok=True)
    log_file = str(task.get("logFile", "") or "").strip()
    if not log_file:
        progress_dir = os.path.dirname(progress_file) or tempfile.gettempdir()
        log_file = os.path.join(progress_dir, "bridge.log")

    log_lock = threading.Lock()

    def log_line(message):
        try:
            text = _sanitize_log_line(message)
            with log_lock:
                with open(log_file, "a", encoding="utf-8", errors="replace") as lf:
                    lf.write(f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] {text}\n")
        except Exception:
            pass

    proxy = None
    patch_dir = None
    proc = None
    ocr_stage = os.path.join(os.path.dirname(os.path.abspath(task_file)), "ocr-input")
    try:
        log_line(f"Task file: {task_file}")
        log_line(f"PDF: {pdf_path}")
        log_line(f"Output: {output_dir}")
        log_line(f"Model config: {config_file}")

        engine_input = pdf_path
        scan_ocr = False
        scanned_pages = set()
        rust = False
        if fitz is not None:
            from aidea_pdf_pipeline import uses_rust_engine
            from aidea_scan_ocr import ScanOCRError, normalize_page_geometry, prepare_input

            rust = uses_rust_engine()
            normalized = normalize_page_geometry(pdf_path, os.path.join(ocr_stage, "geometry"))
            if normalized is not None:
                engine_input = str(normalized)
                log_line("Normalized PDF page rotation and visible boxes for the translation engine.")

            def ocr_progress(current, total):
                message = (f"Recognizing scanned pages locally ({current}/{total})..."
                           if current else "Preparing local OCR for scanned pages...")
                write_progress(progress_file, make_progress(
                    "running", 5, message, stage="initializing",
                ))

            try:
                prepared = prepare_input(
                    engine_input, os.path.dirname(ocr_stage), source_lang,
                    ocr_workaround or auto_ocr_workaround, ocr_progress, log_line,
                    recognized_pages=scanned_pages,
                )
                if prepared is not None:
                    engine_input = str(prepared)
                    scan_ocr = True
            except ScanOCRError as err:
                log_line(str(err))
                write_progress(progress_file, make_progress(
                    "error", 0, str(err), error="scan_ocr_failed", logFile=log_file,
                    stage="error",
                ))
                sys.exit(1)
        if rust or (scan_ocr and auto_ocr_workaround):
            _use_per_page_ocr(config_file)

        if isinstance(oauth_proxy_cfg, dict):
            cache = None
            checkpoint_dir = task.get("segmentCacheDir")
            if checkpoint_dir:
                try:
                    cache = SegmentCache(checkpoint_dir, task)
                except OSError:
                    log_line("Checkpoint directory unavailable. Resuming may repeat completed segments.")
            proxy = OAuthCompatProxyServer(
                oauth_proxy_cfg,
                workers=pool_max_worker,
                cache=cache,
                debug_log=log_line,
                debug_enabled=oauth_proxy_debug,
                auth_token=secrets.token_urlsafe(32),
            )
            proxy.start()
            _rewrite_openai_base_url(config_file, proxy.base_url)
            _rewrite_openai_api_key(config_file, proxy.auth_token)
            log_line(f"OAuth proxy started: {oauth_proxy_cfg.get('provider')} @ {proxy.base_url}")

        if protect_author_block:
            write_progress(progress_file, make_progress(
                "running", 6, "Analyzing author/affiliation block...",
                startTime=time.time(),
                stage="author_block",
            ))
            protected_terms = extract_author_block_terms(engine_input)
            if protected_terms:
                prompt = build_author_protection_prompt(protected_terms)
                _rewrite_translation_custom_prompt(config_file, prompt)
                log_line(f"Author protection enabled; terms={len(protected_terms)}")
                print(
                    f"[aidea_bridge] Author block protection enabled "
                    f"(terms={len(protected_terms)})",
                    flush=True,
                )

        selected_pages_spec = ""
        translate_pages = None
        reference_pages = []
        if skip_references_auto:
            write_progress(progress_file, make_progress(
                "running", 8, "Detecting references/appendix pages...",
                startTime=time.time(),
                stage="reference_detection",
            ))
            policy = classify_reference_and_appendix_pages(
                engine_input,
                keep_appendix_translated=keep_appendix_translated,
            )
            total_pages = int(policy.get("total_pages") or 0)
            reference_pages = [int(p) for p in policy.get("reference_pages", [])]
            appendix_pages = [int(p) for p in policy.get("appendix_pages", [])]
            if policy.get("mixed_pages"):
                log_line("Mixed body/reference pages retained: " + build_pages_spec(policy["mixed_pages"]))
            if reference_policy_debug:
                print(
                    f"[aidea_bridge] Reference policy: refs={reference_pages} "
                    f"appendix={appendix_pages}",
                    flush=True,
                )
            if total_pages > 0 and reference_pages:
                translate_pages = [
                    p for p in range(1, total_pages + 1)
                    if p not in set(reference_pages)
                ]
                selected_pages_spec = build_pages_spec(translate_pages)
                if not selected_pages_spec:
                    write_progress(progress_file, make_progress(
                        "error", 0,
                        "Reference detection excluded all pages. Please disable auto-skip references and retry.",
                        error="reference_policy_empty_pages",
                    ))
                    sys.exit(1)
                print(
                    f"[aidea_bridge] Auto-skip references active. "
                    f"Translating pages: {selected_pages_spec}",
                    flush=True,
                )
                log_line(
                    f"Auto-skip references active; pages={selected_pages_spec}; "
                    f"refs={reference_pages}; appendix={appendix_pages}"
                )

        rust_persian = rust and _is_persian_layout_target(target_lang)
        if rust_persian:
            _rewrite_translation_custom_prompt(
                config_file,
                "Translate every sentence of ordinary prose fully into Persian. Preserve only "
                "identifiers, URLs, numerical data, scientific symbols and required placeholders "
                "in their original form. Use standard Persian spelling, including half-spaces.",
                append=True,
            )
        runtime_env, patch_dir = _prepare_pdf2zh_runtime_env(
            target_lang, scan_ocr, translate_table_text, rust=rust,
        )
        _log_runtime_package_versions(log_line)

        cmd = [
            pdf2zh_bin,
            engine_input,
            "--openaicompatible",
            "--qps", str(qps),
            "--output", output_dir,
            "--lang-in", source_lang,
            "--lang-out", target_lang,
            "--config-file", config_file,
            "--watermark-output-mode", "no_watermark" if no_watermark else "watermarked",
        ]
        if no_dual:
            cmd.append("--no-dual")
        if no_mono and not rust_persian:
            cmd.append("--no-mono")
        if disable_rich_text_translate:
            cmd.append("--disable-rich-text-translate")
        if enhance_compatibility:
            cmd.append("--enhance-compatibility")
        if translate_table_text:
            cmd.append("--translate-table-text")
        if not rust and ocr_workaround and not (scan_ocr and auto_ocr_workaround):
            cmd.append("--ocr-workaround")
        if not rust and scan_ocr and auto_ocr_workaround:
            cmd.append("--skip-scanned-detection")
        elif not rust and auto_ocr_workaround:
            cmd.append("--auto-enable-ocr-workaround")
        if save_glossary and not disable_glossary:
            cmd.append("--save-auto-extracted-glossary")
        if disable_glossary:
            cmd.append("--no-auto-extract-glossary")
        if dual_mode == "TB":
            cmd.append("--use-alternating-pages-dual")
        if trans_first:
            cmd.append("--dual-translate-first")
        if skip_clean:
            cmd.append("--skip-clean")
        if font_family in ("serif", "sans-serif", "script"):
            cmd.extend(["--primary-font-family", font_family])
        if not rust and selected_pages_spec:
            cmd.extend(["--pages", selected_pages_spec])
        cmd.extend([
            "--pool-max-workers", str(pool_max_worker),
            "--term-pool-max-workers", str(pool_max_worker),
            "--ignore-cache",
        ])
        passes = []
        if rust:
            from aidea_pdf_pipeline import assemble_outputs, translation_partitions
            with fitz.open(engine_input) as source:
                page_groups = translation_partitions(len(source), translate_pages, scanned_pages)
            for index, (pages, use_ocr) in enumerate(page_groups):
                directory = Path(ocr_stage) / f"pass-{index + 1}"
                directory.mkdir(parents=True, exist_ok=True)
                pass_cmd = list(cmd)
                pass_cmd[pass_cmd.index("--output") + 1] = str(directory)
                pass_cmd.extend(["--pages", build_pages_spec(pages)])
                pass_cmd.append("--ocr-workaround" if use_ocr else "--skip-scanned-detection")
                if len(page_groups) > 1 and not disable_glossary and not save_glossary:
                    pass_cmd.append("--save-auto-extracted-glossary")
                passes.append((pass_cmd, str(directory), pages))
        else:
            passes.append((cmd, output_dir, []))

        # ── Phased progress mapping ──
        # Phase 1: Init           →  0 –  5%
        # Phase 2: Analysis       →  5 – 10%  (ref detection, author block)
        # Phase 3: Translation    → 10 – 95%  (page-level from pdf2zh_next)
        # Phase 4: Finalization   → 95 – 100%
        PHASE_TRANSLATE_START = 10
        PHASE_TRANSLATE_END = 95

        write_progress(progress_file, make_progress(
            "running", 5, "Initializing translation engine...",
            startTime=time.time(),
            stage="initializing",
        ))

        output_snapshot = _snapshot_output_files(output_dir, pdf_path)
        last_pct = PHASE_TRANSLATE_START  # mapped overall pct
        tail_lines = deque(maxlen=80)
        errors = _EngineErrors()
        persian_pages = {}
        translation_stats = {}
        last_write_time = 0
        WRITE_THROTTLE_SEC = 0.8  # min interval between progress writes

        returncode = 0
        finished_passes = []

        for pass_index, (pass_cmd, pass_dir, pages) in enumerate(passes):
            last_raw_pct = 0
            last_current = last_total = None
            suppress_cleanup_trace = False
            pass_stats = {}
            if rust and finished_passes and not disable_glossary:
                previous_glossary = next(Path(finished_passes[-1][0]).glob("*.glossary.csv"), None)
                if previous_glossary is not None:
                    pass_cmd.extend(["--glossaries", str(previous_glossary)])
            log_line("Command: " + " ".join(pass_cmd))
            try:
                proc = subprocess.Popen(
                    pass_cmd,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    env=runtime_env,
                )
            except FileNotFoundError:
                write_progress(progress_file, make_progress(
                    "error", 0, f"pdf2zh_next not found: {pdf2zh_bin}",
                    error="binary_not_found",
                    logFile=log_file,
                ))
                sys.exit(1)

            for line in proc.stdout:
                line = line.rstrip()
                if not line:
                    continue

                if "Translate process did not finish in time, terminate it" in line:
                    suppress_cleanup_trace = True
                elif suppress_cleanup_trace and _is_benign_pdf2zh_cleanup_trace_line(line):
                    continue
                else:
                    suppress_cleanup_trace = False

                print(line, flush=True)
                log_line(line)
                tail_lines.append(_sanitize_log_line(line, max_len=1000))

                if _is_persian_layout_target(target_lang) and line.startswith("AIDEA_PERSIAN_PAGE "):
                    marker = re.match(r"AIDEA_PERSIAN_PAGE page=(\d+) replaced=(\d+) skipped=(\d+)\b", line)
                    if marker:
                        page_no, replaced, skipped = map(int, marker.groups())
                        persian_pages[page_no] = (replaced, skipped)
                    continue

                stats_match = TRANSLATION_STATS_RE.search(line)
                if stats_match:
                    pass_stats = {
                        "total": int(stats_match.group(1)),
                        "successful": int(stats_match.group(2)),
                        "fallback": int(stats_match.group(3)),
                    }

                if errors.feed(line):
                    write_progress(progress_file, make_progress(
                        "running", last_pct,
                        f"⚠ Engine error ({errors.count})",
                        detail=errors.current,
                        errorCount=errors.count,
                        stage="translating",
                    ))
                    last_write_time = time.time()
                    continue

                # Parse page progress (e.g. "4/14")
                result = parse_progress(line)
                if result:
                    current, total, raw_pct = result
                    if raw_pct > last_raw_pct:
                        last_raw_pct = raw_pct
                        overall = (pass_index + raw_pct / 100) / len(passes)
                        last_pct = PHASE_TRANSLATE_START + int(
                            overall * (PHASE_TRANSLATE_END - PHASE_TRANSLATE_START)
                        )
                        last_current = current
                        last_total = total
                        if current is not None and total is not None:
                            message = f"Translating {current}/{total} pages..."
                        else:
                            message = f"Translating... {raw_pct}%"
                        write_progress(progress_file, make_progress(
                            "running", last_pct, message,
                            current=current, total=total,
                            detail=_sanitize_text(line, max_len=1000),
                            stage="translating",
                        ))
                        last_write_time = time.time()
                        continue

                # For non-progress lines: write detail update (throttled)
                now = time.time()
                if now - last_write_time >= WRITE_THROTTLE_SEC:
                    detail_text = _sanitize_text(line, max_len=1000)
                    if detail_text:
                        # Keep message as the last known progress message,
                        # put the raw engine output in detail only.
                        # Omit current/total so TypeScript won't re-print page line.
                        if last_current is not None and last_total is not None:
                            keep_msg = f"Translating {last_current}/{last_total} pages..."
                        elif last_raw_pct > 0:
                            keep_msg = f"Translating... {last_raw_pct}%"
                        else:
                            keep_msg = "Processing..."
                        write_progress(progress_file, make_progress(
                            "running", last_pct, keep_msg,
                            detail=detail_text,
                            stage="translating",
                        ))
                        last_write_time = now

            returncode = proc.wait()
            if proxy is not None:
                proxy.ensure_complete()
            if returncode:
                break
            for name, count in pass_stats.items():
                translation_stats[name] = translation_stats.get(name, 0) + count
            finished_passes.append((pass_dir, pages))

        error_lines = errors.finish()
        # Fatal/no-output outcomes use the tail, not the done diagnostics.
        if errors.service_error:
            tail_lines = [errors.service_error, *tail_lines]
        if returncode == 0:
            result_dir = output_dir
            if rust:
                result_dir = os.path.join(ocr_stage, "result")
                os.makedirs(result_dir, exist_ok=True)
                output_files = assemble_outputs(
                    engine_input, finished_passes, result_dir,
                    mono=not no_mono or rust_persian, dual=not no_dual,
                    alternating=dual_mode == "TB",
                    save_glossary=save_glossary and not disable_glossary,
                )
            else:
                output_files = _collect_output_files(
                    output_dir, pdf_path, baseline=output_snapshot,
                )
            if not output_files:
                no_output_data = _make_no_output_error_progress(
                    last_pct,
                    tail_lines,
                    log_file,
                )
                log_line(no_output_data["message"])
                write_progress(progress_file, no_output_data)
                sys.exit(1)

            nonzero_warning_stats = errors.warning_stats
            warning_count = sum(nonzero_warning_stats.values())
            write_progress(progress_file, make_progress(
                "running", 97, "Finalizing translated PDF...",
                stage="finalizing",
                warningCount=warning_count,
                warningStats=nonzero_warning_stats,
                translationStats=translation_stats or None,
            ))
            overlay_changes = 0
            if rust_persian:
                from aidea_persian_pdf import reflow_persian_pdf
                translated = {page for _, pages in finished_passes for page in pages}
                for fn in output_files:
                    is_dual = ".dual." in fn.lower()
                    report = reflow_persian_pdf(
                        os.path.join(result_dir, fn), engine_input, dual=is_dual,
                        alternating=dual_mode == "TB", translated_first=trans_first,
                        scanned=scanned_pages, translated=translated,
                    )
                    for number, (corrected, skipped) in report.items():
                        before = persian_pages.get(number, (0, 0))
                        persian_pages[number] = (max(before[0], corrected), max(before[1], skipped))
            if output_files:
                try:
                    if not reference_pages and fitz is not None:
                        policy = classify_reference_and_appendix_pages(
                            engine_input,
                            keep_appendix_translated=keep_appendix_translated,
                        )
                        reference_pages = [int(p) for p in policy.get("reference_pages", [])]
                    for fn in output_files:
                        if ".mono." not in fn.lower():
                            continue
                        overlay_changes += _postprocess_mono_pdf(
                            os.path.join(result_dir, fn),
                            proxy,
                            model_id,
                            source_lang,
                            target_lang,
                            reference_pages,
                            log_line,
                        )
                except Exception as overlay_err:
                    log_line(
                        "Overlay postprocess skipped: "
                        f"{type(overlay_err).__name__}: {overlay_err}"
                    )
            if fitz is not None:
                from aidea_pdf_text import repair_math_delimiters, restore_numeric_columns
                from aidea_scan_ocr import recolor_rust_ocr_covers, restore_dual_text_markup

                digital = {page for _, pages in finished_passes for page in pages} - scanned_pages
                for fn in output_files:
                    output_path = os.path.join(result_dir, fn)
                    if rust:
                        if scanned_pages:
                            recolored = recolor_rust_ocr_covers(
                                engine_input, output_path, pages=scanned_pages, dual=".dual." in fn.lower(),
                                alternating=dual_mode == "TB", translated_first=trans_first,
                            )
                            if recolored:
                                log_line(f"Matched OCR cover colors to the scanned background in {fn}.")
                        restored_columns = restore_numeric_columns(
                            engine_input, output_path, dual=".dual." in fn.lower(),
                            alternating=dual_mode == "TB", translated_first=trans_first, pages=digital,
                        )
                        if restored_columns:
                            log_line(f"Restored {restored_columns} numeric list column(s) in {fn}.")
                    if rust and translate_table_text and not rust_persian:
                        from aidea_pdf_tables import fit_translated_table_cells
                        fitted_cells = fit_translated_table_cells(
                            engine_input, output_path, dual=".dual." in fn.lower(),
                            alternating=dual_mode == "TB", translated_first=trans_first, pages=digital,
                        )
                        if fitted_cells:
                            log_line(f"Reflowed {fitted_cells} overflowing table cell(s) in {fn}.")
                    if ".dual." in fn.lower():
                        try:
                            restored = restore_dual_text_markup(
                                engine_input, output_path, dual_mode == "TB", trans_first,
                            )
                            if restored:
                                log_line(f"Restored {restored} embedded text annotations to the original side in {fn}.")
                        except (OSError, RuntimeError, ValueError) as err:
                            detail = f"Could not restore embedded text annotations in {fn}: {err}"
                            log_line(detail)
                            error_lines = [*error_lines, detail]
                            errors.count += 1
                    try:
                        updated = repair_math_delimiters(output_path)
                    except (ImportError, OSError, RuntimeError, ValueError) as err:
                        log_line(f"Could not restore TeX Unicode mappings in {fn}: {err}")
                        continue
                    if updated:
                        log_line(f"Restored Unicode mappings for {updated} TeX delimiter font(s) in {fn}.")
            if proxy is not None:
                proxy.ensure_complete()
            from aidea_pdf_pipeline import finalize_output, publish_outputs
            if no_mono:
                output_files = [name for name in output_files if ".mono." not in name]
            for kind, required in (("mono", not no_mono), ("dual", not no_dual)):
                count = sum(fn.lower().endswith(f".{kind}.pdf") for fn in output_files)
                if count != int(required):
                    raise ValueError(f"Missing or unexpected {kind} PDF artifact")
            receipts = {}
            for name in output_files:
                receipts[name] = finalize_output(
                    engine_input, Path(result_dir) / name, dual=name.lower().endswith(".dual.pdf"),
                    alternating=dual_mode == "TB", translated_first=trans_first, log=log_line,
                )
            artifacts = [Path(result_dir) / name for name in output_files]
            if save_glossary and not disable_glossary:
                import hashlib
                for glossary in Path(result_dir).glob("*.glossary.csv"):
                    if glossary.is_symlink() or not glossary.is_file() or not glossary.stat().st_size:
                        continue
                    with glossary.open("rb") as data:
                        receipts[glossary.name] = {
                            "size": glossary.stat().st_size,
                            "sha256": hashlib.file_digest(data, "sha256").hexdigest(),
                        }
                    artifacts.append(glossary)
            if rust:
                publish_outputs(artifacts, output_dir)
            done_data = make_progress(
                "done", 100, "Translation complete", outputFiles=[p.name for p in artifacts],
                outputReceipts=receipts, logFile=log_file, stage="done",
            )
            if _is_persian_layout_target(target_lang):
                corrected = sum(row[0] for row in persian_pages.values())
                skipped = sum(row[1] for row in persian_pages.values())
                done_data["persianLayout"] = {"corrected": corrected, "skipped": skipped}
                if skipped or not corrected:
                    affected = build_pages_spec(p for p, (_, skipped) in persian_pages.items() if skipped)
                    detail = (f"Persian RTL layout: {corrected} paragraph(s) corrected; "
                              f"{skipped} left in native layout"
                              f"{' on pages ' + affected if affected else ''}. Inspect the translated PDF."
                              if persian_pages else "No Persian RTL layout report; inspect the translated PDF.")
                    error_lines = [*error_lines, detail]
                    errors.count += 1
                    log_line(detail)
            if overlay_changes > 0:
                done_data["detail"] = f"Overlay-translated {overlay_changes} residual text region(s)."
            if translation_stats:
                done_data["translationStats"] = translation_stats
            if nonzero_warning_stats:
                done_data["warningCount"] = warning_count
                done_data["warningStats"] = nonzero_warning_stats
            # Warn if pdf2zh_next logged ERROR lines (e.g. API failures)
            if error_lines:
                done_data["errorCount"] = errors.count
                done_data["errorLines"] = error_lines
                done_data["hasErrors"] = True
            write_progress(progress_file, done_data)
        else:
            last_line = _sanitize_text(tail_lines[-1], max_len=220) if tail_lines else ""
            detail = "\n".join(_sanitize_log_line(x, max_len=500) for x in tail_lines).strip()
            message = f"Translation failed (exit code: {returncode})"
            if last_line:
                message = f"{message}: {last_line}"
            write_progress(progress_file, make_progress(
                "error", last_pct,
                message,
                error=f"exit_code_{returncode}",
                errorDetail=detail,
                logFile=log_file,
                stage="error",
            ))
            sys.exit(returncode)
    except IncompleteTranslation as err:
        log_line(str(err))
        write_progress(progress_file, make_progress(
            "error", 0, str(err), error="incomplete_translation",
            errorDetail=err.reason, logFile=log_file, stage="error",
        ))
        sys.exit(1)
    except Exception as err:
        err_text = _sanitize_log_line(f"{type(err).__name__}: {err}")
        log_line(f"Unhandled error: {err_text}")
        write_progress(progress_file, make_progress(
            "error", 0,
            f"Bridge error: {err_text}",
            error="bridge_exception",
            errorDetail=err_text,
            logFile=log_file,
            stage="error",
        ))
        raise
    finally:
        # Never leave the engine running against a proxy that is going away.
        if proc is not None and proc.poll() is None:
            try:
                proc.terminate()
            except Exception:
                pass
        if proxy:
            proxy.stop()
        if patch_dir:
            try:
                shutil.rmtree(patch_dir, ignore_errors=True)
            except Exception:
                pass
        shutil.rmtree(ocr_stage, ignore_errors=True)


if __name__ == "__main__":
    main()
