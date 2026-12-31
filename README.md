# SQL Explorer & Data Grid

Extension hỗ trợ kết nối, truy vấn và quản lý dữ liệu trên nhiều loại cơ sở dữ liệu trực tiếp ngay trong Visual Studio Code: SQL Server, SQLite, MySQL và PostgreSQL.

## Tính năng

### Kết nối và Sidebar

- Quản lý nhiều kết nối tới SQL Server, SQLite, MySQL và PostgreSQL qua VS Code Settings; mỗi kết nối chọn provider riêng.
- Duyệt **Tables**, **Views** và **Stored Procedures** trực tiếp trên Sidebar.
- Xem định nghĩa View và Stored Procedure trong SQL Editor.
- Xem danh sách các bảng được một Stored Procedure tham chiếu.
- Tìm nhanh đối tượng trong Sidebar; tự động làm mới giao diện khi cấu hình kết nối thay đổi.
- Cache danh sách đối tượng và metadata cột để giảm số lần truy vấn database.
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
- Hiển thị nhiều Result Set riêng biệt khi provider hỗ trợ (hiện tại capability này được bật cho SQL Server).
- Gửi yêu cầu hủy truy vấn đang chạy; khả năng dừng thực thi thực tế phụ thuộc provider/driver.
- Chỉnh sửa, lưu và làm mới từng Result Set khi Result Set đó được xác định là có thể sửa.
- Các `SELECT` đơn bảng có `WHERE` vẫn giữ khả năng chỉnh sửa nếu chứa đủ khóa chính; `JOIN` cấp ngoài cùng và truy vấn tổng hợp vẫn là chỉ đọc.
- Format câu SQL bằng `sql-formatter`.
- Ghi nhận lịch sử truy vấn gồm trạng thái thành công, lỗi hoặc bị hủy.

### Database Relationships & Schema Designer

- Đọc **Foreign Key Relationship thật** trực tiếp từ metadata database; không suy luận quan hệ chỉ từ tên cột.
- Hỗ trợ SQL Server, PostgreSQL, MySQL và SQLite thông qua metadata provider tương ứng.
- Xem quan hệ theo từng bảng trong Schema Designer hoặc tải toàn bộ Foreign Key của database.
- Hiển thị tên constraint, bảng/schema nguồn, các cột nguồn và bảng/schema đích cùng các cột được tham chiếu.
- Hỗ trợ quan hệ composite Foreign Key (nhiều cặp cột trong cùng constraint) và nhiều Foreign Key cùng trỏ tới một bảng.
- **Virtual Join** vẫn là cơ chế riêng: người dùng tự cấu hình lookup/hiển thị giá trị, không yêu cầu constraint Foreign Key trong database.
- Schema Designer chỉ đọc metadata; không tạo, sửa hoặc xóa constraint trong database.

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

### Mock Data Generator

- Sinh dữ liệu giả lập theo metadata thực tế của bảng trên SQL Server, SQLite, MySQL và PostgreSQL.
- Tự bỏ qua cột identity, computed, rowversion và cột có default; nhận diện kiểu số, chuỗi, ngày giờ, boolean, UUID và JSON.
- Chọn số dòng từ 1 đến 10.000; mặc định 100 dòng.
- Mở SQL INSERT trong editor để xem và chỉnh sửa trước khi thực thi; có thể lưu thành file `.sql`.
- Chỉ ghi dữ liệu khi người dùng chọn **Insert vào database** và xác nhận modal.
- Có thể mở từ menu chuột phải của bảng trong Sidebar hoặc Command Palette (**SQL: Generate Mock Data**).

**Lưu ý:** dữ liệu được insert trực tiếp vào database thật sau khi xác nhận. Generator không tự xóa dữ liệu và không tự xử lý các ràng buộc nghiệp vụ/foreign key đặc thù; hãy xem lại SQL preview trước khi chạy.

### Data Import Wizard

- Import dữ liệu từ file `CSV`, `JSON`, `XLSX` và `XLS` vào Table.
- Preview tối đa 8 dòng đầu tiên trước khi ghi dữ liệu.
- Mapping cột nguồn sang cột đích theo metadata thực tế của bảng.
- Tự loại các cột `IDENTITY`, computed và rowversion khỏi danh sách mapping.
- Chọn batch size 100, 250 hoặc 500 dòng; hiển thị tiến độ import.
- Hỗ trợ SQL Server, SQLite, MySQL và PostgreSQL qua provider CRUD hiện có.

**Lưu ý:** mỗi batch được commit riêng. Nếu batch sau lỗi, các batch đã hoàn tất vẫn giữ nguyên trong database; hãy kiểm tra kết quả trước khi chạy lại để tránh import trùng dữ liệu. Các ràng buộc `NOT NULL`, unique và foreign key vẫn do database kiểm tra.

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
- Với kết nối SQL Server, chuột phải vào bảng ở Sidebar và chọn **SQL Server: Kiểm tra dữ liệu hôm nay**.
- Có thể chọn **SQL Server: Kiểm tra dữ liệu theo ngày...** và nhập ngày `DD/MM/YYYY` để kiểm tra dữ liệu lịch sử.
- Tính năng kiểm tra dữ liệu hiện dành cho SQL Server. Mỗi câu SQL có thể dùng `@today` và `@tomorrow`; hai biến được tính từ `GETDATE()` của SQL Server để tránh lệch ngày/múi giờ với máy chạy VS Code. Cột đầu tiên của dòng đầu tiên phải trả về số.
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

Mỗi `check` bắt buộc có `database`; câu SQL được chạy sau `USE [database]` nên có thể kiểm tra log từ nhiều database khác nhau trên cùng server/connection SQL Server. Chạy lệnh **SQL Server: Cấu hình kiểm tra dữ liệu hôm nay** để tạo/mở file. Khi kiểm tra theo ngày cụ thể, trạng thái trên Sidebar hiển thị ngày đã chọn để phân biệt với kết quả hôm nay.

### Nhãn hiển thị cho cột và giá trị

- Gắn nhãn tiếng Việt/nghiệp vụ cho cột theo từng Table hoặc View.
- Gắn nhãn cho các mã dữ liệu như `Status = A`.
- Hiển thị tên cột theo dạng `Nhãn (TênCột)` và giá trị theo dạng `Nhãn (Giá trị gốc)`.
- Double-click vào tiêu đề cột trong Grid để nhập/sửa/xóa nhãn; thay đổi được lưu trực tiếp vào file cấu hình và áp dụng ngay.
- Chuột phải vào giá trị trong Grid để nhập/sửa/xóa nhãn cho giá trị đó; cả các ô đang hiển thị cùng giá trị được cập nhật ngay.
- Không thay đổi tên cột hoặc giá trị thực khi sửa, lưu, sinh SQL và export.
- Có thể giới hạn cấu hình theo kết nối; bỏ trống `connection` để áp dụng cho mọi kết nối có cùng tên Table/View.
- Nếu mở nhiều workspace, cấu hình được lấy từ workspace chứa file đang mở; nếu chưa mở workspace, file được lưu trong kho dữ liệu chung của extension.
- `virtualJoin` cho phép liên kết ảo một cột tới cột khóa của bảng khác mà không cần Foreign Key; hỗ trợ SQL Server, SQLite, MySQL và PostgreSQL thông qua provider abstraction.
- Truy vấn lookup, metadata bảng/cột và mở bảng đích đều đi qua provider đang chọn; cú pháp quote identifier và schema mặc định được xử lý theo từng dialect.
- Giá trị join ảo hiển thị nhãn từ `displayColumn`; bấm vào liên kết để mở bảng đích với đúng giá trị khóa.
- Cache lookup được tách theo provider, server/host, database, user và cấu hình bảng/cột đích để không trộn kết quả giữa các kết nối.
- Chuột phải vào tiêu đề hoặc giá trị của cột và chọn **Cấu hình join ảo...** để chọn nhanh database, bảng, cột khóa và cột hiển thị; cấu hình được ghi tự động vào `sql-labels.json`.
- Nhãn `displayColumn` được cache lâu dài. Chuột phải vào giá trị của cột join ảo và chọn **Reload nhãn join ảo** để tải lại chỉ cột đó.

Chạy lệnh **SQL Server: Cấu hình nhãn cột và giá trị** để tạo/mở `sql-labels.json` trong workspace hoặc kho dữ liệu chung của extension. Tên lệnh được giữ để tương thích; Virtual Join dùng được với cả bốn provider.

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

Mở **SQL Server: Cấu hình kết nối (Settings)** và thêm các kết nối vào `sql-table-reader.connections`. Tên lệnh và setting giữ namespace cũ để tương thích; danh sách kết nối có thể chứa nhiều provider.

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

Extension sử dụng kiến trúc **provider abstraction**. Các chức năng chung gọi qua contract thống nhất; từng provider chịu trách nhiệm kết nối, SQL dialect, metadata, CRUD và transaction theo đặc điểm của database tương ứng. Provider được chọn bằng trường `provider` trong từng phần tử của `sql-table-reader.connections`. Nếu bỏ trống, extension mặc định dùng `mssql` để giữ tương thích với cấu hình cũ.

| Database | Giá trị `provider` | Node.js driver | Cổng/định danh mặc định | Ghi chú |
|---|---|---|---|---|
| SQL Server | `mssql` | `mssql` | `1433` | Provider mặc định; hỗ trợ nhiều Result Set và batch mode trong capability hiện tại. |
| SQLite | `sqlite` | `better-sqlite3` | Đường dẫn file `.db` | Embedded database, không cần server; hỗ trợ `RETURNING`. |
| MySQL | `mysql` | `mysql2` | `3306` | Hỗ trợ pooling và transaction. |
| PostgreSQL | `postgres` | `pg` | `5432` | Hỗ trợ `RETURNING` và transaction. |

### Provider capability matrix

Bảng dưới đây phản ánh các cờ capability được khai báo trong implementation hiện tại của extension, không phải toàn bộ tính năng mà hệ quản trị database có thể hỗ trợ ở cấp engine.

| Capability | SQL Server | SQLite | MySQL | PostgreSQL |
|---|:---:|:---:|:---:|:---:|
| Multiple Result Sets | ✓ | — | — | — |
| Transactions | ✓ | ✓ | ✓ | ✓ |
| Stored Procedures | ✓ | — | ✓ | ✓ |
| Functions (metadata/provider support) | ✓ | — | ✓ | ✓ |
| Schemas (provider capability) | ✓ | ✓ | ✓ | ✓ |
| Views | ✓ | ✓ | ✓ | ✓ |
| Materialized Views | — | — | — | — |
| `RETURNING` clause | — | ✓ | — | ✓ |
| Parameterized Queries | ✓ | ✓ | ✓ | ✓ |
| Connection Pooling | ✓ | — | ✓ | — |
| Provider-level Streaming | — | — | — | — |
| Provider-level Cancellation | — | — | — | — |
| Batch Mode | ✓ | — | — | — |

**Lưu ý khi đọc matrix:**
- `—` nghĩa là provider hiện không công bố capability đó qua contract; không nhất thiết có nghĩa database engine hoàn toàn không có tính năng tương tự.
- Export lớn vẫn có streaming ở tầng export của extension; điều đó khác với capability streaming trực tiếp của provider.
- Giao diện có thể gửi yêu cầu hủy truy vấn, nhưng các provider hiện chưa công bố khả năng cancellation ở cấp provider. Không nên hiểu nút Hủy là bảo đảm server đã dừng câu SQL.
- SQLite dùng đường dẫn file ở trường `database`; không cần `server`, `port` hoặc dịch vụ database riêng.

### Cấu trúc dự án

```text
sql-vscode/
├── .github/
│   └── workflows/                 # CI: cài dependencies, compile và test
├── .vscode/                       # Cấu hình debug, task và workspace
├── src/
│   ├── commands/                  # Command handlers và các panel
│   │   ├── mockDataCommands.ts    # UI/command cho Mock Data Generator
│   │   └── queryEditor/           # SQL Editor: session, execution, export và Result Set
│   │       ├── queryMessageHandler.ts
│   │       ├── queryMessageHandlerTypes.ts
│   │       ├── queryMessageQueryActions.ts
│   │       ├── queryMessageLabelActions.ts
│   │       └── queryMessageMetadataActions.ts
│   ├── database/                  # Database services và provider abstraction
│   │   ├── mockDataGenerator.ts    # Sinh SQL INSERT dữ liệu giả lập đa provider
│   │   ├── providers/
│   │   │   ├── contracts/         # Interface/type contracts
│   │   │   ├── common/            # Tiện ích dùng chung
│   │   │   ├── mssql/             # SQL Server provider
│   │   │   ├── sqlite/            # SQLite provider
│   │   │   ├── mysql/             # MySQL provider
│   │   │   └── postgres/          # PostgreSQL provider
│   │   └── query/                 # Query execution và query helpers
│   ├── export/                    # Full export và streaming writer
│   ├── grid/                      # Escape HTML, format cell và dựng Grid HTML
│   ├── test/                      # Unit/integration tests
│   ├── extension.ts               # Extension activation và đăng ký command/provider
│   ├── dbTreeProvider.ts          # Database Explorer tree
│   ├── fileTreeProvider.ts        # SQL Script tree
│   ├── gridView.ts                # Ghép dữ liệu và render Webview Data Grid
│   └── sqlService.ts              # Facade tương thích cho database services
├── wwwroot/
│   ├── js/
│   │   ├── core/                  # Grid state, cell helpers, labels và row snapshot
│   │   ├── toolbar/               # Toolbar actions, save, filter, export, navigation
│   │   ├── sqlEditor/             # Lexer, highlighter, autocomplete, editor UI/actions
│   │   ├── vendor/                # Thư viện vendor (sql-formatter)
│   │   └── *.js                   # Row/cell actions và compatibility entry points
│   ├── index.html                 # Webview markup và thứ tự nạp script
│   └── grid.css                   # Webview styles
├── package.json                   # Extension manifest, scripts và dependencies
├── package-lock.json
├── esbuild.js                     # Build configuration
├── eslint.config.mjs              # ESLint configuration
└── README.md
```

Các file `stateAndHelpers.js` và `toolbarActions.js` vẫn được giữ làm compatibility entry points; phần triển khai thực tế đã được chuyển vào `wwwroot/js/core/` và `wwwroot/js/toolbar/`. Tương tự, `gridView.ts` giữ vai trò điều phối và sử dụng các hàm dựng HTML trong `src/grid/`.

### Luồng xử lý SQL Editor

```mermaid
flowchart TD
    A["Webview: index.html + JS modules"] -->|"postMessage"| B["QueryMessageHandler"]
    B --> C["QueryMessageQueryActions"]
    B --> D["QueryMessageLabelActions"]
    B --> E["QueryMessageMetadataActions"]
    C --> F["QueryEditorRunner / SaveHandler / ExportHandler"]
    D --> G["Label & Virtual Join callbacks"]
    E --> H["Table schema lookup"]
    F --> I["Database services"]
    G --> I
    H --> I
    I --> J["ProviderFactory / ProviderRegistry"]
    J --> K["IDatabaseProvider contracts"]
    K --> L["mssql / sqlite / mysql / postgres"]
    F -->|"postMessage"| A
    D -->|"postMessage"| A
    E -->|"postMessage"| A
```

**Luồng kiến trúc database:** `commands / webview` → `database services` → `ProviderFactory / ProviderRegistry` → `IDatabaseProvider` contracts → provider cụ thể (`mssql`, `sqlite`, `mysql`, `postgres`). SQL dialect, metadata, CRUD và transaction được triển khai riêng theo provider; các service phía trên dùng contract chung khi có thể.

Tên command hiện vẫn dùng tiền tố `SQL Server:` và setting vẫn là `sql-table-reader.*` để tránh phá vỡ trải nghiệm/cấu hình cũ. Tiền tố này là tên hiển thị/namespace lịch sử, không có nghĩa mọi provider đều là SQL Server.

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

### Cross-provider Virtual Join

Virtual Join có thể lấy nhãn từ một connection khác với connection nguồn, kể cả khi hai bên sử dụng provider khác nhau (SQL Server, SQLite, MySQL, PostgreSQL). Wizard cho phép chọn Target Connection, database, table, key column và display column. Cấu hình lưu định danh connection đích (targetConnection) thay vì thông tin đăng nhập; mật khẩu được lấy từ VS Code SecretStorage. Các cấu hình Virtual Join cũ không có targetConnection tiếp tục sử dụng connection nguồn. Lookup được thực hiện tại Extension Host theo từng batch và cache được phân vùng theo cả source/target connection.


## SQL Schedule

SQL Schedule cho phép lưu và tự động thực thi SQL theo lịch trong VS Code.

- Tạo lịch từ nội dung SQL đang mở trong editor bằng lệnh **SQL: Tạo lịch chạy SQL**.
- Chọn connection đã cấu hình trong `sql-table-reader.connections`.
- Hỗ trợ lặp theo số phút, hằng ngày, hằng tuần hoặc chạy một lần tại thời điểm chỉ định.
- Cấu hình lịch bằng **SQL: Cấu hình Schedule**: giao diện Webview để tạo/chỉnh sửa SQL, connection, tần suất và thời điểm chạy.
- Quản lý nhanh bằng **SQL: Quản lý lịch chạy**: bật/tắt, chạy ngay, xem SQL và xóa lịch.
- Cấu hình lịch được lưu trong VS Code `globalState`; thông tin đăng nhập tiếp tục được lấy từ cấu hình/SecretStorage hiện có.
- Lịch chạy bằng provider hiện tại, hỗ trợ SQL Server, SQLite, MySQL và PostgreSQL.

### Schedule Variables và Read-only SQL

Schedule hỗ trợ biến hệ thống và biến do người dùng cấu hình:

- Biến hệ thống: `CURRENT_DATE`, `CURRENT_DATETIME`, `CURRENT_TIME`, `YESTERDAY`, `TOMORROW`, `CURRENT_YEAR`, `CURRENT_MONTH`, `CURRENT_DAY`, `SCHEDULE_ID`, `SCHEDULE_NAME`, `RUN_ID`.
- Biến tĩnh: khai báo `source: "static"` cùng `value`.
- Dynamic Variable: khai báo `source: "query"` cùng một câu SELECT. Extension lấy giá trị ở dòng đầu tiên/cột đầu tiên; có thể dùng các biến đã resolve trước đó.
- Nếu kết quả query là NULL/không có dòng, Schedule dùng `defaultValue` nếu được cấu hình; nếu không sẽ dừng lần chạy.
- Biến được thay thế thành SQL literal đã escape; phiên bản hiện tại dành cho giá trị dữ liệu, không dùng để thay tên schema/table/identifier. Không đặt biến trong dấu nháy SQL vì extension tự tạo literal (ví dụ `WHERE BatchDate = ${BATCH_DATE}`).

Ví dụ cấu hình Variables:

```json
[
  {
    "name": "BATCH_DATE",
    "source": "query",
    "query": "SELECT TOP 1 BatchDate FROM dbo.BatchControl WHERE Status = 'READY' ORDER BY CreatedDate DESC"
  },
  {
    "name": "SOURCE_SYSTEM",
    "source": "static",
    "value": "CORE_BANKING"
  }
]
```

SQL chính:

```sql
SELECT *
FROM dbo.Transactions
WHERE CAST(TransactionDate AS date) = ${BATCH_DATE}
  AND SourceSystem = ${SOURCE_SYSTEM}
  AND CAST(CreatedDate AS date) = ${CURRENT_DATE};
```

**Read-only:** SQL chính và SQL lấy biến đều chỉ chấp nhận một câu `SELECT` hoặc `WITH ... SELECT`. Các lệnh ghi, DDL, procedure execution, nhiều câu lệnh, sequence mutation và locking hints bị chặn trước khi chạy. SQL Server chạy với isolation level `READ UNCOMMITTED` và reset về `READ COMMITTED` sau mỗi lần chạy để tránh shared data locks thông thường. PostgreSQL/MySQL sử dụng SELECT thông thường theo cơ chế MVCC của engine; SQLite vẫn có thể giữ read lock ngắn trong lúc statement chạy tùy journal mode. Không có cách nào bảo đảm tuyệt đối không phát sinh mọi loại lock ở mọi database.

Bộ kiểm tra SQL là lớp bảo vệ bổ sung, không thay thế quyền database. Nên cấu hình connection Schedule bằng tài khoản chỉ có quyền SELECT trên các bảng/view cần thiết. Các biến chỉ thay thế giá trị dữ liệu, không thay thế identifier.

**Giới hạn:** scheduler chạy trong tiến trình extension. VS Code phải đang mở để lịch được thực thi; lịch không phải dịch vụ chạy nền của hệ điều hành hoặc máy chủ. Lịch bị trễ khi VS Code đóng/máy ngủ sẽ được kiểm tra khi extension hoạt động trở lại. Câu lệnh được thực thi tự động theo đúng SQL đã lưu, vì vậy chỉ bật lịch tự động cho câu lệnh đáng tin cậy.
