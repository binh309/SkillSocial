# Hướng Dẫn Cài Đặt và Vận Hành SkillSocial (Dance Skill System - IT4409)

Tài liệu này hướng dẫn thành viên trong nhóm cài đặt, cấu hình và vận hành hệ thống **SkillSocial** từ một bản clone mới trên máy tính **Windows 10/11**. Các lệnh kỹ thuật trong khối mã được giữ nguyên bằng tiếng Anh để chạy trực tiếp trên PowerShell.

---

## 1. Yêu cầu Phần cứng và Phần mềm trên Windows

### Phần mềm bắt buộc
| Thành phần | Yêu cầu hỗ trợ | Ghi chú kiểm chứng |
|---|---|---|
| **Hệ điều hành** | Windows 10 / Windows 11 (64-bit) | Sử dụng PowerShell 5.1+ |
| **Git** | Git for Windows bản mới | Dùng để clone repo và clone `TCPFormer` |
| **Node.js & npm** | **Node.js 22 LTS** (`>= 22.13.0`, kèm `npm`) | `backend/package.json` khai báo `>=22.13.0`; `setup.ps1` chặn `< 20` và cảnh báo `< 22` |
| **PostgreSQL** | **PostgreSQL 16+** chạy trên `127.0.0.1:5432` | Docker không bắt buộc nếu đã cài PostgreSQL Windows service |
| **Python** | **Python 3.10 – 3.12** (khuyến nghị `3.10` hoặc `3.12`) | Cần cho `ai-service/.venv` và script tạo report khi seed |
| **FFmpeg** | Đã tích hợp sẵn qua `ffmpeg-static` trong `backend/package.json` | Không cần cài FFmpeg rời nếu `npm ci` hoàn tất bình thường |

### Phần cứng
- **Chế độ Mock (`-Mode mock`):** Máy tính thông thường (chỉ dùng CPU), tối thiểu 8 GB RAM, ~4 GB dung lượng trống.
- **Chế độ Real AI (`-Mode real`):** Máy tính có **GPU NVIDIA hỗ trợ CUDA**, đã cài NVIDIA Driver mới nhất (`nvidia-smi` hoạt động), tối thiểu 16 GB RAM và ~8 GB dung lượng trống cho PyTorch CUDA + model checkpoints (`yolo11s-pose.pt` và `TCPFormer_h36m_81_405.pth.tr`).

---

## 2. Phân biệt Tương thích Đã kiểm chứng và Chưa kiểm chứng

Để tránh hiểu nhầm khi kiểm thử trên máy mới, nhóm cần phân biệt rõ:

- **Đã kiểm chứng (Verified):**
  - Chạy toàn bộ hệ thống trên **Windows ở chế độ Mock** (`start.ps1 -Mode mock`, `health-check.ps1 -ExpectedMode mock`, `stop.ps1`).
  - Pipeline **Real AI (`YOLO11s-pose` + `TCPFormer`)** đã kiểm chứng thành công trên **Google Colab Linux** (`NVIDIA A100-SXM4-40GB`, Python `3.13.18`, `torch==2.14.1+cu130`, CUDA `13.0`, VRAM đỉnh `229.35 MB`) cho video đơn góc (`Left View`).
  - Toàn bộ unit test (`409` backend, `85` frontend, `50` AI local) và `87` database E2E test đã pass.
- **Chưa kiểm chứng (Pending / Unverified Assumptions):**
  - Chạy `setup.ps1` từ **fresh clone** trên một máy Windows hoàn toàn sạch chưa được chạy thử trực tiếp.
  - Chạy **full-stack Real GPU mode trên Windows native** (`setup.ps1 -Mode real` / `start.ps1 -Mode real` với baseline `Python 3.10–3.12` + `torch==2.2.1+cu121`) là cấu hình giả định tương thích, chưa được nghiệm thu end-to-end trên máy Windows GPU thực tế.
  - Suy luận **Real AI hai góc quay đồng thời (`Left + Right`)** chưa được kiểm chứng thực tế trên GPU.

---

## 3. Kiểm tra NVIDIA Driver và CUDA (Nếu chạy Real Mode)

Mở PowerShell và kiểm tra xem hệ thống đã nhận GPU NVIDIA chưa:

```powershell
nvidia-smi
nvidia-smi --query-gpu=name,driver_version --format=csv,noheader
```

- Nếu lệnh trả về tên GPU và phiên bản driver (không báo lỗi), máy sẵn sàng để thử cài `Real mode`.
- Nếu máy không có GPU NVIDIA hoặc `nvidia-smi` không tồn tại, hãy sử dụng **`-Mode mock`** cho toàn bộ các bước dưới đây.

Kiểm tra nhanh phiên bản công cụ cơ bản:

```powershell
git --version
node -v
npm -v
python --version
```

---

## 4. Clone Repository

Chọn thư mục làm việc (ví dụ `C:\workspace\`) và clone repository công khai `SkillSocial`:

```powershell
git clone https://github.com/<your-username>/SkillSocial.git
cd SkillSocial
```

> Lưu ý: Repository public `SkillSocial` sử dụng nhánh mặc định `main`. Các script PowerShell bên dưới tự động xác định đường dẫn theo thư mục gốc của repo (kể cả đường dẫn có khoảng trắng).

---

## 5. Cấu hình PostgreSQL An Toàn

1. Đảm bảo dịch vụ PostgreSQL 16+ đang chạy trên cổng `5432`.
2. Kết nối vào PostgreSQL bằng tài khoản quản trị (`postgres` qua `psql` hoặc pgAdmin) và tạo role + database riêng cho hệ thống:

```sql
CREATE ROLE dance_skill WITH LOGIN PASSWORD '<your-strong-password>';
CREATE DATABASE dance_skill OWNER dance_skill;
```

> **Lưu ý bảo mật:** Tự đặt mật khẩu mạnh riêng trên máy của bạn. Không dùng mật khẩu mặc định cho môi trường triển khai thật, không ghi mật khẩu vào tài liệu hay commit lên Git. Các file `.env` đã nằm trong `.gitignore`.

---

## 6. Chạy Script Cài đặt (`setup.ps1`)

Script `setup.ps1` tự động kiểm tra điều kiện hệ thống, tạo `ai-service/.venv`, cài đặt thư viện Python trước khi seed (vì script tạo artifact dùng Python renderer), tạo các file `.env` từ `.env.example` (không ghi đè file cũ), cài `npm ci`, chạy Prisma migrate và build `backend`/`frontend`.

### Lựa chọn A — Cài đặt Chế độ Mock (CPU-only, ổn định trên mọi laptop)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\setup.ps1 -Mode mock -SeedDemo
```

### Lựa chọn B — Cài đặt Chế độ Real GPU (Mặc định, yêu cầu NVIDIA GPU)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\setup.ps1 -Mode real -SeedDemo
```

### Các tham số của `setup.ps1`
- `-Mode real | mock`: Mặc định là `real`.
- `-SeedDemo`: Nạp thêm tài khoản và bài học/bài nộp mẫu (idempotent, không xóa dữ liệu hiện có). Bỏ cờ này nếu chỉ muốn database trống sau migration.
- `-SkipBuild`: Bỏ qua bước `npm run build` ở `backend/` và `frontend/`.
- `-DbUrl "postgresql://..."`: Tùy chọn truyền chuỗi kết nối PostgreSQL trực tiếp để chạy không cần nhập tay (không bị ghi ra log).

Trong lần chạy đầu tiên khi chưa có `backend/.env`, script sẽ yêu cầu nhập mật khẩu PostgreSQL của user `dance_skill` (ký tự nhập được ẩn) và tự động URL-encode mật khẩu trước khi lưu vào `backend/.env`, đồng thời tự sinh `AI_API_KEY` đồng bộ giữa `backend/.env` và `ai-service/.env`.

---

## 7. Cài đặt Model AI Tự động và Khôi phục Thủ công

Ở chế độ `-Mode real`, `setup.ps1` tự động gọi `scripts/install-ai-models.ps1`. Bạn cũng có thể chạy hoặc kiểm tra độc lập bất kỳ lúc nào:

```powershell
# Tải và xác minh toàn bộ model
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install-ai-models.ps1

# Chỉ kiểm tra hash và commit mà không tải lại
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install-ai-models.ps1 -CheckOnly
```

### Cấu trúc thư mục `_external_models/`
```text
_external_models/
  TCPFormer/                                  # Commit: 4949a680272232c332bb12b40a3feaf900609b05
    configs/h36m/TCPFormer_h36m_81.yaml
  checkpoints/
    TCPFormer_h36m_81_405.pth.tr
    yolo11s-pose.pt
```

### Khôi phục khi tải tự động thất bại (ví dụ Google Drive giới hạn quota `gdown`)
1. Tải thủ công 2 file checkpoint:
   - `TCPFormer_h36m_81_405.pth.tr` (Google Drive ID: `14D_gfCflgl67-nl0L2MJijbARizbphnP`)
     - SHA-256 chuẩn: `2dcde1d61cf6f8d2e6ab91965af5dd184f24091f0a24b79b36b4217d9a2067e3`
   - `yolo11s-pose.pt` (`https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11s-pose.pt`)
     - SHA-256 chuẩn: `1060bda4a27012060eca246f9b2adeea22eabb045a1e58f8d229be29b7ebc2ba`
2. Đặt hai file vào đúng thư mục `_external_models\checkpoints\`.
3. Kiểm tra lại mã SHA-256 trên PowerShell:
   ```powershell
   Get-FileHash -Algorithm SHA256 .\_external_models\checkpoints\TCPFormer_h36m_81_405.pth.tr
   Get-FileHash -Algorithm SHA256 .\_external_models\checkpoints\yolo11s-pose.pt
   ```
4. Chạy lại lệnh xác minh:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install-ai-models.ps1 -CheckOnly
   ```

> **Lưu ý bản quyền:** Mã nguồn gốc dự án dùng giấy phép `AGPL-3.0-only`, nhưng các file checkpoint bên thứ ba (`TCPFormer_h36m_81_405.pth.tr` huấn luyện trên Human3.6M và `yolo11s-pose.pt` của Ultralytics) không đi kèm trong repo và vẫn tuân theo điều khoản bản quyền gốc của từng bên.

---

## 8. Lệnh Khởi động, Kiểm tra Sức khỏe và Dừng Hệ thống

### Khởi động toàn bộ dịch vụ (`start.ps1`)
Script khởi động tuần tự `ai-service` (port `8000`) -> `backend` (port `3000`) -> `frontend` (port `5173`):

```powershell
# Chạy chế độ Mock
powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1 -Mode mock

# Chạy chế độ Real GPU (mặc định nếu bỏ -Mode)
powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1 -Mode real
```

- Tùy chọn `-FrontendDev`: Dùng Vite dev server (`vite`) thay cho `vite preview`.
- Mở trình duyệt tại: **`http://127.0.0.1:5173`**

### Kiểm tra trạng thái (`health-check.ps1`)
```powershell
# Kiểm tra khớp đúng mode đang chạy (mock hoặc real)
powershell -NoProfile -ExecutionPolicy Bypass -File .\health-check.ps1 -ExpectedMode mock
powershell -NoProfile -ExecutionPolicy Bypass -File .\health-check.ps1 -ExpectedMode real
```
Script kiểm tra:
1. PostgreSQL (`127.0.0.1:5432`) đang mở.
2. AI Service (`http://127.0.0.1:8000/v1/health`) trả về `status=ok`, đúng `mode`, và `gpuAvailable=true` nếu kiểm tra `real`.
3. Backend (`http://127.0.0.1:3000/it4788/ai-jobs/health`) xác nhận `backendOnline=true`, `aiServiceReachable=true`, `workerState` không lỗi và đúng chế độ `REAL_*` hoặc `*_MOCK`.
4. Frontend (`http://127.0.0.1:5173`) trả HTTP `200`.

### Dừng hệ thống an toàn (`stop.ps1`)
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\stop.ps1
```
Script đọc thông tin PID từ `.run\pids.json`, đối chiếu tên tiến trình, thời điểm khởi tạo và command line thuộc repo rồi mới tắt (từ chối tắt nhầm tiến trình lạ và giữ nguyên PostgreSQL service).

---

## 9. Tài khoản Demo Đã Xác Minh (Khi dùng `-SeedDemo`)

Tất cả tài khoản mẫu dùng chung mật khẩu phát triển: **`Dance123`** *(chỉ dùng cho môi trường dev/test cục bộ)*.

| Vai trò | Số điện thoại | Mật khẩu | Tên hiển thị & Ghi chú |
|---|---|---|---|
| **Admin (`ADMIN`)** | `0900000099` | `Dance123` | `System Admin` — Quản trị và duyệt báo cáo vi phạm |
| **Teacher (`GV`)** | `0900000001` | `Dance123` | `Ms. Minh Anh` — Khóa *Contemporary & Ballet Fundamentals* |
| **Teacher (`GV`)** | `0900000003` | `Dance123` | `Mr. Hoang Nam` — Khóa *Hip-Hop & Groove Foundations* |
| **Teacher (`GV`)** | `0900000007` | `Dance123` | `Ms. Thu Ha` — Khóa *Traditional & Folk Choreography* |
| **Teacher (`GV`)** | `0900000008` | `Dance123` | `Mr. Quoc Bao` — Khóa mới (0 học viên ghi danh) |
| **Student (`HV`)** | `0900000002` | `Dance123` | `Alex Nguyen` — Đã ghi danh khóa của Ms. Minh Anh |

---

## 10. Xử lý Lỗi Thường Gặp (Troubleshooting)

1. **`PostgreSQL is not reachable on 127.0.0.1:5432`**
   - Mở `services.msc` trên Windows, tìm dịch vụ `postgresql-x64-16` (hoặc phiên bản tương ứng) và chọn **Start**.
2. **`Port 8000 / 3000 / 5173 is already in use`**
   - Chạy `powershell -NoProfile -ExecutionPolicy Bypass -File .\stop.ps1`. Nếu cổng vẫn bận do tiến trình cũ, kiểm tra bằng `Get-NetTCPConnection -LocalPort 3000,5173,8000`.
3. **Lỗi cài `torch==2.2.1+cu121` trong `setup.ps1 -Mode real`**
   - Kiểm tra `python --version`. Baseline `D-009` cần **Python 3.10 – 3.12**; Python 3.13+ thường không có wheel `2.2.1+cu121`. Xóa thư mục `ai-service\.venv` và chạy lại với Python 3.10–3.12.
4. **`Real mode requires CUDA, but torch.cuda.is_available() is False`**
   - Kiểm tra `nvidia-smi` và cập nhật NVIDIA Driver. Để kiểm thử luồng web không cần GPU, chuyển sang `.\setup.ps1 -Mode mock` và `.\start.ps1 -Mode mock`.
5. **Lỗi `Checksum mismatch` khi chạy `install-ai-models.ps1`**
   - Xóa file tải dở trong `_external_models\checkpoints\` và chạy lại script hoặc tải thủ công theo Mục 7.
6. **Lỗi khi chạy `npm run start:dev` ở `backend/`**
   - `backend/package.json` có hook `prestart:dev` gọi `npm run lint:check` (hiện còn 225 lỗi lint/prettier cũ). Hãy dùng `.\start.ps1` (chạy bản build `dist\src\main.js`) hoặc chạy `npm run build` rồi `npm run start:prod`.

---

## 11. Bảo toàn Dữ liệu và Chạy lại An toàn

- **Không ghi đè cấu hình:** `setup.ps1` chỉ tạo `backend/.env`, `ai-service/.env`, `frontend/.env` nếu file chưa tồn tại; các lần chạy lại sẽ giữ nguyên file hiện có.
- **Chuyển đổi giữa Mock và Real sau khi đã setup:** Mở `ai-service/.env`, chỉnh `AI_MODE=mock` (với `AI_DEVICE=cpu`) hoặc `AI_MODE=real` (với `AI_DEVICE=cuda`), sau đó khởi động lại bằng `.\stop.ps1` và `.\start.ps1 -Mode <mode>`.
- **Database và Media:** `prisma:migrate` chỉ áp dụng các migration chưa chạy; `prisma:seed` là **idempotent** (dùng UUID cố định và `upsert`), không xóa bài đăng, video đã upload trong `backend/storage/media/` hoặc báo cáo AI trong `backend/storage/ai-artifacts/`.
- **Nhật ký tiến trình:** Log chạy dịch vụ được lưu tại `.run\ai-service.out.log`, `.run\ai-service.err.log`, `.run\backend.out.log`, `.run\backend.err.log`, `.run\frontend.out.log`, `.run\frontend.err.log`.
