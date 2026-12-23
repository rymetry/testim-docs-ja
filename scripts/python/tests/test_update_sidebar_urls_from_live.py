"""``testim_parity.pipeline.update_sidebar_urls_from_live`` unit tests (Phase 5)。

mjs ``scripts/__tests__/update_sidebar_urls.test.mjs`` の behavioral 等価。
"""

from __future__ import annotations

import itertools
import json
import re
from pathlib import Path
from typing import Any

import httpx
import pytest

from testim_parity.pipeline import update_sidebar_urls_from_live as mod
from testim_parity.pipeline.update_sidebar_urls_from_live import (
    build_output,
    extract_urls,
    normalize_url,
    parse_existing_status_map,
)
from testim_parity.sidebar import parse_sidebar_sections

# ----------------------------------------------------------------------
# normalize_url
# ----------------------------------------------------------------------


@pytest.mark.parametrize(
    "url",
    [
        "https://example.com/docs/foo",
        "https://help.testim.io/docs/testim-overview",
        "https://docs.tricentis.com/testim/content/overview/a.html",
        None,
        "",
        "/docs/testim-overview",
    ],
)
def test_normalize_url_rejects_non_testim(url: str | None) -> None:
    assert normalize_url(url) is None


def test_normalize_url_accepts_tricentis() -> None:
    u = "https://docs.tricentis.com/testim/content/overview/testim-overview/index.htm"
    assert normalize_url(u) == u


# ----------------------------------------------------------------------
# parse_existing_status_map
# ----------------------------------------------------------------------


def test_parse_check_lupe_status() -> None:
    text = "- ✅🔍 https://docs.tricentis.com/testim/content/overview/testim-overview/index.htm\n"
    out = parse_existing_status_map(text)
    assert (
        out["https://docs.tricentis.com/testim/content/overview/testim-overview/index.htm"]
        == "✅🔍"
    )


def test_parse_check_status() -> None:
    text = "- ✅ https://docs.tricentis.com/testim/content/overview/testim-overview/index.htm\n"
    out = parse_existing_status_map(text)
    assert (
        out["https://docs.tricentis.com/testim/content/overview/testim-overview/index.htm"] == "✅"
    )


def test_parse_pending_status() -> None:
    url = "https://docs.tricentis.com/testim/content/overview/testim-overview/index.htm"
    assert parse_existing_status_map(f"## Overview（概要）\n- ⏳ {url}\n") == {url: "⏳"}


def test_parse_empty_string() -> None:
    assert len(parse_existing_status_map("")) == 0


# ----------------------------------------------------------------------
# extract_urls
# ----------------------------------------------------------------------


def test_extract_urls_basic() -> None:
    html = (
        '<section><a href="https://docs.tricentis.com/testim/content/overview/'
        'testim-overview/index.htm">OV</a></section>'
    )
    assert extract_urls(html) == [
        "https://docs.tricentis.com/testim/content/overview/testim-overview/index.htm"
    ]


def test_extract_urls_dedup() -> None:
    html = (
        '<a href="https://docs.tricentis.com/testim/content/overview/foo.htm">1</a>'
        '<a href="https://docs.tricentis.com/testim/content/overview/foo.htm">2</a>'
    )
    assert len(extract_urls(html)) == 1


def test_extract_urls_ignores_non_docs() -> None:
    assert extract_urls('<a href="https://example.com/page">X</a>') == []


def test_extract_urls_ignores_old_domain() -> None:
    assert extract_urls('<a href="https://help.testim.io/docs/testim-overview">O</a>') == []


# ----------------------------------------------------------------------
# build_output
# ----------------------------------------------------------------------


_SECTIONS = [
    {
        "title": "Overview",
        "urls": ["https://docs.tricentis.com/testim/content/overview/testim-overview/index.htm"],
    }
]


def test_build_output_includes_url() -> None:
    out = build_output(sections=_SECTIONS, status_by_url={}, existing_header="")
    assert "https://docs.tricentis.com/testim/content/overview/testim-overview/index.htm" in out


def test_build_output_default_status_is_check_lupe() -> None:
    out = build_output(sections=_SECTIONS, status_by_url={}, existing_header="")
    expected = "✅🔍 https://docs.tricentis.com/testim/content/overview/testim-overview/index.htm"
    assert expected in out


def test_build_output_preserves_existing_check_status() -> None:
    status = {"https://docs.tricentis.com/testim/content/overview/testim-overview/index.htm": "✅"}
    out = build_output(sections=_SECTIONS, status_by_url=status, existing_header="")
    assert "✅ https://docs.tricentis.com/testim/content/overview/testim-overview/index.htm" in out
    # The ✅🔍 variant must NOT be present for that URL.
    assert (
        "✅🔍 https://docs.tricentis.com/testim/content/overview/testim-overview/index.htm"
        not in out
    )


def test_build_output_keeps_and_counts_pending_pages() -> None:
    (url,) = _SECTIONS[0]["urls"]
    out = build_output(sections=_SECTIONS, status_by_url={url: "⏳"}, existing_header="")
    lines = out.splitlines()
    assert f"- ⏳ {url}" in lines
    assert "- ✅ 翻訳済み: 0個" in lines
    assert "- ⏳ 未翻訳: 1個" in lines
    assert "- ✅🔍 検証済み(frontmatter・keywords・リンク・lint): 0個" in lines
    assert "- ✅   翻訳のみ完了: 0個" in lines


def test_build_output_writes_section_label_in_full_width_parentheses() -> None:
    out = build_output(sections=_SECTIONS, status_by_url={}, existing_header="")
    assert "## Overview（概要）" in out.splitlines()


def test_build_output_global_dedup() -> None:
    dup = [
        {"title": "A", "urls": ["https://docs.tricentis.com/testim/content/overview/foo.htm"]},
        {"title": "B", "urls": ["https://docs.tricentis.com/testim/content/overview/foo.htm"]},
    ]
    out = build_output(sections=dup, status_by_url={}, existing_header="")
    count = out.count("https://docs.tricentis.com/testim/content/overview/foo.htm")
    assert count == 1


# ----------------------------------------------------------------------
# CLI: main() exit behavior via injected fetch
# ----------------------------------------------------------------------


_DOCS = "https://docs.tricentis.com/testim"
_TOC = f"{_DOCS}/Data/Tocs"
_REAL_SIDEBAR = mod._SIDEBAR_URLS_PATH.read_text(encoding="utf-8")


def _toc_files(
    sections: list[tuple[str, list[str]]], section_url: str = "/content/home.htm"
) -> dict[str, str]:
    """``[(section 名, [URL path])]`` を、MadCap が配信する Main.js と chunk にする。"""
    nodes: list[dict[str, Any]] = []
    entries: dict[str, dict[str, list[Any]]] = {}
    index = itertools.count()

    def add(url_path: str, title: str) -> int:
        entry = entries.setdefault(url_path, {"i": [], "t": []})
        entry["i"].append(next(index))
        entry["t"].append(title)
        return int(entry["i"][-1])

    for title, url_paths in sections:
        node = {"i": add(section_url, title), "n": []}
        node["n"] = [{"i": add(url_path, "page")} for url_path in url_paths]
        nodes.append(node)
    main = {"numchunks": 1, "prefix": "Main_Chunk", "tree": {"n": nodes}}
    return {
        f"{_TOC}/Main.js": f"define({json.dumps(main)});",
        f"{_TOC}/Main_Chunk0.js": f"define({json.dumps(entries)});",
    }


def _serve(monkeypatch: pytest.MonkeyPatch, files: dict[str, str]) -> list[str]:
    """``files`` 以外の TOC は 503、TOC 以外は 200 を返す。TOC 以外の要求先を記録して返す。"""
    others: list[str] = []

    def get(url: str, **_kwargs: object) -> httpx.Response:
        if url in files:
            return httpx.Response(200, text=files[url])
        if url.startswith(_TOC):
            return httpx.Response(503)
        others.append(url)
        loc = f"{_DOCS}/content/overview/testim-overview/index.htm"
        return httpx.Response(200, text=f"<urlset><url><loc>{loc}</loc></url></urlset>")

    monkeypatch.setattr(httpx, "get", get)
    return others


@pytest.fixture
def sidebar_path(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    path = tmp_path / "SIDEBAR_URLS.md"
    path.write_text(_REAL_SIDEBAR, encoding="utf-8")
    monkeypatch.setattr(mod, "_SIDEBAR_URLS_PATH", path)
    return path


def test_main_changes_only_the_date_of_the_committed_file_when_toc_is_unchanged(
    sidebar_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    sections = [
        (str(section["english"]), [item["url"].removeprefix(_DOCS) for item in section["items"]])
        for section in parse_sidebar_sections(_REAL_SIDEBAR)
    ]
    _serve(monkeypatch, _toc_files(sections))
    monkeypatch.setattr(mod, "_today_ja", lambda: "2000年1月1日")

    assert mod.main([]) == 0

    expected = re.sub(r"取得日: .+", "取得日: 2000年1月1日", _REAL_SIDEBAR, count=1)
    assert sidebar_path.read_text(encoding="utf-8") == expected


_PAGES = ["/content/overview/a.htm", "/content/overview/b.htm"]
_COMPLETE_TOC = _toc_files([("Home", []), ("Overview", _PAGES)])
_MAIN, _CHUNK = _COMPLETE_TOC


@pytest.mark.parametrize(
    "files",
    [
        {},
        {_MAIN: _COMPLETE_TOC[_MAIN]},
        {**_COMPLETE_TOC, _MAIN: "<html>Maintenance</html>"},
        {**_COMPLETE_TOC, _CHUNK: "define({});"},
        {**_COMPLETE_TOC, _CHUNK: _toc_files([("Home", []), ("Overview", _PAGES[:1])])[_CHUNK]},
        {**_COMPLETE_TOC, _MAIN: _toc_files([("Home", []), ("Overview", _PAGES[:1])])[_MAIN]},
        _toc_files([]),
        _toc_files([("Home", [])]),
        _toc_files([("Overview", [""])]),
        _toc_files([("Overview", ["https://docs.tricentis.com/tosca/content/overview/a.htm"])]),
    ],
    ids=[
        "main-503",
        "chunk-503",
        "main-not-toc",
        "chunk-empty",
        "chunk-lacks-a-page",
        "main-lacks-a-page",
        "no-sections",
        "no-pages",
        "no-document-urls",
        "only-external-pages",
    ],
)
def test_main_keeps_the_file_and_asks_nothing_else_when_toc_is_unusable(
    sidebar_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    files: dict[str, str],
) -> None:
    other_requests = _serve(monkeypatch, files)

    assert mod.main([]) == 1

    assert other_requests == []
    assert "SIDEBAR_URLS.md was not updated" in capsys.readouterr().err
    assert sidebar_path.read_text(encoding="utf-8") == _REAL_SIDEBAR


@pytest.mark.parametrize(
    "files",
    [
        _toc_files(
            [("Overview", ["/content/overview/a.htm#setup", "/content/overview/a.htm#usage"])]
        ),
        _toc_files([("Overview", ["content/overview/a.htm"])]),
        _toc_files([("Overview", [])], section_url="/content/overview/a.htm#setup"),
    ],
    ids=["anchors", "relative", "section-is-an-anchor"],
)
def test_main_lists_a_page_once_however_the_toc_links_to_it(
    sidebar_path: Path, monkeypatch: pytest.MonkeyPatch, files: dict[str, str]
) -> None:
    page = f"{_DOCS}/content/overview/a.htm"
    sidebar_path.write_text(f"## Overview（概要）\n\n- ⏳ {page}\n", encoding="utf-8")
    _serve(monkeypatch, files)

    assert mod.main([]) == 0

    lines = sidebar_path.read_text(encoding="utf-8").splitlines()
    assert [line for line in lines if "https://" in line] == [f"- ⏳ {page}"]


def test_main_keeps_a_page_that_shares_its_path_with_another_product(
    sidebar_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    tosca_page = "https://docs.tricentis.com/tosca/content/overview/a.htm"
    sections = [("Overview", []), ("Guides", [tosca_page])]
    _serve(monkeypatch, _toc_files(sections, section_url="/content/overview/a.htm"))

    assert mod.main([]) == 0

    assert f"{_DOCS}/content/overview/a.htm" in sidebar_path.read_text(encoding="utf-8")


def test_main_keeps_the_file_when_the_output_cannot_be_encoded(
    sidebar_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _serve(monkeypatch, _toc_files([("Overview \ud800", _PAGES)]))

    with pytest.raises(UnicodeEncodeError):
        mod.main([])

    assert sidebar_path.read_text(encoding="utf-8") == _REAL_SIDEBAR


def test_main_writes_output_from_toc(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    sidebar_path = tmp_path / "SIDEBAR_URLS.md"
    monkeypatch.setattr(mod, "_SIDEBAR_URLS_PATH", sidebar_path)

    def fake_toc() -> dict[str, list[dict[str, object]]]:
        return {
            "sections": [
                {
                    "title": "Overview",
                    "pages": [
                        {
                            "url": (
                                "https://docs.tricentis.com/testim/content/"
                                "overview/testim-overview/index.htm"
                            )
                        }
                    ],
                }
            ]
        }

    monkeypatch.setattr(mod, "fetch_toc_data", fake_toc)

    # resolve_url: pipeline may resolve each page url via madcap_toc.resolve_url.
    monkeypatch.setattr(mod, "resolve_url", lambda u: u)

    exit_code = mod.main([])
    assert exit_code == 0
    assert sidebar_path.exists()
    content = sidebar_path.read_text(encoding="utf-8")
    assert "testim-overview" in content
    assert "## Overview" in content


def test_main_omits_external_links_from_list_and_counts(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    sidebar_path = tmp_path / "SIDEBAR_URLS.md"
    monkeypatch.setattr(mod, "_SIDEBAR_URLS_PATH", sidebar_path)
    monkeypatch.setattr(
        mod,
        "fetch_toc_data",
        lambda: {
            "sections": [
                {
                    "title": "Overview",
                    "pages": [
                        {"url": "/content/overview/testim-overview.htm"},
                        {"url": "https://security.tricentis.com/"},
                        {"url": "https://[broken]/"},
                        {"url": ""},
                        {"url": "___"},
                    ],
                }
            ]
        },
    )

    assert mod.main([]) == 0

    lines = sidebar_path.read_text(encoding="utf-8").splitlines()
    assert [line for line in lines if "https://" in line] == [
        "- ✅🔍 https://docs.tricentis.com/testim/content/overview/testim-overview.htm"
    ]
    assert "総数: 1 URL" in lines
    assert "- ✅ 翻訳済み: 1個" in lines
    assert "- ✅🔍 検証済み(frontmatter・keywords・リンク・lint): 1個" in lines
    assert "Total unique URLs: 1\n" in capsys.readouterr().out
