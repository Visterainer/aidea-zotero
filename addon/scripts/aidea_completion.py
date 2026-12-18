"""Completion checks and private, resumable per-document translation segments."""

import hashlib
import json
import os
import tempfile
from pathlib import Path


class IncompleteTranslation(ValueError):
    """Provider did not finish a usable translation. Never echo request/response data."""

    def __init__(self, reason):
        self.reason = reason
        super().__init__(f"Incomplete translation ({reason}). Output was not delivered.")


def _check_status(data, *, streaming=False):
    if not isinstance(data, dict):
        raise IncompleteTranslation("invalid_response")
    kind = data.get("type")
    if data.get("error") or kind in ("error", "response.failed", "response.error"):
        raise IncompleteTranslation("provider_error")
    if kind in ("response.incomplete", "response.cancelled", "response.refusal.delta",
                "response.refusal.done", "refusal") or data.get("incomplete_details"):
        raise IncompleteTranslation("incomplete")
    status = data.get("status")
    if status and status != "completed" and not (streaming and status in ("in_progress", "queued")):
        raise IncompleteTranslation("incomplete")
    if "stop_reason" in data and data["stop_reason"] not in ("end_turn", "stop_sequence", "stop"):
        raise IncompleteTranslation("length" if data["stop_reason"] == "max_tokens" else "stopped")
    for output in data.get("output") or ():
        if not isinstance(output, dict):
            raise IncompleteTranslation("invalid_response")
        if output.get("status") in ("incomplete", "failed", "cancelled"):
            raise IncompleteTranslation("incomplete")
        if any(isinstance(part, dict) and part.get("type") == "refusal"
               for part in output.get("content") or ()):
            raise IncompleteTranslation("refusal")
    for choice in data.get("choices") or ():
        if not isinstance(choice, dict):
            raise IncompleteTranslation("invalid_response")
        message = choice.get("message") or choice.get("delta") or {}
        if not isinstance(message, dict) or message.get("refusal"):
            raise IncompleteTranslation("refusal")
        if "finish_reason" not in choice:
            continue  # Some compatibility APIs omit this field on non-streamed replies.
        reason = choice["finish_reason"]
        if reason is None and streaming:
            continue
        if reason not in ("stop", "end_turn", "stop_sequence", "STOP"):
            if reason in ("length", "max_tokens", "MAX_TOKENS"):
                raise IncompleteTranslation("length")
            raise IncompleteTranslation("content_filter" if reason == "content_filter" else "stopped")


def checked_json(raw):
    try:
        data = json.loads(raw)
        _check_status(data)
        return data
    except IncompleteTranslation:
        raise
    except (TypeError, ValueError, AttributeError) as exc:
        raise IncompleteTranslation("invalid_response") from exc


def checked_responses(raw, extract_json, extract_stream):
    if raw.lstrip().startswith("{"):
        return extract_json(checked_json(raw))
    complete = False
    for line in raw.splitlines():
        if not line.strip().startswith("data:"):
            continue
        payload = line.strip()[5:].strip()
        if not payload or payload == "[DONE]":
            continue
        try:
            event = json.loads(payload)
            _check_status(event, streaming=True)
            if event.get("type") == "response.completed":
                _check_status(event.get("response", {}))
                complete = True
        except IncompleteTranslation:
            raise
        except (TypeError, ValueError, AttributeError) as exc:
            raise IncompleteTranslation("invalid_stream") from exc
    if not complete:
        raise IncompleteTranslation("stream_interrupted")
    return extract_stream(raw)


def validate_segment(text, payload):
    if not isinstance(text, str) or not text.strip():
        raise IncompleteTranslation("empty_output")
    if (payload.get("response_format") or {}).get("type") in ("json_object", "json_schema"):
        try:
            value = json.loads(text)
        except ValueError as exc:
            raise IncompleteTranslation("invalid_json") from exc
        if not isinstance(value, (list, dict)) or not value:
            raise IncompleteTranslation("empty_json")
    return text


def _digest(obj):
    return hashlib.sha256(json.dumps(obj, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


class SegmentCache:
    """Scoped to a private input snapshot. A new job always starts empty.

    Keys contain no tokens, local proxy ports or plaintext prompts. Values can
    contain document text so use restrictive permissions, atomic writes and
    the same lifetime as the snapshot. Never consult the engine's shared DB.
    """

    def __init__(self, directory, task):
        self.root = Path(directory)
        self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
        if self.root.is_symlink():
            raise OSError("Invalid checkpoint directory")
        with open(task["pdfPath"], "rb") as source:
            source_id = hashlib.file_digest(source, "sha256").hexdigest()
        proxy = task.get("oauthProxy", {})
        self.namespace = _digest([
            "aidea-segments-v1", source_id,
            {k: task.get(k) for k in ("providerId", "modelId", "sourceLang", "targetLang",
                                     "protectAuthorBlock", "disableGlossary", "translateTableText",
                                     "disableRichTextTranslate", "ocr", "autoOcr")},
            {k: proxy.get(k) for k in ("provider", "apiBase", "accountId", "projectId",
                                       "reasoningEffort", "reasoningWire", "supportedEndpoints")},
        ])

    def _path(self, payload):
        return self.root / (_digest([self.namespace, payload]) + ".json")

    def get(self, payload):
        path = self._path(payload)
        try:
            if path.is_symlink() or path.stat().st_size > 4_194_304:
                return None
            data = json.loads(path.read_text(encoding="utf-8"))
            text = data["text"]
            if data["digest"] == _digest([path.stem, text]):
                return validate_segment(text, payload)
        except (OSError, ValueError, TypeError, KeyError):
            pass
        return None

    def put(self, payload, text):
        validate_segment(text, payload)
        path = self._path(payload)
        record = {"text": text, "digest": _digest([path.stem, text])}
        tmp = None
        try:
            with tempfile.NamedTemporaryFile("w", dir=self.root, encoding="utf-8", delete=False) as out:
                tmp = out.name
                json.dump(record, out, ensure_ascii=False)
            os.replace(tmp, path)
        finally:
            if tmp:
                Path(tmp).unlink(missing_ok=True)
