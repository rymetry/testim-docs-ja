"""全ページのコードと数値を 1 か所ずつ書き換え、検査が見逃すものを数える (issue #488)。"""

from __future__ import annotations

import re
from collections.abc import Iterator
from typing import Any

import pytest
from bs4 import BeautifulSoup

from testim_parity.align import align_segments
from testim_parity.html_structure import compare_html_structure
from testim_parity.ja_render import render_ja_markdown
from testim_parity.literals import number_counts
from testim_parity.preprocess_en import preprocess_en_html
from testim_parity.project import (
    DOCS_DIR,
    ROOT_DIR,
    file_path_to_slug,
    find_md_files,
    read_doc_file,
)
from testim_parity.segments_en import (
    CALLOUT_NORMALIZATION_SLUGS,
    extract_segments_from_document_html,
)
from testim_parity.segments_shared import is_gate_eligible

pytestmark = pytest.mark.recall

_SNAPSHOTS = ROOT_DIR / "snapshots" / "en" / "content"


def _pages() -> Iterator[tuple[str, str, str]]:
    for path in find_md_files(DOCS_DIR):
        slug = file_path_to_slug(path)
        raw = (_SNAPSHOTS / f"{slug}.html").read_bytes().decode("utf-8")
        yield (
            slug,
            preprocess_en_html(raw, slug=slug),
            render_ja_markdown(read_doc_file(path)["body"]),
        )


def _with_one_number_changed(ja_text: str, number: str) -> str:
    """``number`` を 1 か所だけ別の数値にする。URL や別の数値の一部は回数が変わらないので避ける。"""
    before = number_counts(ja_text)
    for found in re.finditer(re.escape(number), ja_text):
        changed = f"{ja_text[: found.end()]}7{ja_text[found.end() :]}"
        if number_counts(changed)[number] == before[number] - 1:
            return changed
    raise AssertionError(f"cannot change {number} in {ja_text}")


def _gate_segments(html: str, slug: str | None = None) -> list[dict[str, Any]]:
    segments = extract_segments_from_document_html(
        html, slug, CALLOUT_NORMALIZATION_SLUGS if slug else None
    )
    return [s for s in segments if is_gate_eligible(s["segmentKind"])]


def test_changed_number_is_missed_only_where_japanese_repeats_it() -> None:
    missed: list[tuple[str, str, str]] = []
    repeated: list[tuple[str, str, str]] = []
    changed = 0
    for slug, en_html, ja_html in _pages():
        en_segments, ja_segments = _gate_segments(en_html, slug), _gate_segments(ja_html)
        changes: dict[int, tuple[str, str, str]] = {}
        for index, (en, ja) in enumerate(zip(en_segments, ja_segments, strict=True)):
            en_numbers = number_counts(en["textNorm"])
            if not en_numbers:
                continue
            number = next(iter(en_numbers))
            changes[index] = (slug, number, ja["textNorm"])
            if number_counts(ja["textNorm"])[number] > en_numbers[number]:
                repeated.append(changes[index])
            text = _with_one_number_changed(ja["textNorm"], number)
            en_segments[index] = {**en, "sourceFingerprint": f"en-{index}"}
            ja_segments[index] = {**ja, "sourceFingerprint": f"ja-{index}", "textNorm": text}
        if not changes:
            continue
        changed += len(changes)
        diffs = align_segments(en_segments, ja_segments, slug=slug)["diffs"]
        reported = {
            d[side] for d in diffs for side in ("enSourceFingerprint", "jaSourceFingerprint")
        }
        missed += [
            change
            for index, change in changes.items()
            if reported.isdisjoint({f"en-{index}", f"ja-{index}"})
        ]
    assert changed > 400
    assert missed == repeated


def _with_one_word_mistyped(code: str) -> str:
    """``//`` コメントのない最初の行で、英単語の隣り合う 2 文字を入れ替える。"""
    start = 0
    for line in code.splitlines(keepends=True):
        word = re.search(r"(?!([A-Za-z])\1)[A-Za-z]{2}", line)
        if word and not re.search(r"(^|\s)//", line):
            at = start + word.start()
            return f"{code[:at]}{code[at + 1]}{code[at]}{code[at + 2 :]}"
        start += len(line)
    raise AssertionError(f"no word to mistype in {code}")


def test_mistyped_word_is_caught_in_every_code_block() -> None:
    mistyped = 0
    for slug, en_html, ja_html in _pages():
        soup = BeautifulSoup(ja_html, "lxml")
        blocks = [pre for pre in soup.find_all("pre") if pre.find_parent("table") is None]
        if not blocks:
            continue
        for pre in blocks:
            pre.string = _with_one_word_mistyped(pre.get_text())
        mistyped += len(blocks)
        reported = [
            issue["detail"].split(":")[0]
            for issue in compare_html_structure(en_html, str(soup), slug=slug)
            if issue["type"] == "code-block-content-mismatch"
        ]
        assert reported == [f"コードブロック #{n}" for n in range(1, len(blocks) + 1)], slug
    assert mistyped > 180
