"""``testim_parity.pipeline.update_sidebar_urls_from_live`` unit tests (Phase 5)。

mjs ``scripts/__tests__/update_sidebar_urls.test.mjs`` の behavioral 等価。
"""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

import httpx
import pytest

from testim_parity.pipeline import update_sidebar_urls_from_live as mod
from testim_parity.pipeline.update_sidebar_urls_from_live import (
    build_output,
    extract_urls,
    normalize_url,
    parse_existing_status_map,
)

# ----------------------------------------------------------------------
# normalize_url
# ----------------------------------------------------------------------


@pytest.mark.parametrize(
    "url",
    [
        "https://example.com/docs/foo",
        "https://help.testim.io/docs/testim-overview",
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


def test_parse_ignores_non_matching() -> None:
    text = (
        "## Overview（概要）\n"
        "- ⏳ https://docs.tricentis.com/testim/content/overview/testim-overview/index.htm\n"
    )
    assert len(parse_existing_status_map(text)) == 0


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


_OVERVIEW_URL = "https://docs.tricentis.com/testim/content/overview/testim-overview/index.htm"
_CHANGELOG_URL = "https://docs.tricentis.com/testim/content/overview/changelog.htm"

# 手で整えた docs/SIDEBAR_URLS.md と同じ書式。空の section と footer を含む。
_COMMITTED_SIDEBAR = f"""\
# Testim Documentation - 全サイドバーURL一覧

取得日: 2000年1月1日
総数: 2 URL

## 翻訳ステータス

- ✅ 翻訳済み: 2個
- ⏳ 未翻訳: 0個

## 検証ステータス

- ✅🔍 検証済み(frontmatter・keywords・リンク・lint): 1個
- ✅   翻訳のみ完了: 1個

### アイコンの意味
- ✅🔍 翻訳完了 + 検証済み（frontmatter、keywords最適化、内部リンク化、lint確認）
- ✅   翻訳完了

---

## Home（Home）

## Changelog（Changelog）

- ✅ {_CHANGELOG_URL}

## Overview（概要）

- ✅🔍 {_OVERVIEW_URL}

---

## URL抽出方法

手で書いた説明。
"""

_UNCHANGED_TOC = {
    "sections": [
        {"title": "Home", "pages": []},
        {"title": "Changelog", "pages": [{"url": _CHANGELOG_URL}]},
        {"title": "Overview", "pages": [{"url": _OVERVIEW_URL}]},
    ]
}


def test_main_changes_only_the_date_when_toc_is_unchanged(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    sidebar_path = tmp_path / "SIDEBAR_URLS.md"
    sidebar_path.write_text(_COMMITTED_SIDEBAR, encoding="utf-8")
    monkeypatch.setattr(mod, "_SIDEBAR_URLS_PATH", sidebar_path)
    monkeypatch.setattr(mod, "_today_ja", lambda: "2026年12月23日")
    monkeypatch.setattr(mod, "fetch_toc_data", lambda: _UNCHANGED_TOC)

    assert mod.main([]) == 0

    assert sidebar_path.read_text(encoding="utf-8") == _COMMITTED_SIDEBAR.replace(
        "2000年1月1日", "2026年12月23日"
    )


def _toc_unavailable() -> dict[str, object]:
    raise RuntimeError("HTTP 503")


@pytest.mark.parametrize(
    ("fetch_toc", "reason"),
    [
        (_toc_unavailable, "HTTP 503"),
        (lambda: {"sections": []}, "0 URLs"),
        (lambda: {"sections": [{"title": "Home", "pages": []}]}, "0 URLs"),
    ],
    ids=["fetch-error", "no-sections", "no-pages"],
)
@pytest.mark.parametrize("existing", [_COMMITTED_SIDEBAR, None], ids=["existing-file", "no-file"])
def test_main_fails_without_other_requests_when_toc_is_unavailable(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    fetch_toc: Callable[[], dict[str, object]],
    reason: str,
    existing: str | None,
) -> None:
    sidebar_path = tmp_path / "SIDEBAR_URLS.md"
    if existing is not None:
        sidebar_path.write_text(existing, encoding="utf-8")
    monkeypatch.setattr(mod, "_SIDEBAR_URLS_PATH", sidebar_path)
    monkeypatch.setattr(mod, "fetch_toc_data", fetch_toc)

    # 目次以外の応答で結果が変わらないことを保証する。
    requested: list[str] = []

    def record_request(url: str, **_kwargs: object) -> httpx.Response:
        requested.append(url)
        return httpx.Response(200, text=f"<urlset><url><loc>{_OVERVIEW_URL}</loc></url></urlset>")

    monkeypatch.setattr(httpx, "get", record_request)

    assert mod.main([]) == 1

    assert requested == []
    assert reason in capsys.readouterr().err
    if existing is None:
        assert not sidebar_path.exists()
    else:
        assert sidebar_path.read_text(encoding="utf-8") == existing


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
