# Real AI Verification Summary (Google Colab GPU)

**Verified Source:** `checkpoint/web-final-verified` (`c898c22`)  
**Official Notebook:** `ai-service/notebooks/colab_gpu_dev_and_spike.ipynb`

## Verified Runtime & Model Provenance

- **GPU:** `NVIDIA A100-SXM4-40GB`
- **Python / PyTorch / CUDA:** Python `3.13.18`, `torch==2.14.1+cu130`, `torchvision==0.29.1+cu130`, CUDA `13.0`
- **Pose2D:** `yolo11s-pose.pt` (`ultralytics==8.3.55`, SHA-256: `1060bda4a27012060eca246f9b2adeea22eabb045a1e58f8d229be29b7ebc2ba`)
- **Pose3D:** `AsukaCamellia/TCPFormer` @ `4949a680272232c332bb12b40a3feaf900609b05` with `TCPFormer_h36m_81_405.pth.tr` (SHA-256: `2dcde1d61cf6f8d2e6ab91965af5dd184f24091f0a24b79b36b4217d9a2067e3`)

## Experimental Results

- **Direct Inference (`app.adapters.*`, CUDA, Monocular Left View):**
  - Peak measured VRAM: `229.35 MB`
  - Teacher clip: `199` frames (`validFrameRatio: 1.0`, `0.278s` sample, `13.937s` Pose2D, `5.031s` Pose3D)
  - Student clip: `277` frames (`validFrameRatio: 1.0`, `0.327s` sample, `3.815s` Pose2D, `1.723s` Pose3D)
  - DTW scoring: `0.0489s`, **Score: `71.4`**, `8` mistakes
- **FastAPI `TestClient` Real-Mode Integration:**
  - `GET /v1/health`: `mode: "real"`, `gpuAvailable: true` (no fallback)
  - `reference` → `grading` round trip: **Score `71.4`**, exported `pose3d.json`, `result.json`, `report.html`, `report.zip`
- **Scoring Sanity Checks:**
  - Identical pose self-comparison: **`100.0`**, `0` mistakes
  - Different motion comparison: **`51.4`**

## Unverified Scope

- Dual-angle (`Left + Right`) Real AI inference accuracy remains unverified.
- Scoring calibration against human/choreographer annotations remains unverified.
- Full-stack Windows Real GPU integration (`setup.ps1 -Mode real` / `start.ps1 -Mode real`) remains unverified.
