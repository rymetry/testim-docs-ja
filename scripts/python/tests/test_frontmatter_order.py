"""frontmatter ``order`` が ``docs/SIDEBAR_URLS.md`` の順序と一致することを固定する。"""

from __future__ import annotations

from collections import defaultdict
from itertools import pairwise
from pathlib import Path

import frontmatter
from yaml import BaseLoader

from testim_parity.project import DOCS_DIR, SIDEBAR_PATH, file_path_to_slug, find_md_files
from testim_parity.tools.sync_frontmatter_from_sidebar import parse_sidebar_ordering


def _read_metadata_as_text(path: Path) -> dict[str, str]:
    # 既定の loader は 012002 を8進数と読むが、Astro は10進数と読む。
    handler = frontmatter.YAMLHandler()
    source, _body = handler.split(path.read_text(encoding="utf-8"))
    return handler.load(source, Loader=BaseLoader)


def test_frontmatter_order_follows_sidebar_in_every_category() -> None:
    metadata_by_slug = {
        file_path_to_slug(path): _read_metadata_as_text(path) for path in find_md_files(DOCS_DIR)
    }
    assert metadata_by_slug
    sidebar = parse_sidebar_ordering(SIDEBAR_PATH.read_text(encoding="utf-8"))
    assert metadata_by_slug.keys() - sidebar.keys() == set()

    pages_by_category: defaultdict[object, list[tuple[str, int]]] = defaultdict(list)
    for slug, entry in sidebar.items():
        metadata = metadata_by_slug.get(slug, {})
        if "order" in metadata:
            pages_by_category[entry["category"]].append((slug, int(metadata["order"])))

    not_strictly_increasing = [
        f"{category}: {slug} ({order}) -> {next_slug} ({next_order})"
        for category, pages in pages_by_category.items()
        for (slug, order), (next_slug, next_order) in pairwise(pages)
        if order >= next_order
    ]
    assert not_strictly_increasing == []
