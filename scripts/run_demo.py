import argparse
import sys
from pathlib import Path

from app.estate import EstateError
from app.pipeline import run_pipeline


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Check a sample estate, then write its Terraform."
    )
    parser.add_argument("--estate", default="sample/estate.json", help="the estate file")
    parser.add_argument("--out", default="build/demo", help="where to write the output")
    args = parser.parse_args()

    out = Path(args.out).resolve()
    if out == Path.cwd().resolve() or out == Path(out.anchor):
        print("Refusing to use the project folder or a drive root as the output folder.")
        return 2

    try:
        result = run_pipeline(args.estate, out)
    except (EstateError, OSError) as exc:
        print(f"Could not run: {exc}")
        return 1

    print("SAMPLE DATA - nothing here was read from a real cloud account.")
    print()
    print(f"Estate:     {result.resource_count} resources")
    print(f"Terraform:  written for {result.generated_count}, {len(result.gaps)} gaps (see terraform/GAPS.txt)")
    print()
    print(f"Written to {out}")
    for name in result.files:
        print(f"  {name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())