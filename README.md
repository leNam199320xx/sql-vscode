# SQL Server Explorer & Data Grid

Extension quản trị và khai thác dữ liệu nhiều hệ quản trị cơ sở dữ liệu ngay trong Visual Studio Code. Cung cấp một không gian làm việc tích hợp gồm Database Explorer, Data Grid, SQL Editor, Schema Designer, Import/Export, SQL Scheduler và công cụ theo dõi thực thi.

> **Providers:** SQL Server · SQLite · MySQL · PostgreSQL

---

## Mục lục

- [Tổng quan](#tổng-quan)
- [Database providers](#database-providers)
- [Tính năng](#tính-năng)
  - [Database Explorer và kết nối](#1-database-explorer-và-kết-nối)
  - [Data Grid](#2-data-grid)
  - [SQL Editor và Query Result](#3-sql-editor-và-query-result)
  - [Relationship và Schema Designer](#4-relationship-và-schema-designer)
  - [Virtual Join và nhãn dữ liệu](#5-virtual-join-và-nhãn-dữ-liệu)
  - [Nhóm nghiệp vụ](#6-nhóm-nghiệp-vụ)
  - [SQL Script Manager](#7-sql-script-manager)
  - [Import và Export](#8-import-và-export)
  - [SQL Scheduler](#9-sql-scheduler)
  - [Query History và Execution Monitor](#10-query-history-và-execution-monitor)
  - [Table Watcher và Data Check](#11-table-watcher-và-data-check)
  - [Mock Data Generator](#12-mock-data-generator)
  - [Project Management](#13-project-management)
  - [Visual ETL](#14-visual-etl)
  - [Bảo mật](#15-bảo-mật-và-lưu-trữ)
- [Cài đặt và cấu hình](#cài-đặt-và-cấu-hình)
- [Phím tắt](#phím-tắt)
- [Các lệnh chính](#các-lệnh-chính)
- [Kiến trúc dự án](#kiến-trúc-dự-án)
- [Giới hạn hiện tại](#giới-hạn-hiện-tại)

---

## Tổng quan

SQL Server Explorer & Data Grid hướng tới việc đưa các thao tác quản trị dữ liệu thường ngày vào VS Code:

- Kết nối đồng thời tới nhiều database và nhiều provider.
- Duyệt database object, mở bảng thành Data Grid và chỉnh sửa dữ liệu.
- Viết SQL với syntax highlighting, autocomplete, formatter và nhiều Result Set.
- Đọc quan hệ Foreign Key thật hoặc tự cấu hình Virtual Join.
- Tổ chức bảng, View, Stored Procedure và SQL Script theo nhóm nghiệp vụ.
- Import/Export dữ liệu, tạo mock data và lên lịch chạy SQL.
- Theo dõi lịch sử truy vấn và một phần hoạt động thực thi SQL.

## Database providers

Extension sử dụng kiến trúc **provider abstraction**. Các chức năng dùng contract chung; từng provider triển khai kết nối, SQL dialect, metadata, CRUD và transaction theo đặc điểm của database.

| Database | Provider | Node.js driver | Mặc định |
|---|---|---|---|
| Microsoft SQL Server | `mssql` | `mssql` | Port `1433` |
| SQLite | `sqlite` | `better-sqlite3` | Đường dẫn file `.db` |
| MySQL | `mysql` | `mysql2` | Port `3306` |
| PostgreSQL | `postgres` | `pg` | Port `5432` |

Nếu không khai báo `provider`, extension mặc định sử dụng `mssql` để tương thích cấu hình SQL Server cũ.

### Provider capability matrix

Matrix phản ánh capability được provider công bố trong implementation hiện tại, không đại diện cho mọi khả năng của database engine.

| Capability | SQL Server | SQLite | MySQL | PostgreSQL |
|---|:---:|:---:|:---:|:---:|
| Kết nối và CRUD cơ bản | ✓ | ✓ | ✓ | ✓ |
| Transaction | ✓ | ✓ | ✓ | ✓ |
| Tables và Views metadata | ✓ | ✓ | ✓ | ✓ |
| Foreign Key metadata | ✓ | ✓ | ✓ | ✓ |
| Stored Procedure metadata | ✓ | — | ✓ | ✓ |
| Function metadata/provider support | ✓ | — | ✓ | ✓ |
| Multiple Result Sets | ✓ | — | — | — |
| Batch SQL qua `GO` | ✓ | — | — | — |
| `RETURNING` | — | ✓ | — | ✓ |
| Parameterized queries | ✓ | ✓ | ✓ | ✓ |
| Connection pooling capability | ✓ | — | ✓ | — |

**Ghi chú:**
- `—` nghĩa là provider hiện không công bố capability tương ứng qua contract.
- SQL Editor có thể gửi yêu cầu hủy truy vấn, nhưng provider chưa công bố cancellation capability đồng nhất; việc server dừng thực thi còn phụ thuộc driver.
- Export dữ liệu lớn có streaming ở tầng export của extension. Điều này không đồng nghĩa provider có streaming API.
- SQLite sử dụng đường dẫn file trong trường `database`, không cần server hoặc port.

---

## Tính năng

### 1. Database Explorer và kết nối

- Quản lý nhiều kết nối trong cùng workspace.
- Duyệt Tables, Views và Stored Procedures trên Sidebar.
- Xem định nghĩa View/Stored Procedure và các bảng được procedure tham chiếu.
- Tìm kiếm/lọc tên bảng và làm mới cây database.
- Cache danh sách object và metadata cột để giảm truy vấn lặp.
- Mở SQL Editor theo database đang chọn.
- Xóa cache và đóng connection pool khi cần.
- Hỗ trợ cấu hình SSL, timeout và các tùy chọn riêng của provider.

### 2. Data Grid

- Mở Table hoặc View thành một tab Data Grid.
- Phân trang dữ liệu.
- Thêm, nhân bản, sửa và xóa dòng.
- Gán nhanh giá trị `NULL` và biểu thức ngày giờ như `GETDATE()`.
- Chọn dòng/cột và thao tác copy/paste giá trị trong vùng dữ liệu.
- Sinh SQL `SELECT`, `INSERT`, `UPDATE`, `DELETE` và `CREATE TABLE`.
- Chạy SQL tùy chọn ngay trong Grid.
- Lưu thay đổi theo transaction của provider.
- Export snapshot đang hiển thị hoặc export toàn bộ dữ liệu.

**Bảo vệ CRUD:** extension kiểm tra bảng nguồn, metadata, khóa định danh và khả năng ánh xạ cột trước khi bật chỉnh sửa. Các Result Set không đủ điều kiện được chuyển sang read-only. Không nên xem việc hiển thị được dữ liệu là bảo đảm dữ liệu đó có thể chỉnh sửa an toàn.

### 3. SQL Editor và Query Result

- Syntax highlighting cho SQL keyword, string, comment và identifier.
- Autocomplete bảng, cột và từ khóa dựa trên metadata.
- Gợi ý bảng sau `FROM`, `JOIN`, `UPDATE`, `INTO`; gợi ý cột theo ngữ cảnh.
- Format SQL bằng `sql-formatter`.
- Chạy toàn bộ SQL hoặc chỉ vùng được chọn.
- Hỗ trợ `GO` để chia batch trên SQL Server.
- Gửi yêu cầu hủy truy vấn.
- Hiển thị nhiều Result Set thành các tab riêng (hiện capability Multiple Result Sets được bật cho SQL Server).
- Lưu và mở lại câu SQL.
- Mở Schedule trực tiếp từ SQL Editor.
- Lưu SQL thành file `.sql`.

**Query Result CRUD**
- Có thể sửa Result Set khi xác định được bảng nguồn và khóa định danh phù hợp.
- Hỗ trợ Primary Key và Unique Key trong luồng xác định dòng cần cập nhật.
- Kiểm tra metadata cột, cột computed, identity, default và rowversion.
- Save thay đổi bằng transaction.
- Refresh riêng Result Set khi cần.
- JOIN ngoài cùng, aggregate hoặc kết quả không ánh xạ an toàn về một bảng sẽ chỉ đọc.

### 4. Relationship và Schema Designer

**Real Foreign Key**
- Đọc Foreign Key thật từ metadata database, không suy luận chỉ dựa vào tên cột.
- Hỗ trợ SQL Server, PostgreSQL, MySQL và SQLite.
- Hiển thị constraint, schema/bảng nguồn, cặp cột nguồn và schema/bảng đích.
- Hỗ trợ Composite Foreign Key và nhiều Foreign Key cùng trỏ tới một bảng.
- Xem quan hệ theo bảng hoặc toàn database.

**Schema Designer**
- Trực quan hóa các bảng và quan hệ đã đọc từ database.
- Phục vụ việc tìm hiểu cấu trúc và phụ thuộc dữ liệu.
- Chức năng hiện tại tập trung vào đọc metadata; không tự tạo, sửa hoặc xóa constraint trong database.

### 5. Virtual Join và nhãn dữ liệu

Virtual Join là quan hệ lookup do người dùng cấu hình, không cần Foreign Key thật.

- Chọn target connection, database, table, key column và display column.
- Có thể lookup chéo connection và chéo provider.
- Hiển thị nhãn nghiệp vụ thay cho mã/ID.
- Click giá trị liên kết để mở bảng đích theo khóa tương ứng.
- Cache lookup được phân vùng theo source/target connection và cấu hình.
- Reload nhãn lookup khi dữ liệu đích thay đổi.

**Display Labels**
- Đặt nhãn nghiệp vụ/tiếng Việt cho tên cột.
- Đặt nhãn cho giá trị mã, ví dụ `Status = A` hiển thị `Hoạt động (A)`.
- Nhãn không thay đổi tên cột hoặc giá trị thật trong database.
- Cấu hình theo Table/View, database và connection.
- Lưu cấu hình trong `sql-labels.json`.

Ví dụ cấu hình:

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

### 6. Nhóm nghiệp vụ

- Tạo nhiều nhóm nghiệp vụ dùng chung cho các kết nối.
- Gom Table, View, Stored Procedure và SQL Script vào nhóm.
- Thêm/bỏ đối tượng từ Sidebar hoặc menu ngữ cảnh.
- Mở đối tượng trực tiếp từ nhóm.
- Import/Export cấu trúc nhóm bằng JSON.
- Import giữ lại dữ liệu hiện có và bỏ qua thành viên trùng lặp.

### 7. SQL Script Manager

- Sidebar riêng cho thư mục và file `.sql` trong workspace.
- Tạo file/thư mục, đổi tên, xóa và làm mới.
- Chạy file bằng **Run Now**.
- Chọn connection và schema trước khi chạy.
- Hỗ trợ batch `GO` trên SQL Server.
- Lưu câu SQL từ Query Editor thành file.
- Có thể tổ chức SQL Script trong nhóm nghiệp vụ.

### 8. Import và Export

**Data Import Wizard**
- Import `CSV`, `JSON`, `XLSX`, `XLS` vào Table.
- Preview dữ liệu trước khi ghi.
- Mapping cột nguồn sang cột đích dựa trên metadata.
- Loại cột Identity, Computed và Rowversion khỏi mapping.
- Chọn batch size và theo dõi tiến độ.
- Hỗ trợ bốn provider.

> Mỗi batch import được commit riêng. Nếu batch sau lỗi, các batch đã hoàn tất vẫn được giữ trong database. Hãy kiểm tra kết quả trước khi chạy lại để tránh dữ liệu trùng.

**Export**
- Export Grid snapshot ra CSV hoặc JSON.
- Export toàn bộ dữ liệu bảng.
- Export toàn bộ kết quả truy vấn.
- Streaming để xử lý tập dữ liệu lớn.
- Hủy Full Export đang chạy.
- Dùng file tạm trước khi hoàn tất file đích.

File do người dùng chủ động export là file đầu ra cuối cùng, giữ định dạng thông thường và **không bị mã hóa**.

### 9. SQL Scheduler

Tạo và quản lý SQL chạy tự động theo lịch ngay trong VS Code.

- Tạo Schedule từ SQL đang mở trong Editor hoặc từ luồng mở bảng.
- Cấu hình SQL, connection, tên lịch và biến trong Webview.
- Chạy thủ công ngay lập tức.
- Bật/tắt, chỉnh sửa và xóa lịch.
- Dashboard theo dõi lịch, lần chạy gần nhất, trạng thái và lỗi.
- Hỗ trợ lịch theo khoảng phút, hằng ngày, hằng tuần và chạy một lần.
- Lưu lịch và tối đa 200 bản ghi lịch sử chạy.

**Schedule Variables**

Biến hệ thống có sẵn:

```text
${CURRENT_DATE}
${CURRENT_DATETIME}
${CURRENT_TIME}
${YESTERDAY}
${TOMORROW}
${CURRENT_YEAR}
${CURRENT_MONTH}
${CURRENT_DAY}
${SCHEDULE_ID}
${SCHEDULE_NAME}
${RUN_ID}
```

Ngoài ra có:
- **Static Variable:** giá trị do người dùng khai báo.
- **Dynamic Variable:** chạy một câu SELECT để lấy giá trị từ database. Extension lấy giá trị ở dòng đầu tiên/cột đầu tiên.
- Có thể khai báo `defaultValue` khi Dynamic Variable không trả về giá trị.
- Biến được thay thành SQL literal đã escape; dùng cho giá trị dữ liệu, không dùng thay tên bảng/schema/identifier. Không đặt biến trong dấu nháy SQL.

Ví dụ:

```sql
SELECT *
FROM dbo.Transactions
WHERE CAST(TransactionDate AS date) = ${BATCH_DATE}
  AND SourceSystem = ${SOURCE_SYSTEM}
  AND CAST(CreatedDate AS date) = ${CURRENT_DATE};
```

**Read-only SQL và hạn chế locking**
- SQL chính và SQL lấy Dynamic Variable chỉ chấp nhận một câu `SELECT` hoặc `WITH ... SELECT`.
- Chặn lệnh ghi, DDL, procedure execution, nhiều câu lệnh, `GO`, sequence mutation và locking hints/clauses.
- SQL Server chạy với isolation level `READ UNCOMMITTED` trong luồng Schedule và reset về `READ COMMITTED` sau khi chạy.
- Với provider khác, câu SELECT tuân theo cơ chế đọc/locking của database engine. Không thể bảo đảm tuyệt đối không phát sinh mọi loại lock.
- Bộ kiểm tra SQL là lớp bảo vệ bổ sung, không thay thế quyền database. Nên dùng tài khoản chỉ có quyền SELECT trên các bảng/View cần thiết.

**Schedule Result Files**
- Mỗi lần chạy tạo một file kết quả riêng.
- Lưu SQL gốc, SQL sau khi resolve biến, biến đã resolve, trạng thái, thời gian và dữ liệu trả về/lỗi.
- File nội bộ được mã hóa và mở bằng cách giải mã trong bộ nhớ.
- Kết quả hiện mở dưới dạng JSON trong Text Editor; chưa phải Data Grid tương tác.

> Scheduler chạy trong Extension Host. VS Code phải đang mở và extension phải hoạt động thì lịch mới được thực thi; đây không phải dịch vụ chạy nền độc lập.

### 10. Query History và Execution Monitor

**Query History**
- Lưu lịch sử câu truy vấn.
- Ghi nhận trạng thái thành công/lỗi/bị hủy.
- Xem và mở lại SQL đã chạy.
- Có giao diện Query History & Favorites.

**SQL Execution Monitor**
- Ghi nhận câu SQL, thời gian, connection, database, provider, nguồn thực thi, trạng thái và lỗi.
- Lưu tối đa 5.000 log trong global state.
- Có Output Channel và giao diện xem nhanh log.
- Có lệnh xóa log.

> Execution Monitor hiện mới được tích hợp vào một số luồng Query Editor/multi-result. Chưa phải audit log bao phủ toàn bộ Data Grid CRUD, Import, Scheduler và mọi truy vấn nội bộ của provider.

### 11. Table Watcher và Data Check

**Table Watcher**
- Theo dõi số dòng và phát hiện giá trị IDENTITY mới.
- Thông báo khi phát hiện dữ liệu mới.
- Mở nhanh bảng từ thông báo.
- Bật/tắt theo dõi từ menu ngữ cảnh.
- Chu kỳ mặc định 60 giây, tối thiểu 10 giây.

**Data Check**
- Cấu hình nhiều nguồn kiểm tra cho một bảng đích.
- Kiểm tra dữ liệu hôm nay hoặc một ngày lịch sử.
- Hỗ trợ biến `@today` và `@tomorrow` trong câu SQL.
- Hiển thị trạng thái nguồn dữ liệu trên Sidebar.
- Cấu hình lưu trong `sql-data-checks.json`.

> Data Check hiện dành cho SQL Server. Cột đầu tiên của dòng đầu tiên trong mỗi câu kiểm tra phải trả về số; giá trị lớn hơn 0 được xem là nguồn đã có dữ liệu.

### 12. Mock Data Generator

- Sinh dữ liệu giả lập theo metadata bảng trên bốn provider.
- Nhận diện kiểu số, chuỗi, ngày giờ, Boolean, UUID và JSON.
- Bỏ qua cột Identity, Computed, Rowversion và cột có Default.
- Sinh từ 1 đến 10.000 dòng.
- Preview SQL INSERT trước khi chạy.
- Cho phép chỉnh sửa và lưu SQL thành file.
- Chỉ ghi vào database khi người dùng xác nhận.

> Mock Data Generator ghi dữ liệu vào database thật sau khi xác nhận. Hãy kiểm tra SQL preview và các ràng buộc nghiệp vụ/Foreign Key trước khi chạy.

### 13. Project Management

- Tạo và mở Project độc lập trong một thư mục có thể quản lý bằng Git.
- Project lưu tham chiếu Connection, Table Resource và SQL Script bằng ID ổn định.
- Password không được lưu trong `project.json`; thông tin xác thực tiếp tục được quản lý bởi VS Code SecretStorage.
- Đồng bộ metadata bảng, quản lý SQL file/folder và kiểm tra Resource bị thiếu.
- Import/Export Project ZIP, kèm tài liệu, ETL workflow và các file nằm trong Project.
- Quản lý mô tả, ghi chú và tags cho Resource.
- Tích hợp Business Groups hiện có vào Project Explorer.

### 14. Visual ETL

Visual ETL là pipeline xử lý dữ liệu theo Workflow DAG, lưu cấu hình tại thư mục `etl/` của Project.

**Node đã có Execution Engine:**

- **Physical Source:** đọc một Table Resource, hỗ trợ lọc có tham số, chọn cột, sắp xếp và batch.
- **Transform:** Select, Filter, Derive, Aggregate và Sort.
- **Join:** INNER, LEFT, RIGHT và FULL; hỗ trợ nhiều cặp khóa, hai nhánh có thể đến từ các Connection khác nhau.
- **Derived Source:** tạo ranh giới materialization để tái sử dụng dữ liệu từ node trước.
- **Destination:** Append, Replace và Upsert vào physical table trên SQL Server, SQLite, MySQL hoặc PostgreSQL.

**Destination write policy:**

| Chế độ | Hành vi |
|---|---|
| Append | Thêm các dòng mới; transaction theo từng input block |
| Replace | Xóa dữ liệu cũ và nạp dữ liệu mới trong một transaction của toàn bộ Destination run |
| Upsert | Dùng Primary Key hoặc toàn bộ Unique Index không partial; không tự suy đoán khóa |

- Có batch size cấu hình được (mặc định 500, tối đa 10.000).
- Hỗ trợ ánh xạ tên cột nguồn sang tên cột đích, hữu ích sau Join.
- Bỏ qua cột Identity, Computed và Rowversion do database tự sinh.
- SQL được parameterize; log ghi SQL template nhưng không ghi giá trị tham số hoặc mật khẩu.
- Ghi log run, node, tiến độ, block, lỗi và thời gian thực thi.
- Dữ liệu trung gian dùng Hybrid memory/disk spill và block consumer ACK.

**Visual Workflow Designer:** có canvas kéo-thả node, kéo Table Resource để tạo Source, kết nối node, Validate, Save và Run. Property Editor hỗ trợ cấu hình Source (chọn cột, filter, order, batch, partition), Transform (Select/Filter/Derive/Aggregate/Sort), Join (nhiều cặp khóa), Derived Source và Destination (Append/Replace/Upsert, mapping cột). Metadata cột và Primary/Unique Key được tải trực tiếp từ database cho Source/Destination; Join key và Destination mapping dùng danh sách cột suy luận từ các nhánh đầu vào. JSON editor vẫn có sẵn cho cấu hình nâng cao. Zoom/pan, undo/redo và auto-layout chưa được triển khai.\n\n**Giới hạn hiện tại:** Keyset/Range/Hash partition cho Source, checkpoint/recovery, schema auto-create và xử lý Join skew nâng cao chưa được triển khai. Replace dùng một transaction xuyên suốt toàn bộ dữ liệu nên có thể giữ lock và transaction log lâu với bảng lớn; hãy thử trên môi trường phù hợp trước khi chạy production.

### 15. Bảo mật và lưu trữ

- Mật khẩu kết nối được hỗ trợ lưu trong VS Code SecretStorage thay vì plaintext trong Settings.
- Extension có migration mật khẩu cũ từ cấu hình sang SecretStorage.
- Dữ liệu Schedule Result nội bộ được mã hóa AES-256-GCM.
- Khóa mã hóa được lưu trong SecretStorage của VS Code.
- File export do người dùng chủ động tạo không bị mã hóa.

**Phạm vi mã hóa hiện tại:** Schedule Result Files đã được mã hóa. Query History và SQL Execution Monitor chưa được chuyển sang cơ chế mã hóa này.

**Lưu ý khôi phục:** khóa mã hóa hiện gắn với SecretStorage trên máy/OS. Chưa có quy trình backup/restore khóa chuyên dụng; nếu mất SecretStorage hoặc chuyển máy mà không có khóa cũ, các file đã mã hóa có thể không giải mã được.

---

## Cài đặt và cấu hình

### Yêu cầu

- Visual Studio Code `1.103.0` trở lên.
- Node.js/npm chỉ cần khi phát triển hoặc build từ source.
- Database server/file có thể truy cập từ máy chạy VS Code.
- Tài khoản database cần quyền phù hợp với thao tác muốn sử dụng.

### Cấu hình connection

Mở Command Palette và chạy **SQL Server: Cấu hình kết nối (Settings)**, hoặc chỉnh setting `sql-table-reader.connections`.

Ví dụ SQL Server:

```json
{
  "sql-table-reader.connections": [
    {
      "name": "Local SQL Server",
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
  ]
}
```

Ví dụ SQLite:

```json
{
  "name": "Local SQLite",
  "provider": "sqlite",
  "database": "C:/data/sample.db",
  "options": {
    "readOnly": false,
    "busyTimeoutMs": 5000
  }
}
```

Ví dụ MySQL:

```json
{
  "name": "MySQL Dev",
  "provider": "mysql",
  "server": "localhost",
  "port": 3306,
  "database": "MyDatabase",
  "user": "root",
  "options": {
    "ssl": false
  }
}
```

Ví dụ PostgreSQL:

```json
{
  "name": "PostgreSQL Dev",
  "provider": "postgres",
  "server": "localhost",
  "port": 5432,
  "database": "testdb",
  "user": "postgres",
  "options": {
    "ssl": false
  }
}
```

Không nên lưu mật khẩu trực tiếp trong file Settings. Dùng lệnh **SQL Server: Đặt mật khẩu kết nối (lưu an toàn)** để lưu vào SecretStorage.

Tùy chọn chu kỳ Table Watcher:

```json
{
  "sql-table-reader.followIntervalSeconds": 60
}
```

### Cấu hình bổ sung

Một số file cấu hình được extension tạo/mở từ Command Palette:

| File | Mục đích |
|---|---|
| `sql-labels.json` | Nhãn cột, nhãn giá trị và Virtual Join |
| `sql-data-checks.json` | Cấu hình kiểm tra dữ liệu |
| `sql-table-reader.connections` | Danh sách kết nối trong VS Code Settings |

---

## Phím tắt

| Phím | Chức năng |
|---|---|
| `Ctrl + Enter` / `Cmd + Enter` trên macOS | Chạy SQL; nếu có vùng chọn thì chỉ chạy vùng đó |
| `Ctrl + Space` | Mở autocomplete |
| `↑` / `↓` | Di chuyển trong danh sách gợi ý |
| `Tab` / `Enter` | Chọn gợi ý |
| `Esc` | Đóng autocomplete |
| `Ctrl + /` | Bật/tắt comment dòng hoặc vùng chọn |
| `Ctrl + Shift + F` | Format SQL hoặc vùng chọn |

---

## Các lệnh chính

Các lệnh có thể tìm qua Command Palette (`Ctrl + Shift + P`). Một số tên lệnh vẫn giữ tiền tố **SQL Server** để tương thích ngược dù extension hỗ trợ nhiều provider.

| Lệnh | Chức năng |
|---|---|
| SQL Server: Cấu hình kết nối (Settings) | Mở cấu hình connection |
| SQL Server: Đặt mật khẩu kết nối (lưu an toàn) | Lưu password vào SecretStorage |
| SQL Server: Đọc dữ liệu Table | Mở Data Grid |
| SQL Server: Mở cửa sổ truy vấn SQL | Mở SQL Editor |
| SQL: Database Schema Designer | Xem quan hệ database |
| SQL: Data Import Wizard | Import dữ liệu |
| SQL: Tạo lịch chạy SQL | Tạo Schedule từ SQL Editor |
| SQL: Cấu hình Schedule | Tạo/chỉnh sửa Schedule |
| SQL: Schedule Dashboard | Theo dõi lịch và lịch sử chạy |
| SQL: Execution Monitor | Xem log thực thi SQL |
| SQL: Query History & Favorites | Xem lịch sử và truy vấn yêu thích |
| SQL: Generate Mock Data | Sinh dữ liệu giả lập |
| Visual ETL: Create Workflow | Tạo pipeline mới trong Project |
| Visual ETL: Open Workflow | Mở canvas thiết kế pipeline |
| Visual ETL: Open Workflow JSON | Mở file JSON để chỉnh sửa nâng cao |
| Visual ETL: Run Workflow | Kiểm tra và chạy pipeline |
| SQL Server: Tạo nhóm nghiệp vụ | Tạo nhóm đối tượng |
| SQL Server: Nhập/Xuất nhóm nghiệp vụ | Import/Export nhóm JSON |
| SQL Server: Theo dõi bảng | Bật theo dõi dữ liệu |
| SQL Server: Cấu hình nhãn cột và giá trị | Mở cấu hình nhãn/Virtual Join |
| SQL Server: Cấu hình kiểm tra dữ liệu hôm nay | Mở cấu hình Data Check |
| SQL Server: Xóa Cache & Ngắt kết nối | Xóa cache và đóng pool |

---

## Kiến trúc dự án

Cấu trúc được chia theo domain và trách nhiệm chính:

```text
sql-vscode/
├── .github/
│   └── workflows/              # GitHub Actions
├── src/
│   ├── commands/                # VS Code commands, panels và message handlers
│   │   └── queryEditor/         # SQL Editor, execution, Result Set, export
│   ├── database/                # Provider abstraction và database services
│   │   ├── providers/           # MSSQL, SQLite, MySQL, PostgreSQL
│   │   └── query/               # Query execution
│   ├── export/                  # Streaming export và file writers
│   ├── import/                  # Data Import Wizard và import pipeline
│   ├── schedule/                # Scheduler, config/dashboard, result storage
│   ├── security/                # SecretStorage và mã hóa dữ liệu nội bộ
│   ├── sqlMonitor/              # SQL Execution Monitor
│   ├── history/                 # Query History
│   └── ...                      # Explorer, Grid, labels, relationships, watcher
├── wwwroot/
│   ├── js/                      # Webview JavaScript
│   ├── css/                     # Webview styles
│   └── index.html               # Data Grid / SQL Editor Webview
├── package.json
├── esbuild.js
└── tsconfig.json
```

### Build từ source

```bash
npm install
npm run compile
```

Các script chính:

| Script | Mục đích |
|---|---|
| `npm run check-types` | Kiểm tra TypeScript |
| `npm run lint` | Chạy ESLint |
| `npm run compile` | Type-check, lint và bundle |
| `npm run package` | Build production |
| `npm test` | Chạy test suite VS Code |

---

## Giới hạn hiện tại

Các điểm sau cần được hiểu rõ khi sử dụng:

1. **Scheduler không chạy độc lập:** VS Code/Extension Host phải hoạt động để thực thi lịch.
2. **SQL Execution Monitor chưa bao phủ toàn bộ:** một số luồng Query Editor đã được ghi log; chưa phải audit log toàn extension.
3. **Mã hóa chưa áp dụng cho mọi dữ liệu nội bộ:** Schedule Result đã mã hóa; Query History và Execution Monitor chưa mã hóa.
4. **Chưa có backup/restore encryption key:** cần giữ môi trường SecretStorage cũ để giải mã dữ liệu đã lưu.
5. **Schedule Result chưa có Grid viewer:** kết quả hiện mở dạng JSON trong Text Editor.
6. **Multiple Result Sets:** capability hiện bật cho SQL Server.
7. **Cancellation:** giao diện hỗ trợ gửi yêu cầu hủy nhưng không bảo đảm mọi driver/server dừng truy vấn ngay.
8. **Data Check:** hiện chỉ hỗ trợ SQL Server.
9. **Import theo batch:** batch đã commit không tự rollback nếu batch tiếp theo thất bại.
10. **Read-only Schedule:** kiểm tra SQL ở extension chỉ là defense-in-depth; quyền SELECT-only của database user vẫn là lớp bảo vệ quan trọng nhất.

---

## Đóng góp và báo lỗi

Khi báo lỗi, vui lòng cung cấp:
- Provider và phiên bản database.
- Phiên bản VS Code và extension.
- Các bước tái hiện.
- Thông báo lỗi trong Output/Developer Tools (nhớ loại bỏ password, token và dữ liệu nhạy cảm).

