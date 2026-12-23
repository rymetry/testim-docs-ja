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
    steps = _steps(workflow)
    assert steps["Refresh sidebar seed"] == {
        "name": "Refresh sidebar seed",
        "id": "sidebar",
        "run": "npm run docs:sync-sidebar",
        "continue-on-error": True,
    }
    assert [name for name, step in steps.items() if "sidebar" in step.get("if", "")] == []

    later = list(steps.values())[list(steps).index("Refresh sidebar seed") + 1 :]
    unconditional = "\n".join(step.get("run", "") for step in later if "if" not in step)
    for check in ("check:snapshots", "check:parity", "check:summary"):
        assert f"npm run {check}" in unconditional


@pytest.mark.parametrize("workflow", WORKFLOWS)
def test_snapshot_failure_does_not_stop_the_run(workflow: str, tmp_path: Path) -> None:
    """目次の障害が続くと、同期の次に行うスナップショット取得も失敗する。"""
    npm = tmp_path / "npm"
    npm.write_text("#!/bin/sh\nexit 1\n", encoding="utf-8")
    npm.chmod(0o755)
    (step,) = [
        step
        for step in _steps(workflow).values()
        if "npm run check:snapshots" in step.get("run", "")
    ]
    env = {
        **os.environ,
        "PATH": f"{tmp_path}:{os.environ['PATH']}",
        "GITHUB_OUTPUT": os.devnull,
        "SECTION_FILTER": "",
    }
    result = subprocess.run(["bash", "-e", "-c", step["run"]], env=env, check=False)
    assert result.returncode == 0 or step.get("continue-on-error") is True


def test_issue_sync_knows_whether_the_sidebar_sync_failed() -> None:
    script = _steps("scheduled-actionable.yml")["Sync detection issues"]["with"]["script"]
    assert "sidebarSynced: ${{ steps.sidebar.outcome == 'success' }}," in script


@pytest.mark.parametrize("workflow", WORKFLOWS)
def test_check_outcomes_are_reported_even_when_a_step_fails(workflow: str) -> None:
    steps = _steps(workflow)
    assert steps["Report check outcomes"]["if"] == "always()"
    names = list(steps)
    assert names.index("Report check outcomes") > names.index("Refresh sidebar seed")


@pytest.mark.parametrize("workflow", WORKFLOWS)
def test_sidebar_sync_failure_is_reported(workflow: str, tmp_path: Path) -> None:
    annotation, summary = _run_report(workflow, tmp_path, "failure")
    assert "::warning::" in annotation
    assert "SIDEBAR_URLS.md" in annotation
    assert "SIDEBAR_URLS.md" in summary


@pytest.mark.parametrize("workflow", WORKFLOWS)
def test_successful_sidebar_sync_is_not_reported(workflow: str, tmp_path: Path) -> None:
    assert _run_report(workflow, tmp_path, "success") == ("", "")
