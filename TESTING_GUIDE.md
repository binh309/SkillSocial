# Hướng Dẫn Kiểm Thử và Nghiệm Thu SkillSocial (IT4409)

Tài liệu này cung cấp checklist kiểm thử thực tế cho nhóm phát triển khi nghiệm thu trên máy Windows (chế độ **Mock** và **Real GPU**), kèm các bài kiểm tra độ hợp lý của Real AI và mẫu báo cáo lỗi chuẩn.

> **Cảnh báo bảo mật & riêng tư:** Khi gửi báo cáo lỗi hoặc trao đổi trong nhóm/GitHub, **tuyệt đối không** chia sẻ công khai mật khẩu, file `.env`, `DATABASE_URL`, `AI_API_KEY`, session token, hoặc video cá nhân chưa được phép công bố.

---

## 1. Checklist Kiểm Thử Chức Năng & Tích Hợp

### A. Cài đặt từ Fresh Clone & Khởi động Hệ thống
- [ ] **Fresh-clone setup (`setup.ps1`)**
  - **Thao tác:** Clone repo mới, tạo database `dance_skill`, chạy `powershell -NoProfile -ExecutionPolicy Bypass -File .\setup.ps1 -Mode mock -SeedDemo` (hoặc `-Mode real -SeedDemo`).
  - **Kết quả mong đợi:** Script tạo `.venv`, sinh `backend/.env`, `ai-service/.env`, `frontend/.env` mà không báo lỗi; `prisma:migrate` và `prisma:seed` thành công; `backend` và `frontend` build sạch.
- [ ] **Khởi động Mock Mode**
  - **Thao tác:** Chạy `.\start.ps1 -Mode mock` rồi `.\health-check.ps1 -ExpectedMode mock`.
  - **Kết quả mong đợi:** Cả 4 dịch vụ (`PostgreSQL`, `AI Service:8000`, `Backend:3000`, `Frontend:5173`) báo `[OK]`. Trên Navbar web hiển thị badge **`Mock AI`**.
- [ ] **Khởi động Real Mode (trên máy có NVIDIA GPU)**
  - **Thao tác:** Chạy `.\start.ps1 -Mode real` rồi `.\health-check.ps1 -ExpectedMode real`.
  - **Kết quả mong đợi:** `AI Service` báo `mode=real`, `gpu=True`; `Backend` báo `mode=REAL_*`; `health-check.ps1` thoát mã `0`. Trên Navbar hiển thị **`Real GPU: TCPFormer`**. Nếu GPU/CUDA lỗi, `start.ps1 -Mode real` phải **từ chối chạy** (không tự tụt về Mock).

---

### B. Luồng Dạy & Học Cốt Lõi (Reference, Enrollment, Submission)
- [ ] **Giáo viên tạo bài mẫu (Teacher Reference Creation)**
  - **Thao tác:** Đăng nhập Teacher (`0900000001` / `Dance123`), bấm **Create Reference Lesson**, nhập tiêu đề/mô tả và chọn 1 hoặc 2 video hợp lệ (10–120 giây).
  - **Kết quả mong đợi:** Bài mẫu được tạo thành công, tự gắn hashtag `#course_<id>` và `#ex_<id>`, hiển thị ngay trên **Learning Feed** và trong **Course Lessons** của giáo viên.
- [ ] **Học viên xin vào khóa học & Giáo viên duyệt (Enrollment & Approval)**
  - **Thao tác:** Đăng nhập Student (`0900000002` / `Dance123`) -> vào **Courses** -> gửi yêu cầu tham gia một khóa chưa ghi danh (ví dụ `Mr. Quoc Bao`). Sau đó đăng nhập Teacher tương ứng (`0900000008` / `Dance123`) -> **My Course** -> bấm **Approve** (hoặc **Decline**).
  - **Kết quả mong đợi:** Trạng thái bên học viên chuyển từ `Pending` sang `Enrolled`; danh sách **Enrolled Students** của giáo viên tăng thêm 1; mỗi giáo viên chỉ có đúng 1 khóa học.
- [ ] **Học viên nộp bài từ News Feed và Course Lessons**
  - **Thao tác:** Đăng nhập Student đã ghi danh (`0900000002`), thử bấm **Submit Practice** trực tiếp trên bài mẫu ở **Learning Feed** (`/`) và thử lại từ trang **Course Lessons** (`/courses/:courseId`).
  - **Kết quả mong đợi:** Cả hai điểm vào đều mở modal nộp bài với đúng bài mẫu được chọn sẵn; nộp xong danh sách bài viết được cập nhật ngay.
- [ ] **Video đơn góc và hai góc đồng bộ (Single-angle & Synchronized Dual-angle)**
  - **Thao tác:** Nộp 1 video (`Left View` hoặc `Right View`), sau đó thử nộp 2 video (`Left View` + `Right View`) có độ dài hợp lệ.
  - **Kết quả mong đợi:** Video đơn góc căn giữa khung phát; video 2 góc phát/tua/đổi tốc độ (`0.5x`, `1.0x`) đồng bộ trên `DualVideoPlayer`.
- [ ] **Theo dõi tiến trình AI & kết quả hoàn tất**
  - **Thao tác:** Quan sát thanh trạng thái xử lý AI ngay trên route vừa nộp bài; thử chuyển tab khác rồi quay lại.
  - **Kết quả mong đợi:** Tiến trình chạy ngầm không mất; khi hoàn tất, thẻ bài nộp hiển thị badge điểm **`★ AI Score: <score>/100`** và bình luận **`SystemBot`** kèm nhận xét lỗi từng khớp/khoảng thời gian.
- [ ] **Báo cáo HTML và ZIP**
  - **Thao tác:** Bấm **View HTML Report** và **Download ZIP** tại thẻ kết quả của `SystemBot`.
  - **Kết quả mong đợi:** File HTML mở ngoại tuyến bình thường (có vòng điểm tổng, biểu đồ timeline, danh sách lỗi, chi tiết kỹ thuật); file ZIP tải về chứa đủ `pose3d.json`, `result.json`, `report.html`.
- [ ] **Luyện tập lại (Repeated Practice)**
  - **Thao tác:** Trên bài mẫu đã từng nộp, bấm **Practice Again** và nộp một video mới.
  - **Kết quả mong đợi:** Tạo một bài nộp và lượt chấm điểm **độc lập mới**, không ghi đè điểm hay báo cáo của lần nộp trước.

---

### C. Kiểm tra Dữ liệu Không Hợp Lệ & Phân quyền (Validation & RBAC)
- [ ] **Từ chối video không hợp lệ (Invalid Video Rejection)**
  - **Thao tác:** Thử chọn file sai định dạng (`.txt`, `.avi`), file `> 100 MB`, video ngắn `< 10s` (ví dụ `5s`), video dài `> 120s`, hoặc nộp thiếu video.
  - **Kết quả mong đợi:** Giao diện chặn và báo lỗi tiếng Anh rõ ràng trước khi upload (hoặc backend trả lỗi HTTP `400`/`413` với code `1006` cho file quá lớn); **không** tạo bài viết rác hay AI job.
- [ ] **Phân quyền Teacher / Student / Admin**
  - **Thao tác:**
    1. Teacher (`0900000001`): kiểm tra nút Edit/Delete **không xuất hiện** trên bài mẫu đã đăng (backend cũng từ chối nếu gọi API).
    2. Student (`0900000002`): thử nộp bài vào khóa chưa ghi danh hoặc đang `Pending`.
    3. Student/Teacher: thử truy cập `/admin` hoặc gọi API quản trị.
    4. Admin (`0900000099`): vào `/admin`, xem danh sách báo cáo (`Inspect Post`, `Delete Post`), xác nhận Admin không thể tự khóa/xóa chính mình.
  - **Kết quả mong đợi:** Tất cả hành vi trái quyền đều bị chặn ở cả UI và backend (`401`/`403` hoặc thông báo quyền hợp lệ).

---

### D. Tìm kiếm, Thông báo, Tin nhắn, Chặn & Bảo toàn Dữ liệu
- [ ] **Tìm kiếm không phụ thuộc thứ tự từ (Order-independent Search)**
  - **Thao tác:** Gõ `"Nga thiên hồ múa"` hoặc `#contemporary_dance` vào thanh tìm kiếm trên Navbar.
  - **Kết quả mong đợi:** Trả về bài `"Bài múa Hồ Thiên Nga..."` (hỗ trợ đảo thứ tự từ, không phân biệt hoa/thường; lưu ý tìm kiếm tiếng Việt hiện yêu cầu đúng dấu).
- [ ] **Thông báo & Chế độ âm thanh**
  - **Thao tác:** Mở chuông **Notifications**, mở phần cài đặt âm thanh, thử `Muted`, `Default Chime`, `Voice Alert`, `Recorded Voice` và bấm **Test Sound**; dùng tài khoản khác like/comment hoặc nộp bài để kiểm tra thông báo mới.
  - **Kết quả mong đợi:** Âm thanh phát đúng chế độ đã chọn; thông báo chưa đọc hiển thị chấm xanh và giảm khi bấm đọc.
- [ ] **Tin nhắn 1-1 & Chặn hai chiều (Messages & Bilateral Blocking)**
  - **Thao tác:** Nhắn tin qua lại giữa `Ms. Minh Anh` và `Alex Nguyen`. Sau đó thử **Block** một tài khoản bất kỳ (hoặc giữa Teacher và Student).
  - **Kết quả mong đợi:** Sau khi Block, hai bên **không thể** nhắn tin, xem hồ sơ, like hay comment bài của nhau; nếu là Teacher–Student thì quan hệ ghi danh/yêu cầu chờ bị gỡ bỏ (unblock không tự khôi phục ghi danh), nhưng bài viết và lịch sử tin nhắn cũ vẫn được giữ nguyên.
- [ ] **Khởi động lại & Bảo toàn dữ liệu**
  - **Thao tác:** Chạy `.\stop.ps1` rồi `.\start.ps1 -Mode mock` (hoặc `real`), tải lại trình duyệt.
  - **Kết quả mong đợi:** Toàn bộ bài mẫu, bài nộp, điểm số AI, báo cáo HTML/ZIP và tin nhắn vẫn còn nguyên vẹn.

---

## 2. Kiểm Tra Độ Hợp Lý của Real AI (Real AI Sanity Checks)

Chỉ áp dụng khi chạy hệ thống với **`AI_MODE=real`** trên GPU NVIDIA (hoặc khi đối chiếu với kết quả Colab A100 trong `reports/real-ai-verification.md`):

1. **Identical Pose Scoring (Tự so sánh chính video mẫu):**
   - **Cách thử:** Nộp chính file video của bài mẫu làm bài tập của học viên.
   - **Kết quả mong đợi:** Điểm tổng đạt **`100.0 / 100`** (hoặc xấp xỉ tuyệt đối `>= 99.5` do sai số nén/lấy mẫu lại nếu re-encode), **`0` lỗi sai** được phát hiện.
2. **Similar Motion (Động tác tương đồng, lệch nhẹ nhịp/góc):**
   - **Cách thử:** Nộp video thực hiện đúng bài múa nhưng hơi chậm/nhanh nhịp hoặc tay hơi thấp hơn bài mẫu.
   - **Kết quả mong đợi:** Điểm ở mức trung bình–khá (ví dụ mốc tham khảo trên Colab A100 là **`71.4 / 100`**), bảng **Detected Mistakes** chỉ đúng vùng khớp và khoảng giây bị lệch.
3. **Different Motion (Động tác hoàn toàn khác):**
   - **Cách thử:** Nộp một video nhảy khác hẳn động tác của bài mẫu.
   - **Kết quả mong đợi:** Điểm thấp hơn rõ rệt so với video tương đồng (mốc tham khảo trên Colab A100 là **`51.4 / 100`**).
4. **Đối chiếu Real vs. Mock Mode:**
   - **Cách thử:** Kiểm tra `.\health-check.ps1 -ExpectedMode real` và xem `Technical Details` trong `report.html`.
   - **Kết quả mong đợi:** `AI Service` trả `mode=real`, `gpuAvailable=true`, `poseType: "3d"`, không có dấu hiệu fallback về `mock` hay `fallback_2d`.
5. **Xử lý hai góc quay đồng bộ (Left + Right):**
   - **Cách thử:** Nộp bài có cả `Left View` và `Right View`, mở `DualVideoPlayer` kiểm tra đồng bộ thời gian phát.
   - **Lưu ý phạm vi:** Hiện tại độ chính xác suy luận Real GPU đồng thời cả 2 góc (`Left + Right`) chưa được nghiệm thu thực tế trên Windows GPU; cần ghi nhận rõ kết quả quan sát thực tế vào báo cáo nghiệm thu.

---

## 3. Mẫu Báo Cáo Lỗi (Bug Report Template)

Khi phát hiện lỗi, sao chép mẫu dưới đây và điền đầy đủ thông tin *(không đính kèm `.env`, mật khẩu hay dữ liệu nhạy cảm)*:

```markdown
### Mô tả ngắn gọn lỗi
[Ví dụ: Nộp video hợp lệ ở Real mode bị treo ở trạng thái Pending]

### Thông tin môi trường (Machine Specifications)
- Hệ điều hành: [VD: Windows 11 23H2]
- CPU / RAM: [VD: Ryzen 7 / 16 GB]
- GPU & NVIDIA Driver: [VD: RTX 3060 12GB / Driver 560.xx (hoặc Không có GPU)]
- Phiên bản Node.js / Python / PostgreSQL: [kết quả `node -v`, `python --version`, PostgreSQL xx]
- Chế độ chạy (`Mode`): [`mock` / `real`]

### Các bước tái hiện (Steps to Reproduce)
1. ...
2. ...
3. ...

### Kết quả mong đợi (Expected Result)
...

### Kết quả thực tế (Actual Result)
...

### Log liên quan & Ảnh chụp màn hình
- Output của `.\health-check.ps1 -ExpectedMode <mock|real>`:
  ```text
  [dán kết quả tại đây]
  ```
- Trích đoạn lỗi từ `.run\ai-service.err.log` / `.run\backend.err.log` / Browser DevTools Console (đã ẩn thông tin bí mật nếu có):
  ```text
  [dán log lỗi tại đây]
  ```
- Ảnh chụp màn hình: [đính kèm ảnh UI nếu có]
```
