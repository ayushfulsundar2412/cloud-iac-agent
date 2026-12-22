from datetime import datetime, timezone
from pathlib import Path
import os

from nicegui import ui

from app.estate import EstateError
from app.pipeline import run_pipeline
from dashboard import view

ESTATE = Path("sample/estate.json")
OUT = Path("build/demo")
ESTATE_IS_SAMPLE = True  # becomes False once real scans feed this page
PORT = int(os.environ.get("DASHBOARD_PORT", "8080"))

DIFF_CLASSES = {
    "add": "text-green-800 bg-green-50",
    "remove": "text-red-800 bg-red-50",
    "hunk": "text-blue-800",
    "file": "text-gray-900 font-bold",
    "context": "text-gray-600",
}


def tile(label, value, colour=None):
    with ui.card().classes("items-center w-36"):
        ui.label(str(value)).classes("text-3xl font-bold")
        if colour:
            ui.badge(label, color=colour)
        else:
            ui.label(label).classes("text-gray-600")


@ui.page("/")
def index():
    state = {"severities": list(view.SEVERITY_ORDER), "categories": list(view.CATEGORY_ORDER)}

    def rerun():
        stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
        try:
            run_pipeline(ESTATE, OUT, generated_at=stamp)
        except (EstateError, OSError) as exc:
            ui.notify(f"Could not run: {exc}", type="negative")
            return
        ui.notify("Analysis finished", type="positive")
        content.refresh()

    def set_severities(event):
        state["severities"] = list(event.value)
        findings_panel.refresh()

    def set_categories(event):
        state["categories"] = list(event.value)
        findings_panel.refresh()

    @ui.refreshable
    def findings_panel(report):
        shown = view.filter_findings(report["findings"], state["severities"], state["categories"])
        ui.label(f"Showing {len(shown)} of {len(report['findings'])} findings").classes("text-gray-600")
        for item in shown:
            with ui.expansion(view.finding_title(item)).classes("w-full border rounded"):
                with ui.row().classes("items-center"):
                    ui.badge(item["severity"].upper(), color=view.SEVERITY_COLOURS[item["severity"]])
                    ui.label(view.finding_caption(item)).classes("text-gray-600")
                for line in view.detail_lines(item):
                    ui.label(line).classes("w-full")

    @ui.refreshable
    def content():
        if ESTATE_IS_SAMPLE:
            ui.label("SAMPLE DATA - nothing here was read from a real cloud account.").classes(
                "w-full p-2 bg-orange-100 text-orange-900 font-bold"
            )
        try:
            report = view.load_report(OUT)
            diff_text = view.load_diff(OUT)
        except view.ReportError as exc:
            ui.label(f"Could not read the report: {exc}").classes("text-red-700")
            return
        if report is None:
            ui.label("No report yet. Click 'Run on sample estate' at the top.").classes("text-lg")
            return

        summary, savings = report["summary"], report["summary"]["savings"]
        with ui.row().classes("w-full items-stretch"):
            tile("Resources checked", summary["resources_checked"])
            for severity in view.SEVERITY_ORDER:
                tile(severity.capitalize(), summary["by_severity"][severity], view.SEVERITY_COLOURS[severity])
            with ui.card().classes("grow"):
                ui.label("Potential savings (estimated)").classes("text-gray-600")
                ui.label(view.savings_headline(savings)).classes("text-3xl font-bold")
                ui.label(view.savings_caption(savings)).classes("text-gray-600")

        with ui.tabs().classes("w-full") as tabs:
            findings_tab = ui.tab("Findings")
            diff_tab = ui.tab("Terraform diff")
            limits_tab = ui.tab("Could not check")
        with ui.tab_panels(tabs, value=findings_tab).classes("w-full"):
            with ui.tab_panel(findings_tab):
                with ui.row():
                    ui.select(list(view.SEVERITY_ORDER), multiple=True, value=state["severities"],
                              label="Severity", on_change=set_severities).props("use-chips").classes("w-64")
                    ui.select(list(view.CATEGORY_ORDER), multiple=True, value=state["categories"],
                              label="Type", on_change=set_categories).props("use-chips").classes("w-64")
                findings_panel(report)
            with ui.tab_panel(diff_tab):
                ui.label("Proposed fixes against the current code. Nothing is deleted. "
                         "A person reviews and applies.").classes("text-gray-600")
                lines, truncated = view.diff_lines(diff_text)
                if not lines:
                    ui.label("No diff found.")
                with ui.column().classes("w-full gap-0 font-mono text-sm"):
                    for kind, line in lines:
                        ui.label(line or " ").classes(f"w-full whitespace-pre {DIFF_CLASSES[kind]}")
                if truncated:
                    ui.label(f"Showing the first {view.MAX_DIFF_LINES} lines. Open fixes.diff for the rest.")
            with ui.tab_panel(limits_tab):
                for line in view.coverage_lines(report):
                    ui.label(line).classes("w-full")

        ui.separator()
        for note in view.NOTES:
            ui.label(note).classes("text-gray-600")

    with ui.header().classes("items-center justify-between"):
        ui.label("Cloud estate report").classes("text-xl font-bold")
        with ui.row():
            ui.button("Reload", on_click=lambda: content.refresh()).props("flat color=white")
            ui.button("Run on sample estate", on_click=lambda: rerun()).props("color=white text-color=primary")
    with ui.column().classes("w-full max-w-5xl mx-auto"):
        content()


if __name__ in {"__main__", "__mp_main__"}:
    ui.run(host="127.0.0.1", port=PORT, title="Cloud estate report", reload=False)