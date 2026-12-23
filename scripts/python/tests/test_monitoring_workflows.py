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


def _run_npm_steps_while_the_toc_is_down(workflow: str, tmp_path: Path) -> dict[str, int]:
    """run が止まるまでに呼ばれた npm script と、それを呼んだ step の終了コードを返す。"""
    npm = tmp_path / "npm"
    npm.write_text(
        '#!/bin/sh\necho "$2" >> "$CALLS"\n'
        'case "$2" in docs:sync-sidebar | check:snapshots) exit 1 ;; esac\n',
        encoding="utf-8",
    )
    npm.chmod(0o755)
    calls = tmp_path / "calls"
    env = {
        **os.environ,
        "PATH": f"{tmp_path}:{os.environ['PATH']}",
        "CALLS": str(calls),
        "GITHUB_OUTPUT": os.devnull,
        "GITHUB_STEP_SUMMARY": os.devnull,
    }
    codes: dict[str, int] = {}
    for step in _steps(workflow).values():
        if "npm run" not in step.get("run", "") or "if" in step:
            continue
        calls.write_text("", encoding="utf-8")
        command = ["bash", "-e", "-c", step["run"]]
        code = subprocess.run(command, cwd=ROOT_DIR, env=env, check=False).returncode
        codes |= dict.fromkeys(calls.read_text(encoding="utf-8").split(), code)
        if code != 0 and not step.get("continue-on-error"):
            break
    return codes


@pytest.mark.parametrize("workflow", WORKFLOWS)
def test_toc_outage_fails_the_sync_step_but_not_the_run(workflow: str, tmp_path: Path) -> None:
    codes = _run_npm_steps_while_the_toc_is_down(workflow, tmp_path)
    assert codes["docs:sync-sidebar"] != 0
    assert {"check:snapshots", "check:parity", "check:summary"} <= codes.keys()


@pytest.mark.parametrize("workflow", WORKFLOWS)
def test_no_step_depends_on_the_sidebar_sync(workflow: str) -> None:
    steps = _steps(workflow)
    assert steps["Refresh sidebar seed"]["id"] == "sidebar"
    assert [name for name, step in steps.items() if "sidebar" in step.get("if", "")] == []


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
