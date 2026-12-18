"""Page routing and output assembly for the Rust-backed PDF engine."""

from contextlib import ExitStack
from importlib.metadata import PackageNotFoundError, version
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import shutil

import pymupdf as pdf


def uses_rust_engine():
    try:
        major, minor, *_ = version("babeldoc").split(".")
    except PackageNotFoundError:
        return False
    return (int(major), int(minor)) >= (0, 7)


def translation_partitions(total, selected, scanned):
    pages = set(range(1, total + 1)) if selected is None else set(selected)
    digital, ocr = pages - scanned, pages & scanned
    return [(sorted(group), scan) for group, scan in ((digital, False), (ocr, True)) if group]


def merge_glossaries(paths, destination):
    import csv

    source_terms = set()
    with destination.open("w", encoding="utf-8-sig", newline="") as output:
        writer = csv.writer(output)
        fields = None
        for path in paths:
            with path.open(encoding="utf-8-sig", newline="") as terms:
                reader = csv.reader(terms)
                header = next(reader, [])
                if not header:
                    continue
                if fields is None:
                    fields = header
                    writer.writerow(fields)
                if header != fields:
                    raise ValueError("Glossary columns changed between translation passes")
                for row in reader:
                    if row and row[0] not in source_terms:
                        writer.writerow(row)
                        source_terms.add(row[0])


def assemble_outputs(source, passes, destination, *, mono, dual, alternating, save_glossary):
    """Validate all full-page outputs before making any of them visible to Zotero."""
    stage = Path(passes[0][0]).parent / "assembled"
    stage.mkdir(exist_ok=True)
    owners = {number - 1: index for index, (_, pages) in enumerate(passes) for number in pages}
    staged = []
    with pdf.open(source) as original:
        for kind, enabled in (("mono", mono), ("dual", dual)):
            if not enabled:
                continue
            pair_size = 2 if kind == "dual" and alternating else 1
            expected = len(original) * pair_size
            with ExitStack() as stack:
                paths = [list(Path(folder).glob(f"*.{kind}.pdf")) for folder, _ in passes]
                if any(len(files) != 1 for files in paths):
                    raise ValueError(f"Expected one {kind} PDF from every translation pass")
                artifacts = [stack.enter_context(pdf.open(files[0])) for files in paths]
                if any(len(doc) != expected for doc in artifacts):
                    raise ValueError(f"Could not match {kind} PDF pages to the input document")
                name = paths[0][0].name
                if len(artifacts) == 1:
                    shutil.copyfile(paths[0][0], stage / name)
                else:
                    combined = stack.enter_context(pdf.open())
                    page_links = []
                    for index in range(expected):
                        artifact = artifacts[owners.get(index // pair_size, 0)]
                        page_links.append(artifact[index].get_links())
                        combined.insert_pdf(artifact, from_page=index, to_page=index, links=False)
                    for page, links in zip(combined, page_links, strict=True):
                        for link in links:
                            if link["kind"] in (pdf.LINK_URI, pdf.LINK_GOTO) and link.get("page", 0) >= 0:
                                page.insert_link(link)
                    combined.set_metadata(artifacts[0].metadata)
                    outline = artifacts[0].get_toc(simple=False)
                    if outline:
                        combined.set_toc(outline)
                    labels = artifacts[0].get_page_labels()
                    if labels:
                        combined.set_page_labels(labels)
                    combined.save(stage / name, deflate=True, garbage=3)
                staged.append(stage / name)
    if save_glossary:
        terms = [p for folder, _ in passes for p in Path(folder).glob("*.glossary.csv")]
        if terms:
            glossary = stage / terms[0].name
            merge_glossaries(terms, glossary)
            staged.append(glossary)
    return publish_outputs(staged, destination)


def publish_outputs(staged, destination):
    # The final directory may be on a different volume than the task folder.
    # Copy to a sibling staging directory so the final rename is atomic.
    published = []
    with TemporaryDirectory(prefix=".aidea-pdf-", dir=destination) as pending:
        pending = Path(pending)
        previous = pending / "previous"
        previous.mkdir()
        for path in staged:
            shutil.copyfile(path, pending / path.name)
            original = Path(destination) / path.name
            if original.exists():
                shutil.copy2(original, previous / path.name)
        try:
            for path in staged:
                os.replace(pending / path.name, Path(destination) / path.name)
                published.append(path)
        except OSError:
            for path in reversed(published):
                original = Path(destination) / path.name
                backup = previous / path.name
                if backup.exists():
                    os.replace(backup, original)
                else:
                    original.unlink()
            raise
    return [path.name for path in published if path.suffix == ".pdf"]


def restore_navigation(source, target, *, transforms=None, dual=False, alternating=False, translated_first=False):
    """Restore navigation after page assembly, when every destination exists.

    Links and outlines from get_links / get_toc use the visible page system.
    A bilingual document links to the original side or original alternating page.
    """
    paired = dual and alternating
    if len(target) != len(source) * (2 if paired else 1):
        raise ValueError("Output page count does not match the original PDF")
    transforms = transforms or {}

    def number(i):
        return i * 2 + int(translated_first) if paired else i

    def matrix(i):
        if i in transforms:
            return transforms[i]
        if not dual or paired:
            return pdf.Identity
        rect, page = source[i].rect, target[number(i)].rect
        return pdf.Matrix(1, 0, 0, 1, page.width - rect.width if translated_first else 0,
                          (page.height - rect.height) / 2)

    def remap(link):
        mapped = {k: v for k, v in link.items() if k not in ("xref", "id")}
        if link.get("kind") == pdf.LINK_GOTO:
            dest = link.get("page", -1)
            if not isinstance(dest, int) or not 0 <= dest < len(source):
                return None
            point = link.get("to")
            mapped.update(page=number(dest), to=(point * matrix(dest)
                          if isinstance(point, pdf.Point) else pdf.Point(0, 0)))
        elif link.get("kind") != pdf.LINK_URI:
            return None
        return mapped

    def key(link):
        return (link.get("kind"), link.get("page"), link.get("uri"),
                tuple(round(val, 1) for val in link["from"]))

    changed = False
    for i, original in enumerate(source):
        links = original.get_links()
        if not links:
            continue
        page = target[number(i)]
        known = {key(link) for link in page.get_links()}
        for link in links:
            mapped = remap(link)
            if not mapped:
                continue
            rect = (link["from"] * matrix(i)) & page.rect
            if rect.is_empty:
                continue
            mapped["from"] = rect
            if key(mapped) not in known:
                page.insert_link(mapped)
                known.add(key(mapped))
                changed = True

    labels = source.get_page_labels()
    if labels:
        if paired:
            labels = [
                dict(startpage=2 * i + side, prefix=page.get_label(), style="", firstpagenum=1)
                for i, page in enumerate(source) for side in range(2)
            ]
        if labels != target.get_page_labels():
            target.set_page_labels(labels)
            changed = True
    toc = source.get_toc(simple=False)
    if toc:
        restored = []
        for level, title, page, dest in toc:
            mapped = remap(dest)
            if mapped:
                restored.append([level, title, mapped.get("page", -2) + 1, mapped])
            else:
                restored.append([level, title, number(page - 1) + 1 if 0 < page <= len(source) else -1])
        target.set_toc(restored, collapse=0)
        changed = True
    return changed


def finalize_output(source_path, output_path, *, dual, alternating, translated_first, log):
    """Validate the *final* postprocessed file and return its immutable delivery identity."""
    import hashlib

    path = Path(output_path)
    if path.is_symlink() or not path.is_file():
        raise ValueError("Missing PDF artifact")
    with pdf.open(source_path) as source:
        expected = len(source) * (2 if dual and alternating else 1)
        with TemporaryDirectory(dir=path.parent, prefix=".aidea-navigation-") as temp:
            staged = Path(temp) / path.name
            with pdf.open(path) as output:
                if (not output.is_pdf or output.needs_pass or output.is_repaired
                        or not len(output) or len(output) != expected):
                    raise ValueError(f"Invalid or incomplete PDF ({path.name})")
                try:
                    if restore_navigation(source, output, dual=dual, alternating=alternating,
                                          translated_first=translated_first):
                        output.save(staged, deflate=True, garbage=3)
                except (RuntimeError, TypeError, ValueError, IndexError, KeyError) as exc:
                    # A broken outline must never replace an otherwise valid artifact.
                    staged.unlink(missing_ok=True)
                    log("Could not fully restore PDF navigation: " + type(exc).__name__)
            if staged.exists():
                os.replace(staged, path)
    with pdf.open(path) as result:
        if (not result.is_pdf or result.needs_pass or result.is_repaired or len(result) != expected):
            raise ValueError(f"Invalid or incomplete PDF ({path.name})")
        for page in result:
            if page.rect.is_empty or page.rect.is_infinite:
                raise ValueError(f"Invalid page geometry in {path.name}")
            # Force MuPDF to parse the actual page streams at bounded resolution.
            scale = min(1, 64 / max(page.rect.width, page.rect.height))
            page.get_pixmap(matrix=pdf.Matrix(scale, scale), alpha=False)
    with path.open("rb") as stream:
        return {"size": path.stat().st_size, "pages": expected,
                "sha256": hashlib.file_digest(stream, "sha256").hexdigest()}
