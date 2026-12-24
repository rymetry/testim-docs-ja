"""``scripts/detection/snapshot_diff.mjs`` の Python port。

committed HTML snapshot (``git HEAD``) と working tree snapshot を比較し
``snapshot-diff-status.json`` を書き出す。sidebar snapshot も slug set で比較。
classifier は heading / image / code / callout / content (default) の 5 カテ。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
from collections.abc import Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from ..madcap_toc import extract_slug, extract_slugs_from_snapshot, match_all_tricentis_urls
from ..project import (
    DOCS_DIR,
    ROOT_DIR,
    file_path_to_slug,
    find_md_files,
    matches_section_filter,
    read_doc_file,
    resolve_slug,
)
from ..sync_health import build_run_scope

__all__ = [
    "CHANGE_CLASSIFIERS",
    "MARKER_404_RE",
    "SNAPSHOT_DIFF_SCHEMA_VERSION",
    "assert_safe_refspec_path",
    "build_sidebar_url_map",
    "classify_changes",
    "fallback_source_url",
    "write_error_status",
    "main",
    "parse_args",
]


SNAPSHOT_DIFF_SCHEMA_VERSION: int = 1

_SNAPSHOTS_DIR: Path = ROOT_DIR / "snapshots" / "en"
_CONTENT_DIR: Path = _SNAPSHOTS_DIR / "content"
_SIDEBAR_PATH: Path = _SNAPSHOTS_DIR / "sidebar.json"
_SIDEBAR_URLS_PATH: Path = ROOT_DIR / "docs" / "SIDEBAR_URLS.md"
_SOURCE_SYNC_STATUS_PATH: Path = ROOT_DIR / "source-sync-status.json"
_OUTPUT_PATH: Path = ROOT_DIR / "snapshot-diff-status.json"

_UNCHANGED_SIDEBAR: dict[str, Any] = {
    "changed": False,
    "addedPages": [],
    "removedPages": [],
    "addedExternalLinks": [],
    "removedExternalLinks": [],
}


MARKER_404_RE: re.Pattern[str] = re.compile(r"^<!-- 404:")


CHANGE_CLASSIFIERS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("heading", re.compile(r"^ {0,3}#{1,6}\s|</?h[1-6]\b", re.IGNORECASE)),
    ("image", re.compile(r"!\[|<Image\b|<img\b", re.IGNORECASE)),
    ("code", re.compile(r"^ {0,3}```|</?pre\b|</?code\b", re.IGNORECASE)),
    (
        "callout",
        re.compile(
            r"^ {0,3}>\s*(?:📘|📙|🚧|❗|✅|👍|⚠️)|^ {0,3}<Callout\b|<blockquote\b[^>]*theme=",
            re.IGNORECASE,
        ),
    ),
)


def _read_source_sync_payload(path: Path | None = None) -> dict[str, Any] | None:
    """``source-sync-status.json`` を読み込む (不在 / 破損で None)。"""
    source_path = path if path is not None else _SOURCE_SYNC_STATUS_PATH
    if not source_path.exists():
        return None
    try:
        data = json.loads(source_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return None
    return data if isinstance(data, dict) else None


def _build_snapshot_diff_run_id(
    checked_at: str,
    source_inventory_fingerprint: str | None,
    scope: Any,
) -> str:
    """run ごとに衝突しない runId を derive (mjs 等価)。"""
    filters = scope.get("filters") or {}
    seed = "|".join(
        [
            checked_at,
            source_inventory_fingerprint or "_no-inventory_",
            str(scope.get("type", "")),
            str(filters.get("slug") or ""),
            str(filters.get("section") or ""),
        ]
    )
    digest = hashlib.sha256(seed.encode("utf-8")).hexdigest()[:12]
    return f"{checked_at}#snapshot-diff-{digest}"


def build_sidebar_url_map(sidebar_text: str | None) -> dict[str, str]:
    """SIDEBAR_URLS.md から slug → URL map を 1 回で構築 (mjs 等価)。"""
    out: dict[str, str] = {}
    if not sidebar_text:
        return out
    for match in match_all_tricentis_urls(sidebar_text):
        url = match.group(0)
        slug = extract_slug(url)
        if slug and slug not in out:
            out[slug] = url
    return out


def fallback_source_url(slug: str, sidebar_url_map: dict[str, str] | None) -> str | None:
    if not sidebar_url_map:
        return None
    return sidebar_url_map.get(slug)


def parse_args(argv: list[str] | None = None) -> dict[str, Any]:
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--section", default=None)
    parser.add_argument("--slug", default=None)
    parser.add_argument("--json", dest="json_mode", action="store_true")
    args, _ = parser.parse_known_args(argv)
    return {"section": args.section, "slug": args.slug, "json": args.json_mode}


def assert_safe_refspec_path(relative_path: Path) -> str:
    """``git show HEAD:<path>`` に渡す前に path が repo 内を指していることを検証する。

    ``git show HEAD:`` の RHS は refspec なので、絶対パスや ``..`` traversal を
    そのまま渡すと git が予期せぬ refspec を解釈して、repo 外 / 意図しない
    blob を読む可能性がある。snapshot loop は基本的に信頼済みの
    ``snapshot_path.relative_to(ROOT_DIR)`` しか渡さないが、万一 symlink や
    absolute path が混入した場合にも防御できるように明示的に guard する
    (PR #374 reviewer 指摘)。

    Returns
    -------
    str
        POSIX 区切りの相対パス文字列 (git refspec 用)。

    Raises
    ------
    ValueError
        ``relative_path`` が絶対パス or ``..`` を含む場合。
    """
    posix = relative_path.as_posix()
    if relative_path.is_absolute() or posix.startswith("/"):
        raise ValueError(f"refuse to pass absolute path to git refspec: {posix!r}")
    # PurePosixPath.parts で ``..`` の有無をチェックする (文字列 ``..`` の誤検出を
    # 避けるため、単純な ``in`` ではなく分解後の segment 比較を使う)。
    if any(part == ".." for part in relative_path.parts):
        raise ValueError(f"refuse to pass '..' in git refspec: {posix!r}")
    return posix


def _get_head_content(relative_path: Path) -> str | None:
    """mjs ``git show HEAD:path`` 等価。HEAD に存在しない場合は None を返す。

    入力 path は ``assert_safe_refspec_path`` で repo 内を指していることを
    検証してから git に渡す。guard が発火した ``ValueError`` は main loop /
    ``_diff_sidebar`` のどちらからも一貫して catch できるよう ``RuntimeError``
    に wrap し直す (呼び出し側の ``except RuntimeError`` と揃える)。
    guard のメッセージ (``refuse to pass ...``) がそのまま新 exception の
    ``args`` に入るので、double-prefix (``unsafe refspec rejected: refuse to
    pass ...``) は避けて 1 行で済ませる。
    """
    try:
        safe_posix = assert_safe_refspec_path(relative_path)
    except ValueError as err:
        raise RuntimeError(str(err)) from err
    try:
        result = subprocess.run(
            ["git", "show", f"HEAD:{safe_posix}"],
            cwd=str(ROOT_DIR),
            capture_output=True,
            text=True,
            check=False,
        )
    except FileNotFoundError:
        raise RuntimeError("git command not found on PATH") from None
    if result.returncode == 0:
        return result.stdout
    # exit 128 = file not found in HEAD (mjs と同じ semantics)
    if result.returncode == 128:
        return None
    raise RuntimeError(
        f"git show failed for {relative_path}: {result.stderr.strip() or result.stdout.strip()}"
    )


def classify_changes(head_content: str, current_content: str) -> dict[str, Any]:
    """行 diff を heading / image / code / callout / content の 5 カテに分類 (mjs 等価)。"""
    head_lines = head_content.split("\n")
    current_lines = current_content.split("\n")

    head_set = set(head_lines)
    current_set = set(current_lines)

    added = [line for line in current_lines if line not in head_set]
    removed = [line for line in head_lines if line not in current_set]

    categories: dict[str, dict[str, int]] = {
        "heading": {"added": 0, "removed": 0},
        "image": {"added": 0, "removed": 0},
        "code": {"added": 0, "removed": 0},
        "callout": {"added": 0, "removed": 0},
        "content": {"added": 0, "removed": 0},
    }

    def _bucket(line: str) -> str:
        for type_, pattern in CHANGE_CLASSIFIERS:
            if pattern.search(line):
                return type_
        return "content"

    for line in added:
        categories[_bucket(line)]["added"] += 1
    for line in removed:
        categories[_bucket(line)]["removed"] += 1

    return {"categories": categories, "diffLines": len(added) + len(removed)}


def _build_source_url_index(*, section: str | None) -> dict[str, str]:
    files = find_md_files(DOCS_DIR)
    index: dict[str, str] = {}
    for file_path in files:
        doc = read_doc_file(file_path)
        source_url = (doc.get("data") or {}).get("sourceUrl")
        if not source_url:
            continue
        if section and not matches_section_filter(
            doc.get("relativePath", ""), doc.get("data"), section
        ):
            continue
        slug = file_path_to_slug(file_path)
        index[slug] = source_url
    return index


def _external_links(snapshot: Mapping[str, Any]) -> set[tuple[str, str, str]]:
    """Testim のドキュメントの外を指すリンクを ``(section, title, url)`` で返す。

    MadCap はリンクのない見出しも ``slug`` なしで出力する。その URL は ``baseUrl`` の下になる。
    """
    docs_root = f"{snapshot.get('baseUrl')}/"
    return {
        (section["title"], page["title"], page["url"])
        for section in snapshot.get("sections") or []
        for page in section.get("pages") or []
        if not page.get("slug") and not page["url"].startswith(docs_root)
    }


def _external_link_entries(links: set[tuple[str, str, str]]) -> list[dict[str, str]]:
    return [
        {"section": section, "title": title, "url": url} for section, title, url in sorted(links)
    ]


def _diff_sidebar() -> dict[str, Any]:
    """sidebar.json のページ (slug) と外部リンクを比較する。

    ``_get_head_content`` は ``RuntimeError`` を上げうる (git 不在 / refspec
    guard fail / git show 予期外 exit)。sidebar path は sidebar 単体なので
    ここで catch して "parse error 相当" の結果を返す方が CLI 全体としての
    graceful degradation になる。mjs 側は top-level ``.catch`` に委ねるが、
    Python は呼び出し側 (``main``) が ``RuntimeError`` を slug loop の file
    単位でしか catch できないので、sidebar 側は独立 guard にする (Round 3 P3)。
    """
    if not _SIDEBAR_PATH.exists():
        return _UNCHANGED_SIDEBAR

    failed = {**_UNCHANGED_SIDEBAR, "changed": True, "parseError": True}
    sidebar_rel = _SIDEBAR_PATH.relative_to(ROOT_DIR)
    current_content = _SIDEBAR_PATH.read_text(encoding="utf-8")
    try:
        head_content = _get_head_content(sidebar_rel)
    except RuntimeError as err:
        print(f"diff_sidebar: git lookup failed for sidebar: {err}", file=sys.stderr)
        return failed

    try:
        head_snapshot = json.loads(head_content) if head_content is not None else {}
        current_snapshot = json.loads(current_content)
    except json.JSONDecodeError as e:
        print(f"diff_sidebar: failed to parse sidebar JSON for diff: {e}", file=sys.stderr)
        return failed

    head_pages = extract_slugs_from_snapshot(head_snapshot)
    current_pages = extract_slugs_from_snapshot(current_snapshot)
    head_links = _external_links(head_snapshot)
    current_links = _external_links(current_snapshot)
    return {
        "changed": head_pages != current_pages or head_links != current_links,
        "addedPages": sorted(current_pages - head_pages),
        "removedPages": sorted(head_pages - current_pages),
        "addedExternalLinks": _external_link_entries(current_links - head_links),
        "removedExternalLinks": _external_link_entries(head_links - current_links),
    }


def _find_html_files(root: Path) -> list[str]:
    return sorted(str(p.relative_to(root)) for p in root.rglob("*.html"))


def _checked_at(now: datetime | None = None) -> str:
    value = now if now is not None else datetime.now(tz=UTC)
    value = value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)
    return value.strftime("%Y-%m-%dT%H:%M:%S.") + f"{value.microsecond // 1000:03d}Z"


def write_error_status(
    *,
    output_path: Path,
    source_status_path: Path,
    run_scope: Mapping[str, Any],
    detail: str,
    now: datetime | None = None,
) -> dict[str, Any]:
    """既存 schema に適合する error snapshot-diff artifact を書き出す。"""
    source_sync_payload = _read_source_sync_payload(source_status_path)
    source_inventory_fp = None
    source_sync_run_id = None
    source_run_scope: Mapping[str, Any] | None = None
    if source_sync_payload:
        fp = source_sync_payload.get("sourceInventoryFingerprint")
        source_inventory_fp = fp if isinstance(fp, str) else None
        source_run_id = source_sync_payload.get("runId")
        source_sync_run_id = source_run_id if isinstance(source_run_id, str) else None
        source_scope = source_sync_payload.get("runScope")
        source_run_scope = source_scope if isinstance(source_scope, Mapping) else None
    if source_inventory_fp is None:
        source_inventory_fp = f"sha256:{hashlib.sha256(b'').hexdigest()}"

    checked_at = _checked_at(now)
    scope_payload = dict(source_run_scope if source_run_scope is not None else run_scope)
    report: dict[str, Any] = {
        "schemaVersion": SNAPSHOT_DIFF_SCHEMA_VERSION,
        "runId": _build_snapshot_diff_run_id(checked_at, source_inventory_fp, scope_payload),
        "sourceSyncRunId": source_sync_run_id,
        "sourceInventoryFingerprint": source_inventory_fp,
        "runScope": scope_payload,
        "checkedAt": checked_at,
        "error": True,
        "errorDetail": detail,
        "summary": {
            "totalSnapshots": 0,
            "changed": 0,
            "added": 0,
            "removed": 0,
            "unchanged": 0,
            "runScope": scope_payload,
        },
        "changes": [],
        "sidebar": _UNCHANGED_SIDEBAR,
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return report


def main(argv: list[str] | None = None) -> int:
    """CLI エントリポイント (exit 0 / 1)。"""
    args = parse_args(argv)
    run_scope = build_run_scope(slug=args["slug"], section=args["section"])

    resolved_slug: str | None = None
    if args["slug"]:
        resolved_slug = resolve_slug(args["slug"])
        if not resolved_slug:
            print(
                f'❌ Unknown slug: "{args["slug"]}". No matching document found.',
                file=sys.stderr,
            )
            write_error_status(
                output_path=_OUTPUT_PATH,
                source_status_path=_SOURCE_SYNC_STATUS_PATH,
                run_scope=run_scope,
                detail=f'Unknown slug: "{args["slug"]}". No matching document found.',
            )
            return 1
        run_scope = build_run_scope(slug=resolved_slug, section=args["section"])

    source_urls = _build_source_url_index(section=args["section"])

    if not _CONTENT_DIR.exists():
        print("No snapshots found. Run check:snapshots:fetch first.")
        write_error_status(
            output_path=_OUTPUT_PATH,
            source_status_path=_SOURCE_SYNC_STATUS_PATH,
            run_scope=run_scope,
            detail="No snapshots found. Run check:snapshots:fetch first.",
        )
        return 1

    sidebar_text = (
        _SIDEBAR_URLS_PATH.read_text(encoding="utf-8") if _SIDEBAR_URLS_PATH.exists() else ""
    )
    sidebar_url_map = build_sidebar_url_map(sidebar_text)

    snapshot_files = _find_html_files(_CONTENT_DIR)
    changes: list[dict[str, Any]] = []
    unchanged = 0
    scoped_total = 0

    for rel in snapshot_files:
        # rel は POSIX 区切りか OS 区切り。snapshot は常に POSIX-like で扱う。
        slug = rel[:-5].replace("\\", "/")
        if resolved_slug and slug != resolved_slug:
            continue
        if not resolved_slug and args["section"] and slug not in source_urls:
            continue
        scoped_total += 1

        snapshot_path = _CONTENT_DIR / rel
        current_content = snapshot_path.read_text(encoding="utf-8")
        rel_path = snapshot_path.relative_to(ROOT_DIR)
        try:
            head_content = _get_head_content(rel_path)
        except RuntimeError as err:
            print(f"{err}", file=sys.stderr)
            write_error_status(
                output_path=_OUTPUT_PATH,
                source_status_path=_SOURCE_SYNC_STATUS_PATH,
                run_scope=run_scope,
                detail=str(err),
            )
            return 1
        source_url = source_urls.get(slug) or fallback_source_url(slug, sidebar_url_map)
        is_404 = bool(MARKER_404_RE.match(current_content))

        if head_content is None:
            if is_404:
                continue
            changes.append(
                {
                    "slug": slug,
                    "type": "page-added",
                    "sourceUrl": source_url,
                    "categories": None,
                    "diffLines": 0,
                }
            )
            continue

        if is_404 and not MARKER_404_RE.match(head_content):
            changes.append(
                {
                    "slug": slug,
                    "type": "page-removed",
                    "sourceUrl": source_url,
                    "categories": None,
                    "diffLines": 0,
                }
            )
            continue

        if head_content == current_content:
            unchanged += 1
            continue

        classification = classify_changes(head_content, current_content)
        changes.append(
            {
                "slug": slug,
                "type": "page-changed",
                "sourceUrl": source_url,
                "categories": classification["categories"],
                "diffLines": classification["diffLines"],
            }
        )

    sidebar = _UNCHANGED_SIDEBAR if resolved_slug else _diff_sidebar()

    checked_at = _checked_at()
    source_sync_payload = _read_source_sync_payload()
    source_inventory_fp = None
    source_sync_run_id = None
    if source_sync_payload:
        fp = source_sync_payload.get("sourceInventoryFingerprint")
        source_inventory_fp = fp if isinstance(fp, str) else None
        run_id_candidate = source_sync_payload.get("runId")
        source_sync_run_id = run_id_candidate if isinstance(run_id_candidate, str) else None
    run_id = _build_snapshot_diff_run_id(checked_at, source_inventory_fp, run_scope)

    # diffLines 降順で sort (mjs ``(b - a)``)。None は 0 扱い。
    changes.sort(key=lambda c: -(c.get("diffLines") or 0))

    report: dict[str, Any] = {
        "schemaVersion": SNAPSHOT_DIFF_SCHEMA_VERSION,
        "runId": run_id,
        "sourceSyncRunId": source_sync_run_id,
        "sourceInventoryFingerprint": source_inventory_fp,
        "runScope": run_scope,
        "checkedAt": checked_at,
        "summary": {
            "totalSnapshots": scoped_total,
            "changed": sum(1 for c in changes if c["type"] == "page-changed"),
            "added": sum(1 for c in changes if c["type"] == "page-added"),
            "removed": sum(1 for c in changes if c["type"] == "page-removed"),
            "unchanged": unchanged,
            "runScope": run_scope,
        },
        "changes": changes,
        "sidebar": sidebar,
    }
    sidebar_error = bool(sidebar.get("parseError"))
    if sidebar_error:
        report["error"] = True
        report["errorDetail"] = "Sidebar diff failed because Git data or JSON was unavailable."

    _OUTPUT_PATH.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    if not args["json"]:
        summary = report["summary"]
        print(
            f"Snapshot diff: {summary['changed']} changed, {summary['added']} added, "
            f"{summary['removed']} removed, {summary['unchanged']} unchanged"
        )
        if sidebar.get("changed"):
            if sidebar.get("parseError"):
                print("Sidebar: ⚠️ JSON parse error — could not compare sidebar (see warning above)")
            else:
                print(
                    f"Sidebar: {len(sidebar['addedPages'])} page(s) added, "
                    f"{len(sidebar['removedPages'])} page(s) removed, "
                    f"{len(sidebar['addedExternalLinks'])} external link(s) added, "
                    f"{len(sidebar['removedExternalLinks'])} external link(s) removed"
                )
        if changes:
            print()
            print("Changes:")
            for change in changes:
                if change["type"] == "page-changed":
                    cats = ", ".join(
                        f"{k}:+{v['added']}/-{v['removed']}"
                        for k, v in (change.get("categories") or {}).items()
                        if v.get("added", 0) > 0 or v.get("removed", 0) > 0
                    )
                    print(f"  CHANGED  {change['slug']} ({change['diffLines']} lines: {cats})")
                elif change["type"] == "page-added":
                    print(f"  ADDED    {change['slug']}")
                elif change["type"] == "page-removed":
                    print(f"  REMOVED  {change['slug']}")

    return 1 if sidebar_error else 0


if __name__ == "__main__":
    sys.exit(main())
