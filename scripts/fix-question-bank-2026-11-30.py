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
