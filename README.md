# SQL Explorer & Data Grid

Extension hỗ trợ kết nối, truy vấn và quản lý dữ liệu trên nhiều loại cơ sở dữ liệu trực tiếp ngay trong Visual Studio Code: SQL Server, SQLite, MySQL và PostgreSQL.

## Tính năng

### Kết nối và Sidebar

- Quản lý nhiều kết nối SQL Server qua VS Code Settings.
- Duyệt **Tables**, **Views** và **Stored Procedures** trực tiếp trên Sidebar.
- Xem định nghĩa View và Stored Procedure trong SQL Editor.
- Xem danh sách các bảng được một Stored Procedure tham chiếu.
- Tìm nhanh đối tượng trong Sidebar; tự động làm mới giao diện khi cấu hình kết nối thay đổi.
- Cache danh sách bảng và metadata cột để giảm số lần truy vấn SQL Server.
- Mở nhanh SQL Editor từ database đang chọn.

### Data Grid

- Xem dữ liệu bảng hoặc View trong Data Grid.
- Phân trang dữ liệu truy vấn để tránh tải quá nhiều dòng cùng lúc.
- Chỉnh sửa dữ liệu trực tiếp: thêm, nhân bản, sửa và xóa dòng.
- Gán nhanh các giá trị đặc biệt như `NULL` và `GETDATE()`.
- Lưu các thay đổi Thêm/Sửa/Xóa trong một transaction.
- Tự động tải lại dữ liệu sau khi lưu thành công.
- Chạy SQL tùy chọn ngay trong Data Grid và hủy truy vấn đang chạy.
- Sinh nhanh `SELECT`, `INSERT`, `UPDATE`, `DELETE` hoặc `CREATE TABLE`.
- Bảo vệ thao tác chỉnh sửa: dữ liệu chỉ được cập nhật khi xác định được bảng nguồn, schema và khóa chính phù hợp.

### SQL Editor

- Tô màu từ khóa, chuỗi, comment và đối tượng SQL.
- Gợi ý bảng, cột và từ khóa dựa trên metadata của kết nối hiện tại.
- Chạy toàn bộ câu SQL hoặc chỉ vùng đang chọn.
- Hỗ trợ câu SQL chứa `GO`, được tách thành nhiều batch và chạy lần lượt.
- Hiển thị nhiều Result Set riêng biệt.
- Hủy truy vấn đang chạy.
- Chỉnh sửa, lưu và làm mới từng Result Set khi Result Set đó được xác định là có thể sửa.
- Các `SELECT` đơn bảng có `WHERE` vẫn giữ khả năng chỉnh sửa nếu chứa đủ khóa chính; `JOIN` cấp ngoài cùng và truy vấn tổng hợp vẫn là chỉ đọc.
- Format câu SQL bằng `sql-formatter`.
- Ghi nhận lịch sử truy vấn gồm trạng thái thành công, lỗi hoặc bị hủy.

### Nhóm đối tượng nghiệp vụ

- Tạo nhóm dùng chung cho nhiều kết nối.
- Gom **Table**, **View** và **Stored Procedure** vào cùng một nhóm nghiệp vụ.
- Thêm hoặc bỏ đối tượng khỏi nhóm trực tiếp từ Sidebar.
- Mở các đối tượng trong nhóm như tại cây database: bảng mở Data Grid, View/SP mở SQL Editor.
- Các đối tượng vẫn được hiển thị dù kết nối tương ứng chưa có trong cấu hình hiện tại.
- Xuất và nhập cấu trúc nhóm bằng JSON.
- Khi nhập, dữ liệu hiện có được giữ lại và chỉ thêm nhóm/thành viên mới; các thành viên trùng được bỏ qua.

### Theo dõi dữ liệu

- Theo dõi bảng và nhận thông báo khi số dòng tăng hoặc giá trị cột `IDENTITY` mới được phát hiện.
- Mở nhanh bảng vừa có dữ liệu mới ngay từ thông báo.
- Bật/tắt theo dõi từ menu ngữ cảnh hoặc Command Palette.
- Kiểm tra theo chu kỳ, mặc định mỗi 60 giây và tối thiểu 10 giây.

### Export dữ liệu

- Export **Grid snapshot** đang hiển thị ra `CSV` hoặc `JSON`, bao gồm các thay đổi đang chờ lưu nhưng chưa bao gồm dòng đã xóa.
- Export toàn bộ dữ liệu bảng hoặc toàn bộ kết quả truy vấn bằng streaming để xử lý tập dữ liệu lớn.
- Cho phép hủy Full Export đang chạy.
- Full Export ghi vào file tạm rồi mới chuyển thành file đích để tránh tạo file kết quả chưa hoàn chỉnh.

### Quản lý SQL Script

- Sidebar riêng cho các thư mục và tệp `.sql` trong workspace.
- Tạo file, tạo thư mục, đổi tên, xóa và làm mới danh sách script.
- Chạy file `.sql` ngay bằng **Run Now**.
- Chọn kết nối và schema trước khi chạy script.
- Thêm `GO` để phân tách các batch.

### Kiểm tra dữ liệu hôm nay

- Cấu hình một hoặc nhiều nguồn kiểm tra cho mỗi bảng đích.
- Chuột phải vào bảng ở Sidebar và chọn **SQL Server: Kiểm tra dữ liệu hôm nay**.
- Có thể chọn **SQL Server: Kiểm tra dữ liệu theo ngày...** và nhập ngày `DD/MM/YYYY` để kiểm tra dữ liệu lịch sử.
- Mỗi câu SQL có thể dùng `@today` và `@tomorrow`; hai biến được tính từ `GETDATE()` của SQL Server để tránh lệch ngày/múi giờ với máy chạy VS Code. Cột đầu tiên của dòng đầu tiên phải trả về số.
- Giá trị lớn hơn `0` được xem là nguồn đã có dữ liệu thành công hôm nay.
- Khi tất cả nguồn thành công, item bảng hiện icon tick xanh. Nếu còn nguồn chưa đủ dữ liệu, item hiện cảnh báo và tooltip chi tiết.
- Cấu hình được lưu trong `sql-data-checks.json`.

Ví dụ:

```json
{
  "version": 1,
  "targets": [
    {
      "database": "RawDb",
      "table": "dbo.AggregatedOrders",
      "connection": "Local Dev",
      "checks": [
        {
          "name": "Nguồn POS",
          "database": "PosRawDb",
          "query": "SELECT COUNT_BIG(*) FROM dbo.ImportLog WHERE SourceName = 'POS' AND IsSuccess = 1 AND LogDate >= @today AND LogDate < @tomorrow"
        },
        {
          "name": "Nguồn ERP",
          "database": "ErpRawDb",
          "query": "SELECT COUNT_BIG(*) FROM dbo.ImportLog WHERE SourceName = 'ERP' AND IsSuccess = 1 AND LogDate >= @today AND LogDate < @tomorrow"
        }
      ]
    }
  ]
}
```

Mỗi `check` bắt buộc có `database`; câu SQL được chạy sau `USE [database]` nên có thể kiểm tra log từ nhiều database khác nhau trên cùng server/connection. Chạy lệnh **SQL Server: Cấu hình kiểm tra dữ liệu hôm nay** để tạo/mở file. Khi kiểm tra theo ngày cụ thể, trạng thái trên Sidebar hiển thị ngày đã chọn để phân biệt với kết quả hôm nay.

### Nhãn hiển thị cho cột và giá trị

- Gắn nhãn tiếng Việt/nghiệp vụ cho cột theo từng Table hoặc View.
- Gắn nhãn cho các mã dữ liệu như `Status = A`.
- Hiển thị tên cột theo dạng `Nhãn (TênCột)` và giá trị theo dạng `Nhãn (Giá trị gốc)`.
- Double-click vào tiêu đề cột trong Grid để nhập/sửa/xóa nhãn; thay đổi được lưu trực tiếp vào file cấu hình và áp dụng ngay.
- Chuột phải vào giá trị trong Grid để nhập/sửa/xóa nhãn cho giá trị đó; cả các ô đang hiển thị cùng giá trị được cập nhật ngay.
- Không thay đổi tên cột hoặc giá trị thực khi sửa, lưu, sinh SQL và export.
- Có thể giới hạn cấu hình theo kết nối; bỏ trống `connection` để áp dụng cho mọi kết nối có cùng tên Table/View.
- Nếu mở nhiều workspace, cấu hình được lấy từ workspace chứa file đang mở; nếu chưa mở workspace, file được lưu trong kho dữ liệu chung của extension.
- `virtualJoin` cho phép liên kết ảo một cột tới cột khóa của bảng khác mà không cần Foreign Key.
- Giá trị join ảo hiển thị nhãn từ `displayColumn`; bấm vào liên kết để mở bảng đích với đúng giá trị khóa.
- Chuột phải vào tiêu đề hoặc giá trị của cột và chọn **Cấu hình join ảo...** để chọn nhanh database, bảng, cột khóa và cột hiển thị; cấu hình được ghi tự động vào `sql-labels.json`.
- Nhãn `displayColumn` được cache lâu dài. Chuột phải vào giá trị của cột join ảo và chọn **Reload nhãn join ảo** để tải lại chỉ cột đó.

Chạy lệnh **SQL Server: Cấu hình nhãn cột và giá trị** để tạo/mở `sql-labels.json` trong workspace hoặc kho dữ liệu chung của extension.

```json
{
  "version": 1,
  "objects": [
    {
      "name": "dbo.Orders",
      "database": "MyDatabase",
      "connection": "Local Dev",
      "columns": {
        "Status": {
          "label": "Trạng thái",
          "values": {
            "A": "Hoạt động",
            "I": "Ngừng hoạt động"
          }
        },
        "CustomerId": {
          "label": "Khách hàng",
          "virtualJoin": {
            "table": "dbo.Customers",
            "database": "MyDatabase",
            "column": "Id",
            "displayColumn": "Name"
          }
        }
      }
    }
  ]
}
```

Trong mẫu trên, cột `Status` hiển thị là `Trạng thái (Status)`; giá trị `A` hiển thị là `Hoạt động (A)`. `CustomerId = 12` sẽ tìm `dbo.Customers.Id = 12`, hiển thị `Tên khách hàng (12)` và mở `Customers` đã lọc theo khóa khi bấm vào. Nếu bỏ `displayColumn`, giá trị chỉ hiển thị khóa/ID gốc nhưng vẫn có link khi tìm thấy bản ghi. Mỗi object yêu cầu `database` để phân biệt các bảng cùng tên ở database khác nhau. `connection` có thể dùng tên kết nối, tên database hoặc connection key. Sau khi sửa file, đóng và mở lại Data Grid/SQL Editor để áp dụng cấu hình mới.

## Cấu hình kết nối

Mở **SQL Server: Cấu hình kết nối (Settings)** và thêm các kết nối vào `sql-table-reader.connections`.

Ví dụ:

```json
{
  "sql-table-reader.connections": [
    {
      "name": "Local Dev",
      "server": "localhost",
      "port": 1433,
      "database": "MyDatabase",
      "user": "sa",
      "options": {
        "encrypt": false,
        "trustServerCertificate": true
      }
    }
  ]
}
```

Nên sử dụng lệnh **SQL Server: Đặt mật khẩu kết nối** để lưu mật khẩu trong `SecretStorage` của VS Code thay vì ghi mật khẩu trực tiếp vào Settings.

Tùy chọn chu kỳ theo dõi bảng:

```json
{
  "sql-table-reader.followIntervalSeconds": 60
}
```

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

- **SQL Server: Đọc dữ liệu Table**: chọn kết nối và nhập tên bảng cần mở.
- **SQL Server: Mở cửa sổ truy vấn SQL**: mở SQL Editor cho một kết nối.
- **SQL Server: Tạo nhóm nghiệp vụ**: tạo nhóm mới trên Sidebar.
- **SQL Server: Nhập/Xuất nhóm nghiệp vụ**: chia sẻ cấu trúc nhóm qua file JSON.
- **SQL Server: Theo dõi bảng**: nhận thông báo khi bảng có dữ liệu mới.
- **SQL Server: Cấu hình nhãn cột và giá trị**: tạo/mở `sql-labels.json` trong workspace.
- **SQL Server: Cấu hình kiểm tra dữ liệu hôm nay**: tạo/mở `sql-data-checks.json`.
- **SQL Server: Lịch sử truy vấn**: xem và mở lại các câu đã chạy.
- **SQL Server: Đặt mật khẩu kết nối**: lưu mật khẩu trong SecretStorage của VS Code.
- **SQL Server: Xóa Cache & Ngắt kết nối**: xóa metadata cache và đóng các connection pool.
- **Nút CREATE TABLE** trên thanh "Sinh SQL" của Data Grid: sinh lệnh `CREATE TABLE` của bảng đang mở.
- **Nút Hủy** cạnh nút Chạy SQL: dừng truy vấn đang chạy.

## Cơ sở dữ liệu được hỗ trợ

Extension hỗ trợ kết nối qua provider abstraction, cho phép chạy trên nhiều loại database khác nhau thông qua cùng một giao diện. Provider được chọn bằng trường `provider` trong cấu hình kết nối (`sql-table-reader.connections`). Nếu không chỉ định, mặc định là `mssql`.

| Provider | Giá trị `provider` | Driver | Kết nối mặc định | Đặc điểm nổi bật |
|----------|-------------------|--------|------------------|------------------|
| SQL Server | `mssql` | `mssql` | `1433` | Pooling, nhiều result set, stored procedure, hàm, transactions, CRUD |
| SQLite | `sqlite` | `better-sqlite3` | file `.db` | Không cần server, transactions, CRUD với `RETURNING`, metadata qua pragma |
| MySQL | `mysql` | `mysql2` | `3306` | Transactions, stored procedure, hàm, views, CRUD |
| PostgreSQL | `postgres` | `pg` | `5432` | Transactions, `RETURNING`, views, stored procedure, hàm, CRUD |

### Cấu hình kết nối cho từng provider

#### SQL Server (mssql) — mặc định

```json
{
  "name": "Local Dev",
  "provider": "mssql",
  "server": "localhost",
  "port": 1433,
  "database": "MyDatabase",
  "user": "sa",
  "options": {
    "encrypt": false,
    "trustServerCertificate": true
  }
}
```

#### SQLite (sqlite)

`database` là đường dẫn đến file `.db` (có thể là đường dẫn tuyệt đối hoặc tương đối). Nếu không có file, extension sẽ tạo database mới.

```json
{
  "name": "Local SQLite",
  "provider": "sqlite",
  "database": "D:/data/mydb.db",
  "options": {
    "readOnly": false,
    "busyTimeoutMs": 5000
  }
}
```

- `readOnly`: mở database ở chế độ chỉ đọc (mặc định `false`).
- `busyTimeoutMs`: thời gian chờ khi database bị khóa (mặc định `5000` ms).

#### MySQL (mysql)

```json
{
  "name": "MySQL Dev",
  "provider": "mysql",
  "server": "localhost",
  "port": 3306,
  "database": "MyDatabase",
  "user": "root",
  "password": "your-password",
  "options": {
    "ssl": false
  }
}
```

- `ssl`: `true`/`false` hoặc đối tượng SSL options (mặc định `undefined`).

#### PostgreSQL (postgres)

```json
{
  "name": "PostgreSQL Dev",
  "provider": "postgres",
  "server": "localhost",
  "port": 5432,
  "database": "testdb",
  "user": "postgres",
  "password": "your-password",
  "options": {
    "ssl": false
  }
}
```

- `ssl`: `true`/`false` hoặc đối tượng SSL options (mặc định `undefined`).

Nên sử dụng lệnh **SQL Server: Đặt mật khẩu kết nối** để lưu mật khẩu trong `SecretStorage` của VS Code thay vì ghi mật khẩu trực tiếp vào Settings.

## Yêu cầu

- Visual Studio Code `1.103.0` trở lên.
- Có thể kết nối tới SQL Server và tài khoản có quyền cần thiết cho các đối tượng/thao tác sử dụng.