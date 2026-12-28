# SQL Server Explorer & Data Grid

Extension hỗ trợ kết nối, truy vấn và quản lý dữ liệu SQL Server trực tiếp ngay trong Visual Studio Code.

## Tính năng chính
- Quản lý nhiều kết nối SQL Server qua VS Code Settings (`sql-table-reader.connections`).
- Duyệt danh sách Database & Table trên Sidebar kèm bộ lọc tìm kiếm và cache thông minh.
- Chỉnh sửa dữ liệu trực tiếp trên Data Grid (Thêm, Nhân bản, Sửa, Xóa, gán nhanh `NULL` và `GETDATE()`).
- Trình soạn thảo SQL Command có tô màu từ khóa, gợi ý tự động (Autocomplete) và tự động phân trang.
- Sinh nhanh câu lệnh `SELECT`, `INSERT`, `UPDATE`, `DELETE` và xuất dữ liệu ra tệp `CSV` / `JSON`.
- Quản lý tệp kịch bản `.sql` và chạy nhanh (`Run Now`) theo kết nối và Schema tùy chọn.

## Phím tắt trong SQL Command

| Phím | Chức năng |
| --- | --- |
| `Ctrl + Enter` (`Cmd + Enter` trên macOS) | Chạy câu SQL. Nếu có vùng chọn thì chỉ chạy phần được chọn. |
| `Ctrl + Space` | Mở gợi ý bảng, cột và từ khóa. |
| `↑` / `↓` | Di chuyển trong danh sách gợi ý. |
| `Tab` hoặc `Enter` | Chọn gợi ý đang được đánh dấu. |
| `Esc` | Đóng danh sách gợi ý. |
| `Ctrl + /` | Bật/tắt comment cho dòng hoặc vùng chọn. |
| `Ctrl + Shift + F` | Format câu SQL (hoặc vùng chọn). |

## Các lệnh thường dùng

- **SQL Server: Lịch sử truy vấn**: xem và mở lại các câu đã chạy.
- **SQL Server: Đặt mật khẩu kết nối**: lưu mật khẩu trong SecretStorage của VS Code, không lưu trong settings.
- **Nút CREATE TABLE** trên thanh "Sinh SQL" của Data Grid: sinh lệnh `CREATE TABLE` của bảng đang mở.
- **Nút Hủy** cạnh nút Chạy SQL: dừng truy vấn đang chạy.

Câu SQL có dòng `GO` được tách thành các batch và chạy lần lượt, giống SSMS.