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
# 3. KHỐI 12
# =============================================================================
# --- Bài 01: Làm quen với trí tuệ nhân tạo ---
# "dựa trên hàng triệu ca bệnh cũ" nhấn vào năng lực HỌC, nhưng đáp án là Suy luận + Giải quyết vấn đề
set_question('q_12_1740',
             'Một "bác sĩ AI" vận dụng tri thức y khoa để suy ra bệnh từ các triệu chứng rồi đề xuất phác đồ điều trị. Quá trình này thể hiện chủ yếu hai năng lực nào?',
             'Một "bác sĩ AI" chẩn đoán bệnh dựa trên hàng triệu ca bệnh cũ. Quá trình này kết hợp chủ yếu hai năng lực nào?',
             'lời dẫn cũ gợi ý năng lực "Học", lệch đáp án')

# --- Bài 04: tên miền bị công cụ soạn thảo tự đổi thành link tìm kiếm Google ---
def fix_text(qid, broken, repaired, note):
    item = q(qid)
    cur = item['question']
    if repaired in cur and broken not in cur:
        return
    if broken not in cur:
        sys.exit(f'{qid}: không thấy {broken!r}')
    item['question'] = cur.replace(broken, repaired)
    log.append(f'{qid}: {note}')


fix_text('q_12_1862', 'gõ "https://www.google.com/search?q=google.com" mà', 'gõ "google.com" mà', 'khôi phục tên miền (bị đổi thành link tìm kiếm)')
fix_text('q_12_1888', '(như https://www.google.com/search?q=google.com)', '(như google.com)', 'khôi phục tên miền (bị đổi thành link tìm kiếm)')

# --- Bài 05: đường dẫn UNC phải có HAI dấu "\" ---
fix_text('q_12_1921', '(\\192.168.1.5)', '(\\\\192.168.1.5)', 'đường dẫn UNC \\\\192.168.1.5')
fix_text('q_12_1921', '(\\MayTinhA)', '(\\\\MayTinhA)', 'đường dẫn UNC \\\\MayTinhA')

# --- Bài 10: Tạo liên kết ---
GMAIL_LINK = 'https://www.google.com/url?sa=E&source=gmail&q=google.com'
set_option('q_12_2164', 3, 'Tên miền google.com bắt buộc phải viết hoa là GOOGLE.COM',
           f'Tên miền {GMAIL_LINK} bắt buộc phải viết hoa là GOOGLE.COM', 'khôi phục tên miền (bị đổi thành link chuyển hướng)')
fix_text('q_12_2174', f'đến {GMAIL_LINK},', 'đến trang google.com,', 'khôi phục tên miền (bị đổi thành link chuyển hướng)')
# href="" (giá trị rỗng) trỏ về chính trang hiện tại; chỉ khi KHÔNG có thuộc tính href thẻ <a> mới là văn bản thường
set_question('q_12_2185',
             'Nếu thẻ <a> không có thuộc tính href, thẻ đó hoạt động ra sao?',
             'Nếu không điền giá trị cho thuộc tính href, thẻ <a> hoạt động ra sao?',
             'href rỗng là tải lại trang; đáp án đúng ứng với trường hợp không có href')

# --- Bài 11: iframe + target ---
# target trỏ tới tên khung KHÔNG tồn tại -> trình duyệt mở tab/cửa sổ MỚI (không đè lên tab hiện tại)
set_option('q_12_2199', 2, 'Mở trang trong một tab (cửa sổ) mới', 'Mở đè lên tab hiện tại', 'hành vi thật của trình duyệt')
set_option('q_12_2199', 3, 'Tải lại toàn bộ trang hiện tại', 'Mở popup', 'phương án nhiễu cũ gần nghĩa với đáp án mới')
# target chỉ khớp với thuộc tính name của iframe (không khớp id)
set_option('q_12_2225', 0, 'Mở trong thẻ <iframe> có thuộc tính name là "khung_chinh"',
           'Mở trong thẻ <iframe> có name hoặc id là "khung_chinh"', 'target không khớp với id')

# --- Bài 13: dấu ";" cuối cùng trong khối CSS là KHÔNG bắt buộc -> "h1 { color: red }" vẫn đúng cú pháp
set_option('q_12_2305', 0, 'h1 { color: red font-size: 20px; }',
           'h1 { color: red } (thiếu dấu chấm phẩy nếu có dòng sau)', 'phương án cũ không sai cú pháp')
# --- Bài 14: font-weight: 700 CHÍNH LÀ bold -> lời dẫn "không dùng bold" mâu thuẫn đáp án
set_question('q_12_2382', 'Giá trị số nào của font-weight làm chữ đậm tương đương từ khóa bold?',
             'Tạo điểm nhấn mạnh không dùng bold?', 'lời dẫn mâu thuẫn với đáp án')
set_options('q_12_2382', ['font-weight: 700', 'font-weight: 100', 'font-weight: 300', 'font-weight: 400'],
            ['font-weight: 700', 'font-weight: 100', 'font-size: 10px', 'font-style: italic'], 'phương án theo lời dẫn mới')

# --- Bài 15: Tạo màu cho chữ và nền ---
# background-color cũng KHÔNG kế thừa -> 2 đáp án; thay bằng thuộc tính có kế thừa
set_option('q_12_2411', 3, 'Thuộc tính line-height (chiều cao dòng)',
           'Thuộc tính background-color (trong một số trường hợp)', 'background-color cũng không kế thừa -> 2 đáp án')
set_option('q_12_2421', 3, 'background-color: yellow;', 'background-color: yellow; (nhưng đây là tên màu)', 'bỏ lời gợi ý trong phương án')
set_option('q_12_2422', 2, 'div > span', 'div > span (chỉ chọn con trực tiếp, chưa đủ bao quát)', 'bỏ lời gợi ý trong phương án')
# ul > li chọn MỌI li có cha là ul, kể cả li của danh sách con
set_option('q_12_2450', 3, 'Tất cả thẻ li có cha là thẻ ul (kể cả danh sách con).', 'Tất cả thẻ li.', 'nêu rõ đáp án đúng')
set_answer('q_12_2450', 'D', 'C', 'ul > li khớp cả li của danh sách lồng bên trong')
# --- Bài 16: dấu "*" bị mất khi nhập ("20*2 + 5*2" -> "202 + 52")
set_option('q_12_2484', 0, '250px (200 + 20*2 + 5*2)', '250px (200 + 202 + 52)', 'khôi phục dấu nhân bị mất')

# --- Bài 17: Các mức ưu tiên của bộ chọn ---
# ul#nav li.active a = 1 + 100 + 1 + 10 + 1 = 113 (phương án đúng ghi nhầm 112)
set_option('q_12_2533', 0, '113 điểm (1+100+1+10+1)', '112 điểm (1+100+1+10+1)', 'cộng sai: 1+100+1+10+1 = 113')
# div#header .menu li = 1 + 100 + 10 + 1 = 112 (1 ID, 1 class, 2 thẻ) — phương án đúng ghi nhầm 111
set_option('q_12_2554', 0, '112 (1 ID, 1 Class, 2 Thẻ)', '111 (1 ID, 1 Class, 2 Thẻ)', 'cộng sai: 100+10+1+1 = 112')
set_option('q_12_2554', 1, '111 (1 ID, 1 Class, 1 Thẻ)', '112 (1 ID, 1 Class, 1 Thẻ)', 'phương án nhiễu cũ trùng số với đáp án đúng')
# Trình duyệt vẫn chấp nhận cú pháp cũ :first-line (1 dấu hai chấm) -> 2 đáp án đúng
set_option('q_12_2541', 1, 'p.intro::first-word { text-transform: uppercase; }',
           'p.intro:first-line { text-transform: uppercase; }', ':first-line (cú pháp cũ) vẫn hợp lệ')

# --- Bài 22: VGA = Video Graphics Array ---
set_option('q_12_2752', 0, 'Cổng VGA (Video Graphics Array) hoặc HDMI (High-Definition Multimedia Interface)',
           'Cổng VGA (Vector Graphic Arrays) hoặc HDMI (High-Definition Multimedia Interface)', 'sai tên viết tắt VGA')

# --- Bài 23: lời dẫn dính tiêu đề mục của tài liệu nguồn ---
set_question('q_12_2844', 'Dự án thực tế được lấy làm ví dụ minh họa trong bài ("Việt Nam: Vẻ đẹp tiềm ẩn") có chủ đề gì?',
             'Phân tích ví dụ thực tế nội dung trang web "Việt Nam: Vẻ đẹp tiềm ẩn"\nDự án thực tế được lấy làm ví dụ minh họa có chủ đề gì?',
             'bỏ tiêu đề mục bị dính vào lời dẫn')

# --- Bài 25: Xây dựng phần thân và chân trang web ---
# Ba câu cùng lời dẫn "nội dung động / cập nhật thường xuyên / theo điều kiện" -> JavaScript và PHP đều đúng
TECH = ['HTML tĩnh', 'JavaScript', 'CSS', 'PHP']
set_question('q_12_2932',
             'Để nội dung trong phần thân trang thay đổi ngay trên trình duyệt khi người dùng nhấn nút (không tải lại trang), bạn cần sử dụng công nghệ nào sau đây?',
             'Để tạo một phần thân trang web với nội dung động, bạn cần sử dụng công nghệ nào sau đây?',
             'lời dẫn mơ hồ (JavaScript và PHP đều tạo được nội dung động)')
set_question('q_12_2934',
             'Để phần thân trang web hiển thị nội dung lấy từ cơ sở dữ liệu trên máy chủ (được cập nhật thường xuyên), bạn cần sử dụng công nghệ phía máy chủ nào sau đây?',
             'Để tạo một phần thân trang web với nội dung được cập nhật thường xuyên, bạn cần sử dụng công nghệ nào sau đây?',
             'lời dẫn mơ hồ')
set_question('q_12_2936',
             'Để định dạng màu nền, phông chữ và khoảng cách cho phần thân trang web, bạn cần sử dụng công nghệ nào sau đây?',
             'Để tạo một phần thân trang web với nội dung được hiển thị theo điều kiện, bạn cần sử dụng công nghệ nào sau đây?',
             'lời dẫn mơ hồ (trùng ý câu 2932) -> đổi sang CSS')
set_answer('q_12_2936', 'C', 'B', 'lời dẫn mới hỏi về định dạng (CSS)')
# Phương án giữ chỗ "(Lỗi AI bỏ trống)" còn sót — có câu đó lại chính là đáp án
set_options('q_12_2937', ['Chỉ dùng thẻ <img>', 'Thẻ <a> bao quanh thẻ <img>', '<ul>', '<p>'],
            ['<a>', '(Lỗi AI bỏ trống)', '<ul>', '<p>'], 'đáp án đúng đang là chữ giữ chỗ "(Lỗi AI bỏ trống)"')
set_option('q_12_2945', 0, '<span>', '(Lỗi AI bỏ trống)', 'thay chữ giữ chỗ')
set_option('q_12_2947', 0, '<hr>', '(Lỗi AI bỏ trống)', 'thay chữ giữ chỗ')
# <nav> cũng là lựa chọn hợp lý cho "danh sách liên kết" -> 2 đáp án
set_option('q_12_2943', 3, '<table>', '<nav>', '<nav> cũng hợp lý -> 2 đáp án')
# <article> không phải "đoạn văn bản định dạng phong phú"; <article> bao một nội dung độc lập
set_question('q_12_2946', 'Khi xây dựng phần thân trang web, thẻ HTML5 nào dùng để bao một bài viết độc lập, hoàn chỉnh (ví dụ một bản tin)?',
             'Khi xây dựng phần thân trang web, bạn cần sử dụng thẻ nào để tạo một đoạn văn bản có thể được định dạng phong phú?',
             'mô tả sai vai trò của <article>')

# --- Bài 26: Liên kết và thanh điều hướng ---
set_option('q_12_2985', 1, 'Sử dụng thẻ <link>', 'Sử dụng thẻ', 'tên thẻ bị bộ lọc HTML xóa mất')
# "Tất cả các đáp án trên" sai khi đảo phương án
set_options('q_12_2987',
            ['Chỉ đến các trang khác trong cùng website', 'Chỉ đến các trang web bên ngoài',
             'Chỉ đến các tệp hình ảnh của trang web',
             'Đến trang khác trong cùng website, trang web bên ngoài, tệp tin hoặc một vị trí trong trang'],
            ['Đến các tệp tin khác trên cùng một máy chủ', 'Đến các trang web hoặc tài nguyên bên ngoài',
             'Đến thư mục chứa hình ảnh của trang web', 'Tất cả các đáp án trên đều đúng'],
            'bỏ phương án "Tất cả các đáp án trên" (sai khi đảo phương án)')
# data-icon không hiển thị gì; dùng ảnh làm liên kết = đặt <img> trong <a>
set_question('q_12_3011', 'Để dùng ảnh biểu tượng icon.png làm liên kết sang trang2.html thay cho chữ, cách viết nào đúng?',
             'Trong quá trình tạo liên kết giữa các trang web, bạn muốn sử dụng một biểu tượng đặc biệt thay vì văn bản. Để thực hiện điều này, bạn cần thêm thuộc tính nào vào thẻ <a>?',
             'đáp án cũ (data-icon) sai bản chất')
set_options('q_12_3011',
            ['<a href="trang2.html"><img src="icon.png" alt="Trang 2"></a>', '<a icon="icon.png" href="trang2.html"></a>',
             '<a src="icon.png" href="trang2.html"></a>', '<img href="trang2.html" src="icon.png">'],
            ["icon='path/to/icon.png'", "data-icon='path/to/icon.png'", "src='path/to/icon.png'", "class='icon-link'"],
            'phương án theo lời dẫn mới')
set_answer('q_12_3011', 'A', 'B', '<img> đặt trong <a>')
# q_12_3015 trùng gần như nguyên văn q_12_3012 -> đổi sang vấn đề thanh điều hướng bị nội dung đè lên
set_question('q_12_3015',
             'Thanh điều hướng dùng "position: fixed; top: 0;" nhưng khi cuộn trang lại bị các khối nội dung khác đè lên. Thuộc tính CSS nào giúp thanh điều hướng luôn nằm trên cùng?',
             'Bạn đang thiết kế một trang web với thanh điều hướng cố định ở phía trên màn hình. Để đảm bảo rằng nội dung chính của trang không bị dịch chuyển khi thanh điều hướng xuất hiện, bạn cần sử dụng thuộc tính CSS nào?',
             'viết lại (trùng q_12_3012)')
set_options('q_12_3015', ['z-index: 1000;', 'top-padding: 50px;', 'margin-top: -50px;', 'padding-top: 50px;'],
            ['position: fixed;', 'top-padding: 50px;', 'margin-top: -50px;', 'padding-top: 50px;'], 'phương án theo lời dẫn mới')
set_answer('q_12_3015', 'A', 'D', 'z-index đưa phần tử lên trên')
# --- Bài 27: Biểu mẫu trên trang web ---
# Phương án viết hoàn toàn bằng tiếng Anh
set_options('q_12_3075',
            ['Kiểm tra dữ liệu ngay trên trình duyệt trước khi gửi, đồng thời kiểm tra lại ở máy chủ',
             'Gửi dữ liệu lên máy chủ mà không báo lỗi nhập liệu cho người dùng',
             'Không cần kiểm tra dữ liệu người dùng nhập vào',
             'Lưu thẳng dữ liệu người dùng nhập vào cơ sở dữ liệu mà không kiểm tra'],
            ['Validating form data using client-side scripting', 'Using server-side validation only',
             'Not validating the form at all', 'Sending raw user input to the database without checking'],
            'Việt hóa phương án (đang là tiếng Anh)')
# Thuộc tính HTML5 (required, type="email"...) cũng kiểm tra được -> phương án A cũng đúng
VALIDATE_OPTS = ['Thiết lập quy tắc kiểm tra dữ liệu trong HTML', 'Viết mã JavaScript để kiểm tra dữ liệu ngay tại trình duyệt của người dùng',
                 'Không cần thiết lập bất kỳ quy tắc kiểm tra nào', 'Gửi tất cả dữ liệu đến máy chủ mà không kiểm tra']
set_option('q_12_3076', 0, 'Dùng CSS tô màu đỏ cho các ô bắt buộc', VALIDATE_OPTS[0], 'HTML5 cũng kiểm tra được -> 2 đáp án')
# q_12_3078 gần trùng q_12_3076 -> hỏi về thuộc tính HTML5 required
set_question('q_12_3078', 'Thuộc tính HTML5 nào buộc người dùng phải điền một ô nhập liệu trước khi gửi biểu mẫu?',
             'Để đảm bảo rằng dữ liệu được nhập vào biểu mẫu trên trang web là chính xác và đầy đủ, kỹ sư phần mềm cần thực hiện công việc nào?',
             'viết lại (trùng q_12_3076, có 2 đáp án đúng)')
set_options('q_12_3078', ['required', 'placeholder', 'readonly', 'value'], VALIDATE_OPTS, 'phương án theo lời dẫn mới')
set_answer('q_12_3078', 'A', 'B', 'thuộc tính required')
# q_12_3077 trùng ý q_12_3074 (đều JavaScript) -> hỏi công nghệ phía máy chủ
set_question('q_12_3077', 'Công nghệ nào chạy trên máy chủ để nhận và lưu dữ liệu người dùng gửi từ biểu mẫu vào cơ sở dữ liệu?',
             'Kỹ sư phần mềm cần sử dụng công nghệ nào để tạo ra một biểu mẫu tương tác và linh hoạt trên trang web?',
             'viết lại (trùng q_12_3074)')
set_answer('q_12_3077', 'D', 'A', 'PHP chạy phía máy chủ')
# --- Bài 28: Thực hành tổng hợp ---
# Thẻ <img> bị bộ lọc HTML xóa khi nhập đề -> còn lại chữ giữ chỗ / khoảng trống
set_option('q_12_3163', 1, '<img>', '(Lỗi AI bỏ trống)', 'thay chữ giữ chỗ')
set_option('q_12_3167', 0, '<img>', '(Lỗi AI bỏ trống)', 'đáp án đúng đang là chữ giữ chỗ (thẻ <img> bị xóa khi nhập)')
# download là thuộc tính của <a>, không phải <img>; lời dẫn còn mất chữ "<img>"
set_question('q_12_3170',
             'Để tạo liên kết giúp người dùng tải ảnh hinh.jpg về máy thay vì chỉ mở ảnh trong trình duyệt, cần thêm thuộc tính nào vào thẻ <a href="hinh.jpg">?',
             'Trong bài thực hành tổng hợp, sau khi sử dụng lệnh  để hiển thị một hình ảnh trong trang web, bạn cần thêm thuộc tính nào để đảm bảo hình ảnh có thể được tải về máy tính của người dùng?',
             'mất chữ <img>; download là thuộc tính của <a>')
# "Trong đoạn mã sau đây" nhưng câu hỏi không kèm đoạn mã nào
for _qid in ('q_12_3171', 'q_12_3173', 'q_12_3174', 'q_12_3175'):
    fix_text(_qid, ' Trong đoạn mã sau đây, ', ' ', 'bỏ "Trong đoạn mã sau đây" (không có đoạn mã)')
fix_text('q_12_3171', 'nút. thuộc tính', 'nút. Thuộc tính', 'viết hoa đầu câu')
fix_text('q_12_3175', 'nút. thuộc tính', 'nút. Thuộc tính', 'viết hoa đầu câu')
fix_text('q_12_3173', 'nút. phương thức', 'nút. Phương thức', 'viết hoa đầu câu')
fix_text('q_12_3174', 'khác. thuộc tính', 'khác. Thuộc tính', 'viết hoa đầu câu')
set_question('q_12_3172', 'Trong thẻ <link rel="stylesheet" ...>, thuộc tính nào chỉ định đường dẫn tới tệp style.css?',
             'Trong quá trình tạo một trang web, bạn muốn đặt tên cho file CSS là style.css. Trong HTML, thuộc tính nào được sử dụng để liên kết file CSS này với trang web?',
             'rel cũng tham gia liên kết CSS -> hỏi rõ thuộc tính chứa đường dẫn')
# HTML không có thẻ <transition>
set_question('q_12_3180', 'Để màu nền của nút đổi mượt mà trong 0,3 giây khi di chuột qua, ta dùng khai báo CSS nào?',
             'Để tạo một hiệu ứng chuyển trang mượt mà trong HTML, bạn cần sử dụng thẻ nào sau đây?',
             'đáp án cũ <transition> không phải thẻ HTML')
set_options('q_12_3180', ['transition: background-color 0.3s;', 'animate: background-color 0.3s;', 'smooth: 0.3s;', 'delay-color: 0.3s;'],
            ['<transition>', '<animate>', '<style>', '<script>'], 'phương án theo lời dẫn mới')
# Phương án D cũng chứa href -> cũng tạo được liên kết
set_option('q_12_3185', 3, "class='http://example.com'", "class='link' href='http://example.com'", 'phương án D cũng có href -> 2 đáp án')
# Thiếu đoạn mã; phương án A, D cũng gây SyntaxError -> nhiều đáp án
set_question('q_12_3190', "Trong quá trình thực hành tổng hợp, bạn gặp lỗi 'SyntaxError: Unexpected token' khi chạy mã JavaScript. Lỗi này có thể do đâu?",
             "Trong quá trình thực hành tổng hợp, bạn gặp lỗi 'SyntaxError: Unexpected token' khi chạy đoạn mã JavaScript sau. Lỗi này có thể do đâu?",
             'không có đoạn mã kèm theo')
set_options('q_12_3190', ['Tệp ảnh chèn vào trang có dung lượng quá lớn', 'Dùng một biến chưa được khai báo',
                          'Viết sai cú pháp: thừa/thiếu dấu ngoặc, dấu phẩy hoặc dùng sai từ khóa', 'Trình duyệt chưa được cập nhật phiên bản mới'],
            ['Thiếu dấu ngoặc nhọn đóng ở cuối câu lệnh', 'Viết sai tên biến hoặc hàm', 'Sai cú pháp của toán tử hoặc từ khóa', 'Đặt sai vị trí của dấu phẩy trong mảng'],
            'A, D cũ cũng là lỗi cú pháp -> nhiều đáp án')
fix_text('q_12_3192', 'thực hành với HTML, bạn gặp lỗi', 'thực hành với JavaScript, bạn gặp lỗi', 'ReferenceError là lỗi JavaScript')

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
