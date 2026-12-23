"""frontmatter ``order`` が ``docs/SIDEBAR_URLS.md`` の順序と一致することを固定する。"""

from __future__ import annotations

from collections import defaultdict
from itertools import pairwise

import frontmatter

from testim_parity.project import DOCS_DIR, SIDEBAR_PATH, file_path_to_slug, find_md_files
from testim_parity.tools.sync_frontmatter_from_sidebar import parse_sidebar_ordering


def test_frontmatter_order_follows_sidebar_in_every_category() -> None:
    metadata_by_slug = {
        file_path_to_slug(path): frontmatter.loads(path.read_text(encoding="utf-8")).metadata
        for path in find_md_files(DOCS_DIR)
    }
    sidebar_slugs = list(parse_sidebar_ordering(SIDEBAR_PATH.read_text(encoding="utf-8")))
    assert metadata_by_slug.keys() - set(sidebar_slugs) == set()

    pages_by_category: defaultdict[str, list[tuple[str, int]]] = defaultdict(list)
    for slug in sidebar_slugs:
        metadata = metadata_by_slug.get(slug, {})
        if "order" in metadata:
            pages_by_category[metadata["category"]].append((slug, metadata["order"]))
    assert pages_by_category

    not_strictly_increasing = [
        f"{category}: {slug} ({order}) -> {next_slug} ({next_order})"
        for category, pages in pages_by_category.items()
        for (slug, order), (next_slug, next_order) in pairwise(pages)
        if order >= next_order
    ]
    assert not_strictly_increasing == []
