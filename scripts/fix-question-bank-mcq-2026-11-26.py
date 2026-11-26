"""
scripts/fix-question-bank-mcq-2026-11-26.py — Sửa lỗi câu trắc nghiệm Khối 10 (đọc tay ngày 26/11/2026).

Phạm vi: các câu tính toán/lập trình (Bài 4–5, 17–32). Lỗi gặp:
  - sai đáp án / có hai phương án cùng đúng;
  - mất dấu '-' khi nhập liệu (n - 1, A[-1], b**2 - 4*a*c ...), mất dấu gạch nối trong từ khóa;
  - kí tự lạ (U+E020 thay cho '≠', U+200B), phương án rác ('==', '36800');
  - lời dẫn tham chiếu "hình ảnh" trong video.

Mỗi chỉnh sửa KIỂM TRA nội dung cũ trước khi thay (sai lệch -> dừng). Chạy lại an toàn.
Sau khi chạy: python scripts/build-answer-store.py && node scripts/bump-version.mjs <build>

    python scripts/fix-question-bank-mcq-2026-11-26.py
"""
import json, sys

ROOT = 'data'
data = {g: json.load(open(f'{ROOT}/grade_{g}.json', encoding='utf-8')) for g in ('10', '11', '12')}
by_id = {q['id']: q for g in data for q in data[g]}
log = []
NEQ = '\ue020'  # kí tự riêng (Private Use) bị nhập thay cho '≠'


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
# 1. SAI ĐÁP ÁN
# =============================================================================
set_answer('q_10_997', 'D', 'A', 'range(5, 0) là dãy rỗng')

set_options('q_10_1206', ['Báo lỗi ValueError', '-1', '0', 'False'],
            ['Báo lỗi cú pháp', 'True', '0', 'False'],
            'find() không thấy xâu con trả về -1 (đáp án cũ B = "True" sai)')

set_option('q_10_1207', 0, '-1', 'True', 'thay phương án vô nghĩa')
set_answer('q_10_1207', 'C', 'A', '"hello".find("e") == 1')

set_options('q_10_1599', ['False', 'True', '0', 'Báo lỗi cú pháp'],
            ['0', '1', '2', 'Báo lỗi cú pháp'],
            'not (5 > 3) trả về False (đáp án cũ "0" không phải kết quả Python in ra)')

# a = 0, b = 0, c ≠ 0  ->  0x = -c vô nghiệm (đáp án cũ B "vô số nghiệm" chỉ đúng khi c = 0)
set_question('q_10_1520',
             'Nếu phương trình ax² + bx + c = 0 có a = 0, b = 0, c ≠ 0, chương trình cần đưa ra kết luận gì?',
             f'Nếu phương trình ax² + bx + c = 0 có a=0,b=0,c{NEQ}=0, chương trình cần đưa ra kết luận gì?',
             'khôi phục dấu ≠ bị lỗi kí tự')
set_answer('q_10_1520', 'A', 'B', 'a = 0, b = 0, c ≠ 0 thì vô nghiệm')

# =============================================================================
# 2. HAI PHƯƠNG ÁN CÙNG ĐÚNG -> thay phương án nhiễu cho đúng là sai
# =============================================================================
set_option('q_10_814', 2, 'my-variable', 'myvariable', '"myvariable" cũng hợp lệ, đổi thành tên có dấu "-"')
set_option('q_10_839', 3, 'hoc-sinh-1', 'hocsinh1', '"hocsinh1" cũng hợp lệ, đổi thành tên có dấu "-"')
set_option('q_10_1108', 1, 'x !in A.', 'not x in A.', '"not x in A" tương đương "x not in A"')
set_option('q_10_1368', 1,
           'Khi gọi một hàm với số lượng tham số nhiều hơn số tham số đã khai báo.',
           "Khi gọi một hàm có tên là 'x' nhưng quên chưa định nghĩa hàm đó.",
           'gọi hàm chưa định nghĩa cũng sinh NameError, đổi sang tình huống TypeError')
set_option('q_10_1464', 0, 'Kiểm tra với a = -5, b = 10.', 'Kiểm tra với a = 5, b = 10.',
           'cả 4 bộ cũ đều hợp lệ, cần một bộ có số âm')

# =============================================================================
# 3. KÍ TỰ LẠ: U+E020 thay cho '≠', U+200B
# =============================================================================
set_options('q_10_1515',
            ['Khi cả a, b, c đều khác 0.', 'Khi a ≠ 0 và b = 0.', 'Khi a = 0 và b ≠ 0.', 'Khi a = 0, b = 0, c ≠ 0.'],
            ['Khi cả a,b,c đều khác 0.', f'Khi a{NEQ}=0 và b=0.', f'Khi a=0 và b{NEQ}=0.', f'Khi a=0, b=0, c{NEQ}=0.'],
            'khôi phục dấu ≠ bị lỗi kí tự')
set_question('q_10_1525',
             'Nếu a ≠ 0 và Δ = 0, nghiệm kép của phương trình bậc hai được tính bằng công thức nào?',
             f'Nếu a{NEQ}=0 và Δ=0, nghiệm kép của phương trình bậc hai được tính bằng công thức nào?',
             'khôi phục dấu ≠ bị lỗi kí tự')
set_question('q_10_1526',
             'Nếu Δ > 0, công thức nghiệm x1 trong Python (với math.sqrt) được viết đúng chuẩn là gì?',
             'Nếu Δ>0, công thức nghiệm x1\u200b trong Python (với math.sqrt) được viết đúng chuẩn là gì?',
             'bỏ kí tự ẩn U+200B')

# =============================================================================
# 4. MẤT DẤU '-' KHI NHẬP LIỆU
# =============================================================================
set_options('q_10_806', ['Dấu hai chấm (:)', 'Dấu gạch ngang (-)', 'Dấu mũi tên (->)', 'Dấu bằng (=)'],
            ['Dấu hai chấm (:)', 'Dấu gạch ngang ()', 'Dấu mũi tên (>)', 'Dấu bằng (=)'], 'khôi phục dấu "-"')
set_option('q_10_965', 1, 'Giá trị n - 1.', 'Giá trị n 1.', 'khôi phục dấu "-"')
set_option('q_10_965', 3, 'Giá trị m - 1.', 'Giá trị m 1.', 'khôi phục dấu "-"')
set_option('q_10_966', 3, 'range(0, n - 1)', 'range(0, n 1)', 'khôi phục dấu "-"')
set_question('q_10_1011', 'Đoạn mã: "n = 3; while n > 0: n = n - 1", vòng lặp sẽ thực hiện bao nhiêu lần?',
             'Đoạn mã: "n = 3; while n > 0: n = n 1", vòng lặp sẽ thực hiện bao nhiêu lần?', 'khôi phục dấu "-"')
set_question('q_10_1021', 'Đoạn mã: "x = 10; while x > 5: x = x - 2". Giá trị cuối cùng của x khi vòng lặp kết thúc là?',
             'Đoạn mã: "x = 10; while x > 5: x = x 2". Giá trị cuối cùng của x khi vòng lặp kết thúc là?', 'khôi phục dấu "-"')
set_question('q_10_1025', "Cho mã: \"while n > 0: print('*'); n -= 1\". Để in ra 5 dấu sao, biến n cần khởi tạo bằng mấy?",
             "Cho mã: \"while n > 0: print('*'); n = 1\". Để in ra 5 dấu sao, biến n cần khởi tạo bằng mấy?",
             'khôi phục "n -= 1" (bản cũ "n = 1" là vòng lặp vô hạn)')
set_question('q_10_1030', 'Cho đoạn mã: i = 5; while i >= 1: i = i - 1. Khi vòng lặp kết thúc, điều kiện i >= 1 mang giá trị gì?',
             'Cho đoạn mã: i = 5; while i >= 1: i = i 1. Khi vòng lặp kết thúc, điều kiện i >= 1 mang giá trị gì?', 'khôi phục dấu "-"')
set_question('q_10_1097', 'Trong Python, chỉ số (index) của danh sách có thể mang giá trị âm. Vậy A[-1] mang ý nghĩa gì?',
             'Trong Python, chỉ số (index) của danh sách có thể mang giá trị âm. Vậy A[1] mang ý nghĩa gì?', 'khôi phục A[-1]')
set_option('q_10_1190', 2, 'Phép trừ: s1 - s2', 'Phép trừ: s1 s2', 'khôi phục dấu "-"')
set_question('q_10_1192', 'Nếu biến xâu s đang lưu trữ chữ "Vietnam", thì kí tự tại vị trí s[len(s) - 1] là chữ gì?',
             'Nếu biến xâu s đang lưu trữ chữ "Vietnam", thì kí tự tại vị trí s[len(s)1] là chữ gì?', 'khôi phục dấu "-"')
set_question('q_10_1197', 'Trong ngôn ngữ Python, chỉ số âm -2 được hệ thống dùng để đại diện cho vị trí kí tự nào?',
             'Trong ngôn ngữ Python, chỉ số âm 2 được hệ thống dùng để đại diện cho vị trí kí tự nào?', 'khôi phục dấu "-"')
set_option('q_10_1211', 0, 'Trả về giá trị -1', 'Trả về giá trị 1', 'khôi phục dấu "-"')
set_options('q_10_1524', ['b**2 - 4*a*c', 'b^2 - 4*a*c', 'b*2 - 4ac', 'b(2) - 4*a*c'],
            ['b**2 4*a*c', 'b^2 4*a*c', 'b*2 4ac', 'b(2) 4*a*c'], 'khôi phục dấu "-"')
set_options('q_10_1526',
            ['(-b + math.sqrt(delta)) / (2*a)', '(-b - sqrt(delta)) / 2a', '(-b + math.sqrt) / (2*a)', '(-b + delta) / 2*a'],
            ['(b + math.sqrt(delta)) / (2*a)', '(b sqrt(delta)) / 2a', '(b + math.sqrt) / (2*a)', '(b + delta) / 2*a'],
            'khôi phục dấu "-" (đáp án cũ thiếu -b nên sai)')
set_option('q_10_1559', 0, 'P = m - g', 'P = m g', 'khôi phục dấu "-"')

# =============================================================================
# 5. PHƯƠNG ÁN RÁC / KÍ HIỆU
# =============================================================================
set_option('q_10_1054', 0, 'Tối đa ba kiểu dữ liệu.', '==', 'thay phương án rác')
set_option('q_10_1445', 2, 'int("1.5")', '36800', 'thay phương án rác')
set_option('q_10_1560', 2, '·', '.', 'dấu chấm đơn lẻ trông như lỗi hiển thị')
set_options('q_10_1561', ['10.5 m/s²', '9.0 m/s²', '8.9 m/s²', '9.8 m/s²'],
            ['10.5 m/s2', '9.0 m/s2', '8.9 m/s2', '9.8 m/s2'], 'viết đúng đơn vị m/s²')

# =============================================================================
# 6. MẤT DẤU GẠCH NỐI TRONG TỪ KHÓA
# =============================================================================
set_options('q_10_1163', ['Lệnh lặp repeat-until.', 'Lệnh lặp switch-case.', 'Lệnh lặp for.', 'Lệnh lặp do-while.'],
            ['Lệnh lặp repeatuntil.', 'Lệnh lặp switchcase.', 'Lệnh lặp for.', 'Lệnh lặp dowhile.'], 'khôi phục dấu gạch nối')
set_question('q_10_1460', 'Lợi ích lớn nhất của tính năng chạy chương trình từng bước (step-by-step) là gì?',
             'Lợi ích lớn nhất của tính năng chạy chương trình từng bước (stepbystep) là gì?', 'khôi phục dấu gạch nối')
set_option('q_10_1505', 1, 'Vòng lặp do-while.', 'Vòng lặp dowhile.', 'khôi phục dấu gạch nối')
set_option('q_10_1259', 0, 'Các hàm đã được thiết kế sẵn (Built-in).', 'Các hàm đã được thiết kế sẵn (Builtin).', 'khôi phục dấu gạch nối')
set_option('q_10_1003', 0, 'Từ khóa for-in.', 'Từ khóa forin.', 'khôi phục dấu gạch nối')
set_option('q_10_1003', 3, 'Từ khóa loop-do.', 'Từ khóa loopdo.', 'khôi phục dấu gạch nối')

# =============================================================================
# 7. LỜI DẪN SAI / THAM CHIẾU VIDEO / TRÙNG
# =============================================================================
set_question('q_10_881', 'Nguyên nhân chính khiến câu lệnh ép kiểu int("3.14") gây ra lỗi ValueError là gì?',
             'Nguyên nhân chính khiến câu lệnh ép kiểu int("3.14") ném ra thông báo lỗi cú pháp là gì?',
             'int("3.14") sinh ValueError, không phải lỗi cú pháp')
set_question('q_10_1253',
             'Việc gom một nhóm câu lệnh thành một khối có tên riêng để gọi lại nhiều lần là ý tưởng của khái niệm nào?',
             'Hình ảnh minh họa việc gom các khối mã phức tạp thành một biểu tượng đơn giản đại diện cho khái niệm nào?',
             'bỏ tham chiếu hình ảnh trong video')
set_question('q_10_1512',
             'Trong gỡ lỗi chương trình, biểu tượng chiếc kính lúp thường mang ý nghĩa ẩn dụ cho hành động gì?',
             'Hình ảnh chiếc kính lúp trong phần "Kỹ năng gỡ lỗi" thường mang ý nghĩa ẩn dụ cho hành động gì?',
             'bỏ tham chiếu hình ảnh trong video')
set_question('q_10_224', 'Phép toán NAND (phủ định của phép AND) cho kết quả như thế nào?',
             'Phép toán nào lấy phủ định của phép toán AND? (NAND)',
             'lời dẫn hỏi "phép toán nào" nhưng phương án mô tả kết quả')

# q_10_153 trùng nội dung với một câu khác (19 -> 10011) -> đổi sang chiều nhị phân -> thập phân
item = q('q_10_153')
NEW_153 = ('Số nhị phân 10110 có giá trị trong hệ thập phân là bao nhiêu?', ['22', '26', '20', '18'], 'A')
OLD_153 = ('Số 19 trong hệ thập phân khi chuyển sang hệ nhị phân có kết quả là gì?', ['10011', '10101', '11001', '10111'], 'A')
cur = (item['question'], item['options'], item['answer'])
if cur != NEW_153:
    if cur != OLD_153:
        sys.exit(f'q_10_153 khác dự kiến: {cur!r}')
    item['question'], item['options'], item['answer'] = NEW_153[0], NEW_153[1], NEW_153[2]
    log.append('q_10_153: thay câu trùng (19 -> 10011) bằng câu 10110₂ = 22')

# =============================================================================
# Ghi dữ liệu
# =============================================================================
for g in data:
    with open(f'{ROOT}/grade_{g}.json', 'w', encoding='utf-8', newline='\n') as f:
        f.write(json.dumps(data[g], ensure_ascii=False, indent=2) + '\n')

print(f'{len(log)} thay đổi:')
for line in log:
    print('  -', line)
