# Fovea3D: Where to spend scene tokens in 3D large multimodal models

Project page: https://gfmei.github.io/fovea3d/

Guofeng Mei, Qinfeng Xiao, Wentao Qu, Zanxi Ruan, Chenhan Jiang, Bo Yang, Kit-lun Yick, Marco Cristani, Yiming Wang, Fabio Poiesi

Fovea3D is an instruction-conditioned scene tokenizer for 3D large multimodal models. Within a fixed token budget, it keeps fine detail in the regions the instruction needs and represents the rest of the scene as coarse context.

## Website editing

Keep the website self-contained: visitors should be able to understand the method and results without opening the paper. Define technical terms near their first use, show the inputs and outputs of each method stage, distinguish inference from training, and explain figure notation and evaluation metrics on the page. Lead with the simple method flow; keep the full architecture and its notation in the expandable detail. Preserve the existing visual design, author information and reported results when making editorial changes.

The video appears immediately after the title and authors. References link to primary papers. The interactive viewer loads only when opened and uses locally hosted Three.js 0.180.0 (MIT; see `static/vendor/three/LICENSE`). Its OrbitControls import is adjusted to the local module. No build step or external viewer service is required.

## Interactive point clouds

The viewer offers three saved segmentation examples from two ScanNet scans. It preserves all original points and supports rotation, panning, zoom, model/reference overlays, target focus, a height cutaway, and hiding scene context. Fovea3D's Vicuna and Qwen variants are labelled separately from the Vicuna 3D-LLaVA baseline. The displayed per-example IoU is recomputed from the saved full-resolution masks; it is not an aggregate benchmark score. Static figures remain available when WebGL is unavailable.

To regenerate the assets, install NumPy and provide the existing scene archives and evaluation result directories:

```bash
python3 scripts/export_viewer.py --scans /path/to/fig_qual --results /path/to/figs/data/scene_data
```

`static/pointclouds/manifest.json` records source hashes, point counts, mask bit assignments, instructions and scores. Each scene binary contains little-endian float32 XYZ positions followed by uint8 RGB values. Each example binary contains one mask byte per point (reference = 1, Fovea3D Vicuna = 2, Fovea3D Qwen = 4, 3D-LLaVA = 8). Coordinates are axis-aligned, centred horizontally and converted from Z-up to Y-up. Masks and point ordering are unchanged. The exporter checks every mask after packing.

Preview locally with `python3 -m http.server 8000`, then open `http://localhost:8000`. Check desktop and mobile layouts, all scene/model selections, camera controls, cutaway, keyboard access, architecture expansion and citation copying before publishing to GitHub Pages.

## Citation

```bibtex
@article{mei2026fovea3d,
  title   = {{Fovea3D}: Where to spend scene tokens in {3D} large multimodal models},
  author  = {Mei, Guofeng and Xiao, Qinfeng and Qu, Wentao and Ruan, Zanxi
             and Jiang, Chenhan and Yang, Bo and Yick, Kit-lun
             and Cristani, Marco and Wang, Yiming and Poiesi, Fabio},
  journal = {arXiv preprint},
  year    = {2026}
}
```
