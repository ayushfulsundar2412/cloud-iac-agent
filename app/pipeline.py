import shutil
from dataclasses import dataclass, field
from pathlib import Path

from app.estate import load_estate
from app.generation import generate_layers, unified_diff, write_files


@dataclass
class PipelineResult:
    resource_count: int
    generated_count: int  # resources that got Terraform
    gaps: list
    out_dir: Path
    files: list = field(default_factory=list)


def _fresh(folder: Path) -> None:
    """Remove a folder this program wrote earlier, so stale files cannot linger."""
    if folder.exists():
        shutil.rmtree(folder)


def run_pipeline(estate_path, out_dir, check_size: bool = True) -> PipelineResult:
    """Estate file -> Terraform: the setup as it is (current), a copy with safe fixes (proposed), and the diff."""
    estate = load_estate(estate_path, check_size)
    region, resources, dependencies = estate["scan"]["region"], estate["resources"], estate["dependencies"]

    current = generate_layers(region, resources, dependencies)
    proposed = generate_layers(region, resources, dependencies, fix=True)

    out = Path(out_dir)
    terraform = out / "terraform"
    _fresh(terraform / "current")
    _fresh(terraform / "proposed")
    write_files(current.files, terraform / "current")
    write_files(proposed.files, terraform / "proposed")
    write_files(
        {
            "fixes.diff": unified_diff(current.files, proposed.files),
            "GAPS.txt": "\n".join(current.gaps) + ("\n" if current.gaps else ""),
        },
        terraform,
    )

    files = sorted(p.relative_to(out).as_posix() for p in terraform.rglob("*") if p.is_file())
    return PipelineResult(
        resource_count=len(resources),
        generated_count=len(current.generated_ids),
        gaps=current.gaps,
        out_dir=out,
        files=files,
    )
