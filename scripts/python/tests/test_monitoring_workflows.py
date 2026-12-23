"""定期監視の workflow が、目次の取得失敗を止まらずに報告することの確認。"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path
from typing import Any

import pytest
import yaml

ROOT_DIR = Path(__file__).resolve().parents[3]
WORKFLOWS = ("scheduled-actionable.yml", "deep-audit.yml")


def _steps(workflow: str) -> dict[str, dict[str, Any]]:
    text = (ROOT_DIR / ".github" / "workflows" / workflow).read_text(encoding="utf-8")
    (job,) = yaml.safe_load(text)["jobs"].values()
    return {step["name"]: step for step in job["steps"]}


def _run_report(workflow: str, tmp_path: Path, sidebar_outcome: str) -> tuple[str, str]:
    """報告 step の script を実行し、(annotation, step summary) を返す。"""
    step = _steps(workflow)["Report check outcomes"]
    summary = tmp_path / "summary.md"
    summary.touch()
    env = {
        name: sidebar_outcome if value == "${{ steps.sidebar.outcome }}" else "success"
        for name, value in step["env"].items()
    }
    result = subprocess.run(
        ["bash", "-e", "-c", step["run"]],
        env={**os.environ, **env, "GITHUB_STEP_SUMMARY": str(summary)},
        capture_output=True,
        text=True,
        check=True,
    )
    return result.stdout, summary.read_text(encoding="utf-8")


@pytest.mark.parametrize("workflow", WORKFLOWS)
def test_sidebar_sync_failure_does_not_stop_the_run(workflow: str) -> None:
    step = _steps(workflow)["Refresh sidebar seed"]
    assert step["id"] == "sidebar"
    assert step["continue-on-error"] is True


@pytest.mark.parametrize("workflow", WORKFLOWS)
def test_sidebar_sync_failure_is_reported(workflow: str, tmp_path: Path) -> None:
    annotation, summary = _run_report(workflow, tmp_path, "failure")
    assert "::warning::" in annotation
    assert "SIDEBAR_URLS.md" in annotation
    assert "SIDEBAR_URLS.md" in summary


@pytest.mark.parametrize("workflow", WORKFLOWS)
def test_successful_sidebar_sync_is_not_reported(workflow: str, tmp_path: Path) -> None:
    assert _run_report(workflow, tmp_path, "success") == ("", "")
