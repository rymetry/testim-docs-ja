from __future__ import annotations

import pytest

from testim_parity.literals import code_words, number_counts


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
        pytest.param("up to 1,500,000 runs", "最大 1500000 回", id="thousands separator"),
        pytest.param("exceeds 16 million addresses", "1600 万アドレスを超える", id="million"),
        pytest.param("exceeds 16 million addresses", "16000000 アドレスを超える", id="digits"),
        pytest.param("1.5 million users", "150 万ユーザー", id="decimal million"),
    ],
)
def test_spellings_that_differ_without_a_number_difference(en: str, ja: str) -> None:
    assert number_counts(en) == number_counts(ja)


@pytest.mark.parametrize(
    ("en", "ja"),
    [
        pytest.param("up to 500 runs", "最大 1,500 回", id="added thousands"),
        pytest.param("exceeds 16 million addresses", "1600 アドレスを超える", id="lost scale"),
    ],
)
def test_wrong_number_is_missing(en: str, ja: str) -> None:
    assert number_counts(en) - number_counts(ja)


def test_comma_separated_list_is_not_one_number() -> None:
    assert number_counts("tests 1,2,300") == {"1": 1, "2": 1, "300": 1}


def test_counts_each_occurrence() -> None:
    assert number_counts("files up to 25mb, 25mb each, 3 files") == {"25": 2, "3": 1}


def test_decimals_and_versions_are_one_number() -> None:
    assert number_counts("2.5 seconds on version 10.0.1") == {"2.5": 1, "10.0.1": 1}


def test_japanese_text_after_a_url_is_still_read() -> None:
    assert number_counts("https://x.example/a3。上限は500です") == {"500": 1}


@pytest.mark.parametrize(
    ("en", "ja"),
    [
        pytest.param('driver.get("a")', "driver.get('a')", id="double quote"),
        pytest.param("cookies = [{name: 'x'}]", "cookies = [{'name': 'x'}]", id="single quote"),
        pytest.param("--suite \u201cA\u201d", '--suite "A"', id="curly quote"),
        pytest.param("return x\n", "return x;\n", id="semicolon"),
        pytest.param("map(x => x.id)", "map((x) => x.id)", id="parenthesis"),
        pytest.param("[{a: 1}, {b: 2}]", "[\n  {a: 1},\n  {b: 2},\n]", id="trailing comma"),
        pytest.param("x=y+1", "x = y + 1", id="spacing"),
        pytest.param("run() // prints it", "run() // \u51fa\u529b\u3059\u308b", id="comment"),
        pytest.param("run() // in/out", "run() //入力/出力", id="comment without a space"),
        pytest.param(
            "testim \u00a7\u00a7\u00a7LINEBREAK\u00a7\u00a7\u00a7\n  --token x",
            "testim \\\n  --token x",
            id="english line continuation",
        ),
    ],
)
def test_code_that_differs_only_in_form(en: str, ja: str) -> None:
    assert code_words(en) == code_words(ja)


@pytest.mark.parametrize(
    ("right", "wrong"),
    [
        pytest.param("testim --label a", "testim --lable a", id="flag"),
        pytest.param("npm i @testim/testim-cli", "npm i @testim/testim -cli", id="split word"),
        pytest.param("a && b", "a & b", id="operator"),
        pytest.param("f(a, b)", "f(a b)", id="argument comma"),
        pytest.param("testim \\\n  --token x", "testim \n  --token x", id="line continuation"),
        pytest.param("x[0]", "x{0}", id="square and curly brackets"),
        pytest.param("url: 'https://a.example/b'", "url: 'https://a.example/c'", id="url"),
        pytest.param("find('//XCUIElementTypeApp')", "find('//XCUIElementTypeAp')", id="xpath"),
        pytest.param('//*[@id="x"]', '//*[@id="y"]', id="xpath at line start"),
        pytest.param(
            "--report-file //qa_fs-01.example/reports --label a",
            "--report-file //qa_fs-01.example/reports --lable a",
            id="flag after a network path",
        ),
        pytest.param("//div[1]/span", "//div[1]/a", id="element xpath at line start"),
    ],
)
def test_wrong_code_is_visible(right: str, wrong: str) -> None:
    assert code_words(right) != code_words(wrong)
