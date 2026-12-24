"""``literals`` の unit test。各正規化は、外すと誤検知が出る実ページの形で確認する。"""

from __future__ import annotations

import pytest

from testim_parity.literals import number_counts


@pytest.mark.parametrize(
    ("en", "ja"),
    [
        pytest.param("5. enter a value", "値を入力します", id="list numbering is not content"),
        pytest.param(
            "the demo project here - https://x.example/a3/01 all you",
            "こちらのデモプロジェクトで",
            id="urls are compared as invariant tokens",
        ),
        pytest.param("information: &#x9;• status", "情報: status", id="double-escaped entity"),
        pytest.param("3rd party apps", "サードパーティアプリ", id="3rd party"),
        pytest.param("exceeds 16 million addresses", "1600 万アドレスを超える", id="million"),
    ],
)
def test_spellings_that_differ_without_a_number_difference(en: str, ja: str) -> None:
    assert number_counts(en) == number_counts(ja)


def test_counts_each_occurrence() -> None:
    assert number_counts("files up to 25mb, 25mb each, 3 files") == {"25": 2, "3": 1}


def test_decimals_and_versions_are_one_number() -> None:
    assert number_counts("2.5 seconds on version 10.0.1") == {"2.5": 1, "10.0.1": 1}


def test_japanese_text_after_a_url_is_still_read() -> None:
    assert number_counts("https://x.example/a3。上限は500です") == {"500": 1}
