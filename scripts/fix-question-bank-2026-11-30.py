"""
scripts/fix-question-bank-2026-11-30.py — Sửa lỗi câu hỏi Khối 11 & 12 (rà ngày 30/11/2026).

  1. Các câu lỗi thật trong danh sách của scripts/audit-questions.mjs
     (phần lớn 35 câu bị báo là báo nhầm — đã chỉnh luật trong máy quét).
  2. Rà chuyên môn từng câu Khối 11 (các mục "KHỐI 11").
  3. Rà chuyên môn từng câu Khối 12 (các mục "KHỐI 12").

Nguyên tắc: KHÔNG xóa câu (giữ id, số câu, manifest và lịch sử làm bài); câu trùng được viết lại
thành tình huống khác. Mỗi chỉnh sửa KIỂM TRA nội dung cũ trước khi thay (sai lệch -> dừng). Chạy lại an toàn.
Sau khi chạy: python scripts/build-answer-store.py && node scripts/bump-version.mjs <build>

    python scripts/fix-question-bank-2026-11-30.py
"""
import json, sys

ROOT = 'data'
GRADES = ('10', '11', '12')
raw = {g: open(f'{ROOT}/grade_{g}.json', encoding='utf-8').read() for g in GRADES}
data = {g: json.loads(raw[g]) for g in GRADES}
by_id = {q['id']: q for g in data for q in data[g]}
log = []


def q(qid):
    if qid not in by_id:
        sys.exit(f'Không tìm thấy {qid}')
    return by_id[qid]


def set_field(qid, field, new, old, note):
    item = q(qid)
    cur = item[field]
    if cur == new:
        return
    if cur != old:
        sys.exit(f'{qid}.{field} khác dự kiến:\n  hiện tại: {cur!r}\n  dự kiến : {old!r}')
    item[field] = new
    log.append(f'{qid}: {note}')


def set_options(qid, new, old, note):
    item = q(qid)
    if item['options'] == new:
        return
    if item['options'] != old:
        sys.exit(f'{qid}.options khác dự kiến:\n  hiện tại: {item["options"]!r}\n  dự kiến : {old!r}')
    item['options'] = new
    log.append(f'{qid}: {note}')


def set_option(qid, idx, new, old, note):
    item = q(qid)
    cur = item['options'][idx]
    if cur == new:
        return
    if cur != old:
        sys.exit(f'{qid}.options[{idx}] khác dự kiến:\n  hiện tại: {cur!r}\n  dự kiến : {old!r}')
    item['options'][idx] = new
    log.append(f'{qid}: phương án {"ABCD"[idx]} — {note}')


def set_question(qid, new, old, note):
    set_field(qid, 'question', new, old, note)


def set_answer(qid, new, old, note):
    set_field(qid, 'answer', new, old, f'đáp án {old} -> {new} ({note})')


# =============================================================================
# 1. CÂU LỖI THẬT TRONG DANH SÁCH MÁY QUÉT (Khối 12)
# =============================================================================
# --- Bài 28: nhóm câu "gặp lỗi JavaScript ... do đâu?" ---
# "Cannot read properties of undefined (reading 'style')": đối tượng đứng trước .style là undefined,
# tức lệnh chọn phần tử không tìm thấy gì (vd. getElementsByClassName('x')[0] khi trang không có class x).
set_question('q_12_3191',
             "Khi dùng JavaScript để thay đổi định dạng CSS, bạn gặp lỗi 'Uncaught TypeError: Cannot read properties of undefined (reading 'style')'. Lỗi này có thể do đâu?",
             "Khi thực hành với CSS, bạn gặp lỗi 'Uncaught TypeError: Cannot read properties of undefined (reading 'style')'. Lỗi này có thể do đâu?",
             'lỗi này do JavaScript sinh ra, không phải CSS')
set_option('q_12_3191', 0, 'Trang HTML không có phần tử mang class cần tìm nên lệnh chọn phần tử trả về undefined',
           'Thiếu khai báo class trong HTML', 'nêu rõ nguyên nhân')
set_answer('q_12_3191', 'A', 'B', 'viết sai tên "style" không gây lỗi đọc thuộc tính của undefined; lỗi do không tìm thấy phần tử')

# Phương án đúng cũ "Sử dụng phương thức không tồn tại trên đối tượng null hoặc undefined" sai khái niệm
# (innerHTML/style là THUỘC TÍNH; nguyên nhân là phần tử không tồn tại).
NOT_FOUND_OLD = 'Sử dụng phương thức không tồn tại trên đối tượng null hoặc undefined'
set_option('q_12_3193', 2, 'Phần tử cần truy cập không tồn tại (lệnh chọn phần tử trả về null)', NOT_FOUND_OLD, 'sửa khái niệm')
set_option('q_12_3195', 2, 'Phần tử cần truy cập không tồn tại (lệnh chọn phần tử trả về undefined)', NOT_FOUND_OLD, 'sửa khái niệm')
set_option('q_12_3197', 2, 'Phần tử cần truy cập không tồn tại (lệnh chọn phần tử trả về undefined)', NOT_FOUND_OLD, 'sửa khái niệm')

# q_12_3196 trùng q_12_3193, q_12_3199 trùng q_12_3191 (lại lấy đáp án khác) -> viết lại thành lỗi khác
set_question('q_12_3196',
             "Trong quá trình thực hành với JavaScript, bạn gặp lỗi 'Uncaught SyntaxError: Unexpected token }'. Lỗi này có thể do đâu?",
             "Trong quá trình thực hành với JavaScript, bạn gặp lỗi 'Uncaught TypeError: Cannot set properties of null (setting 'innerHTML')'. Lỗi này có thể do đâu?",
             'viết lại (trùng q_12_3193) thành lỗi cú pháp')
set_options('q_12_3196',
            ['Gọi một hàm chưa được định nghĩa', 'Không khai báo biến trước khi sử dụng',
             'Thừa hoặc thiếu dấu ngoặc nhọn { } trong đoạn mã', 'Thiếu khai báo class trong CSS'],
            ['Viết sai tên thuộc tính innerHTML', 'Không khai báo biến trước khi sử dụng', NOT_FOUND_OLD, 'Thiếu khai báo class trong CSS'],
            'phương án cho lỗi cú pháp')
set_question('q_12_3199',
             "Khi thực hành với JavaScript, bạn gặp lỗi 'Uncaught TypeError: ten.toUpperCase is not a function'. Lỗi này có thể do đâu?",
             "Khi thực hành với JavaScript, bạn gặp lỗi 'Uncaught TypeError: Cannot read properties of undefined (reading 'style')'. Lỗi này có thể do đâu?",
             'viết lại (trùng q_12_3191 nhưng khác đáp án) thành lỗi gọi phương thức không có')
set_options('q_12_3199',
            ['Thiếu dấu chấm phẩy ở cuối câu lệnh', 'Không khai báo biến trước khi sử dụng',
             'Biến ten không phải xâu kí tự nên không có phương thức toUpperCase()', 'Thiếu khai báo class trong CSS'],
            ['Viết sai tên thuộc tính style', 'Không khai báo biến trước khi sử dụng', NOT_FOUND_OLD, 'Thiếu khai báo class trong CSS'],
            'phương án cho lỗi gọi phương thức không có')

# --- Bài 09: nội dung <li>A</li> dễ nhầm với chữ cái phương án ---
set_question('q_12_2122',
             'Đoạn mã: <ol start="3"> <li>Táo</li> <li>Cam</li> </ol> sẽ hiển thị kết quả gì?',
             'Đoạn mã: <ol start="3"> <li>A</li> <li>B</li> </ol> sẽ hiển thị kết quả gì?',
             'đổi nội dung mục danh sách để không nhầm với chữ cái phương án')
set_options('q_12_2122',
            ['Táo được đánh số 3, Cam được đánh số 4',
             'Táo được đánh số 1, Cam được đánh số 2 (bỏ qua start vì thiếu type)',
             'Táo được đánh chữ C, Cam được đánh chữ D (tự chuyển sang chữ)',
             'Hai mục hiển thị không có số thứ tự'],
            ['3. A và 4. B', '1. A và 2. B (bỏ qua start vì thiếu type)',
             'C. A và D. B (tự động chuyển sang chữ)', 'A. A và B. B (hiển thị theo nội dung)'],
            'viết lại phương án (bỏ dạng "3. A")')

# --- Bài 01: đối tượng tên "A", "B" trùng chữ cái phương án (sau khi đảo phương án rất dễ nhầm) ---
set_question('q_12_1748',
             'Một dây chuyền lắp ráp lặp lại đúng một động tác hàn là X, một robot tự đổi cách cầm khi vật thể bị méo là Y. Xác định X và Y?',
             'Một dây chuyền lắp ráp lặp lại đúng một động tác hàn là A, một robot tự đổi cách cầm khi vật thể bị méo là B. Xác định A và B?',
             'đổi tên đối tượng A/B -> X/Y')
set_options('q_12_1748',
            ['X là AI, Y là Tự động hóa', 'X là Tự động hóa, Y là AI', 'Cả X và Y đều là Tự động hóa', 'Cả X và Y đều là AI hẹp'],
            ['A là AI, B là Tự động hóa', 'A là Tự động hóa, B là AI', 'Cả A và B là Tự động hóa', 'Cả A và B đều là AI hẹp'],
            'đổi tên đối tượng A/B -> X/Y')

# --- Bài 11: lời dẫn mơ hồ ---
set_question('q_12_2201',
             'Bố cục trang web nào thường được dùng khi kết hợp thanh menu với khung nội tuyến (iframe)?',
             'Bố cục trang web ví dụ?', 'lời dẫn mơ hồ')
set_options('q_12_2201',
            ['Mỗi mục menu mở sang một trang mới hoàn toàn', 'Menu bên trái, khung iframe hiển thị nội dung bên phải',
             'Toàn bộ nội dung đặt trên một trang dài, không có menu', 'Menu đặt ở cuối trang, nội dung hiển thị phía trên'],
            ['Tải lại trang khi bấm', 'Menu trái, iframe phải', 'Tất cả trên 1 trang dài', 'Menu dưới, nội dung trên'],
            'phương án rõ nghĩa')


# =============================================================================
# 2. KHỐI 11
# =============================================================================
# --- Lỗi nhập liệu: công cụ nhập đề cắt mất chuỗi "x. " (tưởng là tiền tố phương án) giữa lời dẫn ---
def fix_stripped(qid, broken, repaired):
    item = q(qid)
    cur = item['question']
    if repaired in cur:
        return
    if broken not in cur:
        sys.exit(f'{qid}: không thấy đoạn lỗi {broken!r}')
    item['question'] = cur.replace(broken, repaired, 1)
    log.append(f'{qid}: khôi phục "{repaired}" (bị cắt khi nhập)')


fix_stripped('q_11_3280', 'phân vùng C và Việc', 'phân vùng C và D. Việc')
fix_stripped('q_11_3287', 'liên tụBạn', 'liên tục. Bạn')
fix_stripped('q_11_3288', 'hỏng hóBạn', 'hỏng hóc. Bạn')
fix_stripped('q_11_3447', 'không xóBạn', 'không xóa. Bạn')
fix_stripped('q_11_3677', 'cùng lúHệ', 'cùng lúc. Hệ')
fix_stripped('q_11_3845', 'cùng lúChiến', 'cùng lúc. Chiến')
fix_stripped('q_11_3872', 'sang ổ Bạn', 'sang ổ D. Bạn')
fix_stripped('q_11_4113', 'ChiTietHĐể', 'ChiTietHD. Để')
fix_stripped('q_11_4321', 'cho weGiải', 'cho web. Giải')
fix_stripped('q_11_4350', 'file nhạLàm', 'file nhạc. Làm')
fix_stripped('q_11_4353', 'ở giữBạn', 'ở giữa. Bạn')
fix_stripped('q_11_3911', 'bảng LOP_HOKhóa', 'bảng LOP_HOC. Khóa')
fix_stripped('q_11_4158', 'vào USBước', 'vào USB. Bước')
# Excel tự đổi phương án "1" thành TRUE khi nhập
set_option('q_11_3893', 0, '1', 'True', 'khôi phục "1" (Excel đổi thành TRUE)')

# --- Bài 2: Thực hành sử dụng hệ điều hành ---
set_question('q_11_3260',
             'Vì sao hệ điều hành Windows không cho phép dùng các kí tự "*" và "?" khi đặt tên tệp tin?',
             'Tại sao khi tạo tên tệp tin, hệ điều hành thường không cho phép chứa ký tự * hay ??',
             'lời dẫn rõ ràng (dấu "??" gây khó đọc)')
# Tệp xóa trên USB (ổ di động) bị xóa hẳn, KHÔNG vào Thùng rác -> tình huống cũ sai thực tế
set_question('q_11_3273',
             'Ổ đĩa D bị đầy, bạn xóa bớt tệp nhưng dung lượng trống không tăng lên. Bạn cần làm gì tiếp theo?',
             'Khi USB bị đầy, bạn xóa tệp nhưng dung lượng trống không tăng lên. Bạn cần làm gì tiếp theo?',
             'tệp xóa trên USB không vào Thùng rác -> đổi tình huống sang ổ đĩa D')
set_options('q_11_3273',
            ['Khởi động lại máy tính', 'Định dạng lại ổ đĩa D (Format)', 'Chống phân mảnh ổ đĩa (Defragment)', 'Làm rỗng thùng rác (Empty Recycle Bin)'],
            ['Khởi động lại máy tính', 'Định dạng lại USB (Format)', 'Cắm USB vào cổng khác', 'Làm rỗng thùng rác (Empty Recycle Bin)'],
            'phương án theo tình huống ổ đĩa D')

# --- Bài 3: Phần mềm nguồn mở và phần mềm chạy trên Internet ---
# Trình duyệt là phần mềm cài trên máy, là công cụ để dùng phần mềm chạy trên Internet
set_question('q_11_3294',
             'Trình duyệt web (Google Chrome, Firefox) có vai trò gì đối với phần mềm chạy trên Internet?',
             'Trình duyệt web (Google Chrome, Firefox) thuộc loại phần mềm nào?',
             'trình duyệt không phải "phần mềm chạy trên Internet"')
set_options('q_11_3294',
            ['Là phần mềm giúp người dùng truy cập và sử dụng các phần mềm chạy trên Internet',
             'Là phần mềm hệ thống dùng để điều khiển ổ cứng',
             'Là phần mềm dùng để lập trình bằng ngôn ngữ máy',
             'Là phần mềm quản trị cơ sở dữ liệu của trang web'],
            ['Phần mềm chạy trên Internet', 'Phần mềm hệ thống điều khiển ổ cứng',
             'Phần mềm lập trình ngôn ngữ máy', 'Phần mềm quản trị cơ sở dữ liệu'],
            'phương án theo lời dẫn mới')

# --- Bài 7: Thực hành tìm kiếm thông tin trên Internet ---
set_option('q_11_3464', 0, 'Do lịch sử tìm kiếm, vị trí địa lý và việc cá nhân hóa kết quả',
           'Do lịch sử tìm kiếm, vị trí địa lý và sở hữu cá nhân hóa', 'sửa lỗi dùng từ')
# Toán tử loại trừ của Google phải viết liền: -"AFF Cup" (có dấu cách thì không loại trừ)
set_option('q_11_3478', 0, '"đội tuyển bóng đá Việt Nam" -"AFF Cup"',
           '"đội tuyển bóng đá Việt Nam" - "AFF Cup"', 'dấu "-" phải viết liền với từ cần loại trừ')

# --- Bài 12: Hệ quản trị CSDL và hệ CSDL ---
# Thay ổ cứng thì dữ liệu không tự "an toàn"; điều được bảo đảm là ứng dụng không phải sửa (độc lập dữ liệu)
set_question('q_11_3676',
             'Khi chuyển CSDL sang ổ cứng mới của máy chủ, vì sao các phần mềm ứng dụng vẫn hoạt động bình thường mà không phải viết lại?',
             'Trong thực tế, khi nâng cấp ổ cứng mới cho máy chủ, tại sao dữ liệu vẫn an toàn?',
             'lời dẫn cũ sai bản chất (độc lập dữ liệu)')
set_option('q_11_3676', 0, 'Do Hệ quản trị CSDL tách biệt cấu trúc logic với cách lưu trữ vật lý (tính độc lập dữ liệu)',
           'Do Hệ quản trị CSDL quản lý cấu trúc logic tách biệt vật lý', 'nêu rõ khái niệm')

# --- Bài 14: SQL (SGK dùng MySQL: không có TOP, lấy n bản ghi đầu bằng LIMIT) ---
set_option('q_11_3761', 0, 'SELECT * FROM SAN_PHAM ORDER BY Gia DESC LIMIT 3',
           'SELECT TOP 3 * FROM SAN_PHAM ORDER BY Gia DESC', 'dùng cú pháp MySQL như SGK')

# --- Bài 21: Thực hành cập nhật và truy xuất dữ liệu ---
# "INSERT INTO ... SET cột = giá trị" là cú pháp HỢP LỆ của MySQL -> có hai đáp án đúng
set_option('q_11_4034', 3, "INSERT LOP VALUES MaLop = '11A1', TenLop = 'Lớp 11A1'",
           "INSERT INTO LOP SET MaLop = '11A1', TenLop = 'Lớp 11A1'", 'phương án nhiễu cũ cũng đúng trong MySQL')
set_option('q_11_4041', 2, 'SELECT * FROM KET_QUA ORDER BY Diem DESC LIMIT 5',
           'SELECT TOP 5 * FROM KET_QUA ORDER BY Diem DESC', 'dùng cú pháp MySQL như SGK')
set_option('q_11_4041', 3, 'SELECT * FROM KET_QUA ORDER BY Diem LIMIT 5',
           'SELECT * FROM KET_QUA ORDER BY Diem LIMIT 5 (trong MySQL)', 'bỏ chú thích gợi ý')

# --- Bài 23: truy xuất qua liên kết bảng ---
# C (NOT IN) cũng đúng -> 2 đáp án; D "Cả phương án 1 và 3" tham chiếu vị trí, sai khi đảo phương án
set_options('q_11_4124',
            ['Liên kết HocSinh và Diem bằng LEFT JOIN, tìm bản ghi có MaDiem là NULL',
             'Liên kết HocSinh và Diem bằng INNER JOIN',
             'SELECT * FROM HocSinh WHERE MaHS IN (SELECT MaHS FROM Diem)',
             'Liên kết HocSinh và Diem bằng INNER JOIN rồi lọc bản ghi có DiemThi = 0'],
            ['Liên kết HocSinh và Diem bằng LEFT JOIN, tìm bản ghi có MaDiem là NULL',
             'Liên kết HocSinh và Diem bằng INNER JOIN',
             'SELECT * FROM HocSinh WHERE MaHS NOT IN (SELECT MaHS FROM Diem)',
             'Cả phương án 1 và 3 đều có thể áp dụng tùy ngữ cảnh SQL'],
            'có 2 đáp án đúng + phương án tham chiếu vị trí')

# --- Bài 25: Phần mềm chỉnh sửa ảnh ---
# Bạt khổ lớn xem từ xa thường in 72–150 DPI; 300 PPI là chuẩn cho bản in xem gần (ảnh, tờ rơi)
set_question('q_11_4197',
             'Khi xuất ảnh để in ấn chất lượng cao xem ở khoảng cách gần (ảnh, tờ rơi, sách), độ phân giải thường nên là bao nhiêu?',
             'Khi xuất ảnh để in bạt quảng cáo lớn, thông số PPI (DPI) tối thiểu thường nên là bao nhiêu?',
             'bạt khổ lớn không cần 300 PPI -> đổi tình huống')


# =============================================================================
# GHI FILE
# =============================================================================
for g in GRADES:
    out = json.dumps(data[g], ensure_ascii=False, indent=2) + '\n'
    if out != raw[g] and json.loads(out) != json.loads(raw[g]):
        with open(f'{ROOT}/grade_{g}.json', 'w', encoding='utf-8', newline='\n') as f:
            f.write(out)

print(f'{len(log)} thay đổi:')
for line in log:
    print('  -', line)
