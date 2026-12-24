from __future__ import annotations

import io
import shutil
from pathlib import Path

import pytest

from testim_parity.detection.check_source_parity import check_source_parity
from testim_parity.project import ROOT_DIR

_CLI = "running-tests/the-command-line-cli"
_PROJECTS = "cli/manage-projects-from-the-cli"
_SALESFORCE = "salesforce-testing/troubleshoot"


def _gate(root: Path, slug: str, wrong: tuple[str, str] | None) -> int:
    page = Path("src/content/docs") / f"{slug}.md"
    snapshot = Path("snapshots/en/content") / f"{slug}.html"
    for path in (page, snapshot):
        (root / path).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(ROOT_DIR / path, root / path)
    if wrong:
        text = (root / page).read_text(encoding="utf-8")
        assert text.count(wrong[0]) == 1
        (root / page).write_text(text.replace(*wrong), encoding="utf-8")
    return check_source_parity(root_dir=root, slug=slug, stdout=io.StringIO(), stderr=io.StringIO())


@pytest.mark.parametrize("slug", [_CLI, _PROJECTS, _SALESFORCE])
def test_unmodified_page_passes(tmp_path: Path, slug: str) -> None:
    assert _gate(tmp_path, slug, None) == 0


@pytest.mark.parametrize(
    ("slug", "right", "wrong"),
    [
        pytest.param(
            _CLI, 'testim --label "<YOUR LABEL>"', 'testim --lable "<YOUR LABEL>"', id="--lable"
        ),
        pytest.param(_PROJECTS, "コマンドは 429 エラー", "コマンドは 492 エラー", id="429-to-492"),
        pytest.param(_PROJECTS, "500 を超える", "300 を超える", id="500-to-300"),
        pytest.param(_PROJECTS, "500 を超える", "1,500 を超える", id="500-to-1,500"),
        pytest.param(
            _SALESFORCE, "1600 万アドレスを超えている", "1600 アドレスを超えている", id="lost-scale"
        ),
    ],
)
def test_wrong_literal_fails(tmp_path: Path, slug: str, right: str, wrong: str) -> None:
    assert _gate(tmp_path, slug, (right, wrong)) == 1
