"""Export existing evaluation masks and scans for the static project-page viewer.

Run with numpy installed; inputs stay local. The export contains full-resolution
points, original RGB, and saved predictions. No inference or mask resampling.
"""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np


EXAMPLES = [
    ("scene0427_00", "multi3drefer", 5587, "Office · chairs beside the desk"),
    ("scene0427_00", "multi3drefer", 7222, "Office · chairs facing each other"),
    ("scene0389_00", "scanrefer", 4007, "Bedroom · TV on a stand"),
]
RUNS = {"vicuna": "full-min-grd", "qwen": "qwen-full-min-grd", "baseline": "baseline-3dllava"}


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scans", type=Path, required=True)
    parser.add_argument("--results", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=Path("static/pointclouds"))
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    manifest = {"format": 1, "scenes": {}, "examples": []}
    for scene, task, index, label in EXAMPLES:
        scan_path = args.scans / f"{scene}.npz"
        mask_path = args.results / scene / "masks.npz"
        result_path = args.results / scene / "results.json"
        scan = np.load(scan_path, allow_pickle=False)
        masks = np.load(mask_path, allow_pickle=False)
        records = json.loads(result_path.read_text())
        record = next(row for row in records[task] if row["index"] == index)
        n = len(scan["coord"])
        if scene not in manifest["scenes"]:
            align = scan["axis_align"]
            aligned = scan["coord"].astype(np.float64) @ align[:3, :3].T + align[:3, 3]
            # Centre horizontally and convert the scan's Z-up to the viewer's Y-up.
            centre = (aligned.min(0) + aligned.max(0)) / 2
            xyz = np.column_stack((aligned[:, 0] - centre[0],
                                   aligned[:, 2] - aligned[:, 2].min(),
                                   -(aligned[:, 1] - centre[1]))).astype("<f4")
            rgb = scan["color"].astype(np.uint8)
            assert xyz.shape == rgb.shape == (n, 3) and np.isfinite(xyz).all()
            name = f"{scene}.bin"
            (args.out / name).write_bytes(xyz.tobytes() + rgb.tobytes())
            manifest["scenes"][scene] = {
                "file": name, "count": n, "height": round(float(xyz[:, 1].max()), 4),
                "bounds": [xyz.min(0).tolist(), xyz.max(0).tolist()],
                "source_sha256": sha(scan_path), "file_sha256": sha(args.out / name),
            }
        key = f"{task}_{index}"
        gt = masks[f"{key}_gt"]
        assert gt.shape == (n,) and gt.dtype == np.bool_ and gt.any()
        packed = gt.astype(np.uint8)
        scores = {}
        for bit, (variant, run) in enumerate(RUNS.items(), 1):
            prediction = masks[f"{key}_pred_{run}"]
            assert prediction.shape == (n,) and prediction.dtype == np.bool_
            packed |= prediction.astype(np.uint8) << bit
            scores[variant] = float(np.count_nonzero(prediction & gt) / np.count_nonzero(prediction | gt))
        name = f"{scene}_{key}.bin"
        (args.out / name).write_bytes(packed.tobytes())
        # Verify the exported bit masks preserve every point and score.
        restored = np.fromfile(args.out / name, dtype=np.uint8)
        assert np.array_equal(restored & 1, gt)
        for bit, run in enumerate(RUNS.values(), 1):
            assert np.array_equal((restored >> bit) & 1, masks[f"{key}_pred_{run}"])
        manifest["examples"].append({
            "id": key, "scene": scene, "label": label,
            "benchmark": "ScanRefer" if task == "scanrefer" else "Multi3DRefer",
            "instruction": record["description"], "masks": name,
            "scores": scores, "source_masks_sha256": sha(mask_path),
            "mask_bits": {"reference": 1, "vicuna": 2, "qwen": 4, "baseline": 8},
        })
    (args.out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps({"scenes": len(manifest["scenes"]), "examples": len(manifest["examples"]),
                      "bytes": sum(p.stat().st_size for p in args.out.iterdir())}))


if __name__ == "__main__":
    main()
