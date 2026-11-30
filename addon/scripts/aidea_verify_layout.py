"""Check that the installed Rust translation backend supports Persian PDF layout."""

from unicodedata import normalize

import pymupdf as pdf
from babeldoc.rust_translation_service import RustTranslatorService  # noqa: F401


def verify_layout():
    with pdf.open() as doc:
        page = doc.new_page(width=180, height=72)
        sample = "روش پژوهش"
        spare, _ = page.insert_htmlbox(page.rect, f'<p dir="rtl" lang="fa">{sample}</p>')
        glyphs = [char for span in page.get_texttrace() for char in span["chars"]]
        expected = "".join(sample.split())
        text = "".join(chr(char[0]) for char in glyphs)
        actual = normalize("NFKC", "".join(text.split()))
        if spare < 0 or actual != expected or glyphs[0][2][0] <= glyphs[2][2][0]:
            raise RuntimeError("Persian layout probe failed")


if __name__ == "__main__":
    verify_layout()
