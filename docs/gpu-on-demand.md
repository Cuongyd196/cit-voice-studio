# Bộ hỗ trợ GPU tải theo yêu cầu

Bản desktop chỉ kèm `tools/uv.exe`; không kèm PyTorch, torchaudio hay
transformers. Build bằng `scripts/build_desktop_exe.bat` để có công cụ này trong bundle.
Người dùng bản `.exe` cũ phải cập nhật app để nhận thay đổi.

Trong Settings, máy NVIDIA chưa có thư viện sẽ hiện **Cài hỗ trợ GPU**.
Nút này tải mô hình và cài thư viện ở worker nền, kể cả khi mô hình đã có sẵn.
Máy CPU không tải thư viện GPU. Backend chạy bằng Python riêng cũng cài được
từ Settings khi tìm thấy công cụ `uv`, không yêu cầu cờ PyInstaller.

Lần đầu cần mạng và ít nhất 12 GB trống. Python được chọn cùng major/minor với
app; dữ liệu nằm trong `gpu_venv/<phiên bản Python>` cạnh app, hoặc
`%LOCALAPPDATA%/CitVoiceStudio/gpu_venv` nếu thư mục app chỉ đọc.
Trên Windows, app tự tải từng file theo `apps/offline_pack_lock.json` vào
`gpu_venv/download`: không giới hạn thời gian, đứt mạng thì tự nối lại, huỷ hay tắt app
thì lần sau tải tiếp, cài xong mới xoá. Linux chưa có khoá nên vẫn tải thẳng bằng uv.
Cache tải và Python dùng chung nằm trong thư mục cha. PyTorch 2.8.0 / torchaudio
2.8.0 lấy từ kho CUDA cu128; transformers 4.57.6 và safetensors lấy từ PyPI.

Giao diện hiển thị từng bước cài, không dùng phần trăm tải mô hình để biểu diễn
dung lượng bộ GPU. Huỷ dừng tiến trình cài; Thử lại dùng lại cache đã tải.
App kiểm tra import và phép tính CUDA trong Python riêng rồi trong tiến trình
app trước khi áp dụng mô hình. Nếu chỉ bước nạp vào app thất bại, người dùng
được hướng dẫn khởi động lại để nạp thư viện ngay từ đầu.

## Cài từ file đã tải sẵn

Dành cho máy mạng chậm: tải file zip từ
[thư mục Google Drive](https://drive.google.com/drive/folders/1GG0JPfWy8E3gc84YRuC_f-wFn4FlIO_6)
(nút **Tải gói** trong app) hoặc chép qua USB, rồi vào Cài đặt →
Mô hình AI → **Chọn file zip** hoặc **Chọn thư mục**. Bước cài này không cần mạng. Chọn
một thư mục chứa nhiều zip thì cài hết trong một lần.

- Gói GPU (chỉ có cho Windows) là thư viện chạy, không có mô hình. Mô hình GPU cần cả hai:
  gói GPU và gói của mô hình đó. Gói mô hình dùng được trên mọi hệ điều hành.
- Tạo gói bằng `python scripts/make_offline_packs.py all`, file ra ở `dist/`. Không nêu tên
  gói thì script liệt kê các gói hiện có.
- `apps/offline_pack_lock.json` ghi tên, dung lượng và SHA-256 của từng file. App từ chối
  gói thiếu file hoặc có file khác mã, trước khi đụng tới những gì đang có trên máy. Vì
  vậy có thể đưa gói lên bất kỳ nơi nào.
- Trước mỗi bản phát hành, chạy `make_offline_packs.py --lock` cho các gói có thay đổi rồi
  tạo lại zip và thay file trên Drive. App chỉ nhận gói khớp với khoá của chính nó.
- Kokoro chưa có gói, vì còn cần bộ tách âm GPL tải từ PyPI.
- Đừng nén `gpu_venv` để chia sẻ: thư mục đó ghi cứng đường dẫn của máy đã cài.

## Kiểm tra bản phát hành trên Windows NVIDIA

1. Build `.exe` mới và xác nhận `_internal/tools/uv.exe` tồn tại. Kiểm tra
   không có torch/CUDA trong bundle CPU.
2. Trên máy RTX 3060 với driver phù hợp, không cài Python/uv trong PATH,
   mở Settings và bấm Cài hỗ trợ GPU. Xác nhận các bước cài hiện rõ.
3. Chờ cài xong, xác nhận GPU được áp dụng và tổng hợp thử một câu.
4. Mở lại app: dùng lại thư viện đã cài, không tải bộ GPU lần nữa.
5. Kiểm tra huỷ khi đang cài, mạng lỗi rồi Thử lại, thiếu dung lượng,
   thư mục cài chỉ đọc và mô hình có sẵn nhưng chưa có thư viện GPU.
6. Trên máy CPU, mở app và dùng bản int8: không tải bộ hỗ trợ GPU.

Các unit test dùng mô phỏng GPU và mạng; không thay thế kiểm tra `.exe` trên
RTX 3060 thật.
