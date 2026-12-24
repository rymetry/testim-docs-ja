from __future__ import annotations

import os
import subprocess
from pathlib import Path
from typing import Any

import pytest
import yaml

ROOT_DIR = Path(__file__).resolve().parents[3]
WORKFLOWS = ("scheduled-actionable.yml", "deep-audit.yml")


def _steps(workflow: str) -> list[dict[str, Any]]:
    text = (ROOT_DIR / ".github" / "workflows" / workflow).read_text(encoding="utf-8")
    (job,) = yaml.safe_load(text)["jobs"].values()
    steps: list[dict[str, Any]] = job["steps"]
    return steps


def _step(workflow: str, name: str) -> dict[str, Any]:
    (step,) = [step for step in _steps(workflow) if step.get("name") == name]
    return step


def _sidebar_index(workflow: str) -> int:
    return [step.get("id") for step in _steps(workflow)].index("sidebar")


def _run_report(
    workflow: str, tmp_path: Path, *, sidebar: str, others: str = "success"
) -> tuple[str, str]:
    step = _step(workflow, "Report check outcomes")
    summary = tmp_path / "summary.md"
    summary.touch()
    env = {
        name: sidebar if value == "${{ steps.sidebar.outcome }}" else others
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


def _run_npm_steps_while_the_toc_is_down(
    workflow: str, tmp_path: Path, section: str
) -> dict[str, int]:
    """同期から run が止まるまでに呼ばれた npm script と、その step の終了コードを返す。"""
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
        "SECTION_FILTER": section,
    }
    codes: dict[str, int] = {}
    for step in _steps(workflow)[_sidebar_index(workflow) :]:
        if "npm run" not in step.get("run", "") or "if" in step:
            continue
        calls.write_text("", encoding="utf-8")
        command = ["bash", "-e", "-c", step["run"]]
        code = subprocess.run(command, cwd=ROOT_DIR, env=env, check=False).returncode
        codes |= dict.fromkeys(calls.read_text(encoding="utf-8").split(), code)
        if code != 0 and not step.get("continue-on-error"):
            break
    return codes


@pytest.mark.parametrize("section", ["", "Overview"])
@pytest.mark.parametrize("workflow", WORKFLOWS)
def test_toc_outage_fails_the_sync_step_but_not_the_run(
    workflow: str, section: str, tmp_path: Path
) -> None:
    codes = _run_npm_steps_while_the_toc_is_down(workflow, tmp_path, section)
    assert codes["docs:sync-sidebar"] != 0
    assert {"check:snapshots", "check:parity", "check:summary"} <= codes.keys()


def test_issue_sync_knows_whether_the_sidebar_sync_failed() -> None:
    step = _step("scheduled-actionable.yml", "Sync detection issues")
    assert "sidebarSynced: ${{ steps.sidebar.outcome == 'success' }}," in step["with"]["script"]
    assert "sidebar" not in step["if"]


@pytest.mark.parametrize("workflow", WORKFLOWS)
def test_check_outcomes_are_reported_even_when_a_step_fails(workflow: str) -> None:
    report = _step(workflow, "Report check outcomes")
    assert report["if"] == "always()"
    assert _steps(workflow).index(report) > _sidebar_index(workflow)


@pytest.mark.parametrize("others", ["success", "failure"])
@pytest.mark.parametrize("workflow", WORKFLOWS)
def test_sidebar_sync_failure_is_reported(workflow: str, others: str, tmp_path: Path) -> None:
    annotation, summary = _run_report(workflow, tmp_path, sidebar="failure", others=others)
    warnings = [line for line in annotation.splitlines() if line.startswith("::warning::")]
    assert any("SIDEBAR_URLS.md" in warning for warning in warnings)
    assert "SIDEBAR_URLS.md" in summary


@pytest.mark.parametrize("workflow", WORKFLOWS)
def test_successful_sidebar_sync_is_not_reported(workflow: str, tmp_path: Path) -> None:
    assert _run_report(workflow, tmp_path, sidebar="success") == ("", "")
