"""
scripts/fix-question-bank-2026-11-26.py — Sửa lỗi ngân hàng câu hỏi phát hiện khi rà soát ngày 26/11/2026.

Mỗi chỉnh sửa gắn với id câu hỏi và KIỂM TRA nội dung cũ trước khi thay (sai lệch -> dừng).
Chạy lại an toàn: câu đã sửa thì bỏ qua. Sau khi sửa: chuẩn hóa tên bài Khối 12 và tính lại
thống kê topics/lessons/levels trong data/manifest.json.

    python scripts/fix-question-bank-2026-11-26.py
"""
import json, re, sys
from collections import OrderedDict

ROOT = 'data'
data = {g: json.load(open(f'{ROOT}/grade_{g}.json', encoding='utf-8')) for g in ('10', '11', '12')}
by_id = {q['id']: q for g in data for q in data[g]}
log = []


def q(qid):
    if qid not in by_id:
        sys.exit(f'Không tìm thấy {qid}')
    return by_id[qid]


def set_field(qid, field, new, old=None, note=''):
    item = q(qid)
    cur = item[field]
    if cur == new:
        return
    if old is not None and cur != old:
        sys.exit(f'{qid}.{field} khác dự kiến:\n  hiện tại: {cur!r}\n  dự kiến : {old!r}')
    item[field] = new
    log.append(f'{qid}: {note or field}')


def set_option(qid, idx, new, old_contains=None, note=''):
    item = q(qid)
    cur = item['options'][idx]
    if cur == new:
        return
    if old_contains is not None and old_contains not in cur:
        sys.exit(f'{qid}.options[{idx}] không chứa {old_contains!r}: {cur!r}')
    item['options'][idx] = new
    log.append(f'{qid}: phương án {"ABCD"[idx]} — {note}')


def replace_text(qid, old, new, note):
    """Thay chuỗi trong đề hoặc phương án (phải xuất hiện đúng ở một trường)."""
    item = q(qid)
    fields = [('question', None)] + [('options', i) for i in range(len(item['options']))]
    hits = []
    for f, i in fields:
        val = item[f] if i is None else item[f][i]
        if old in val:
            hits.append((f, i))
    if not hits:
        if any(new in (item[f] if i is None else item[f][i]) for f, i in fields):
            return
        sys.exit(f'{qid}: không thấy {old!r}')
    for f, i in hits:
        if i is None:
            item[f] = item[f].replace(old, new)
        else:
            item[f][i] = item[f][i].replace(old, new)
    log.append(f'{qid}: {note}')


def rewrite(qid, question, options, answer, note):
    item = q(qid)
    if item['question'] == question and item['options'] == options and item['answer'] == answer:
        return
    item['question'] = question
    item['options'] = options
    item['answer'] = answer
    log.append(f'{qid}: {note}')


# =============================================================================
# 1. CÂU ĐÚNG/SAI SAI CẤU TRÚC: mệnh đề nằm trong lời dẫn, phương án là tổ hợp "Đ, S, Đ, S"
# =============================================================================
rewrite('q_10_267', 'Đánh giá tính Đúng/Sai của các phát biểu sau về quá trình số hoá âm thanh:', [
    'Tín hiệu âm thanh tương tự (analog) là tín hiệu liên tục.',
    'Số hoá là quá trình chuyển đổi tín hiệu liên tục thành tín hiệu rời rạc.',
    'Bước lấy mẫu chỉ ghi lại các mốc thời gian, không ghi lại biên độ.',
    'Độ sâu bit quyết định số mức biên độ có thể biểu diễn.'], 'Đ,Đ,S,Đ', 'DS sai cấu trúc -> 4 mệnh đề')
rewrite('q_10_268', 'Đánh giá tính Đúng/Sai của các phát biểu sau về định dạng tệp âm thanh:', [
    'Tệp .wav thường lưu trữ âm thanh ở dạng không nén.',
    'Định dạng .mp3 giữ nguyên vẹn 100% dữ liệu âm thanh gốc.',
    'Nén mất dữ liệu giúp giảm đáng kể dung lượng tệp âm thanh.',
    'Điện thoại di động hiện nay không thể phát được tệp .wav.'], 'Đ,S,Đ,S', 'DS sai cấu trúc -> 4 mệnh đề')
rewrite('q_10_294', 'Đánh giá tính Đúng/Sai của các phát biểu sau về hình ảnh số:', [
    'Hình ảnh bitmap được tạo thành từ các điểm ảnh (pixel).',
    'Khi thu nhỏ ảnh bitmap, chất lượng ảnh luôn tăng lên.',
    'Hệ màu RGB gồm ba màu Red, Green, Black.',
    'Màn hình máy tính hiển thị hình ảnh theo các điểm ảnh.'], 'Đ,S,S,Đ', 'DS sai cấu trúc -> 4 mệnh đề')
rewrite('q_10_295', 'Đánh giá tính Đúng/Sai của các phát biểu sau về hệ màu RGB:', [
    'Trong ảnh màu 24 bit, mỗi màu cơ bản dùng 1 byte để biểu diễn cường độ.',
    'Trộn cường độ tối đa của cả 3 màu cơ bản thu được màu đen.',
    'Mã màu RGB (0, 255, 0) là màu xanh lá cây thuần.',
    'Màn hình máy tính tạo ra các màu sắc bằng cách pha trộn ánh sáng đỏ, xanh lá và xanh dương.'], 'Đ,S,Đ,Đ', 'DS sai cấu trúc -> 4 mệnh đề')

# 2. Lời dẫn DS chép lặp nguyên 4 mệnh đề -> chỉ giữ câu dẫn
for qid in ['q_10_631', 'q_10_632', 'q_10_633', 'q_10_634', 'q_10_635', 'q_10_636', 'q_10_637', 'q_10_638', 'q_10_639', 'q_10_640']:
    item = q(qid)
    stem = item['question']
    if ':' in stem and len(stem.split(':', 1)[1].strip()) > 30:
        item['question'] = stem.split(':', 1)[0].strip() + ':'
        log.append(f'{qid}: bỏ 4 mệnh đề bị chép lặp trong lời dẫn')

# =============================================================================
# 3. SAI ĐÁP ÁN (đã kiểm chứng)
# =============================================================================
set_field('q_10_1085', 'answer', 'S,Đ,Đ,Đ', 'Đ,Đ,Đ,Đ', 'đáp án sai: ds[1] = 20 chứ không phải 30')
set_field('q_10_1567', 'answer', 'S,Đ,Đ,S', 'S,Đ,Đ,Đ', 'đáp án sai: "a" * "b" báo lỗi TypeError')
set_field('q_10_1520', 'answer', 'B', 'A', 'đáp án sai: a=b=c=0 thì phương trình vô số nghiệm')
set_field('q_10_1413', 'answer', 'B', 'B')

# 4. Dữ liệu bị Excel biến "1, 2, 3" thành năm/ngày
rewrite('q_10_868', q('q_10_868')['question'], ['1 2 3', '123', '1, 2, 3', '(1, 2, 3)'], 'A', 'Excel làm hỏng phương án (2003)')
rewrite('q_10_1413', q('q_10_1413')['question'], ['1, 2, 3.', '0, 1, 2.', '0, 1, 2, 3.', '1, 2.'], 'B', 'Excel làm hỏng phương án (2003/2000)')
rewrite('q_10_1556', q('q_10_1556')['question'], ['1, 2, 3', '0, 1, 2, 3', '2, 3, 4', '1, 2, 3, 4'], 'A', 'Excel làm hỏng phương án (2003/2004)')
set_option('q_10_1555', 2, "'HelloWorld'", "HelloWorld'", 'thiếu dấu nháy mở')
set_option('q_10_1555', 3, "'Hello World'", "Hello World'", 'thiếu dấu nháy mở')

# =============================================================================
# 5. MẤT DẤU "-" / KÝ HIỆU KHI NHẬP DỮ LIỆU
# =============================================================================
replace_text('q_10_192', 'từ 127 đến +127', 'từ -127 đến +127', 'mất dấu trừ')
replace_text('q_10_488', 'Dấu trừ ()', 'Dấu trừ (-)', 'mất dấu trừ')
replace_text('q_10_165', 'ký tự trừ ()', 'ký tự trừ (-)', 'mất dấu trừ')
replace_text('q_10_1081', 'len(A) 1', 'len(A) - 1', 'mất dấu trừ')
replace_text('q_10_1170', 's[1] luôn là kí tự cuối cùng', 's[-1] luôn là kí tự cuối cùng', 'mất dấu trừ (s[-1])')
replace_text('q_10_1138', 'insert(1, x) sẽ báo lỗi vì không có chỉ số âm', 'insert(-1, x) sẽ báo lỗi vì không có chỉ số âm', 'mất dấu trừ (insert(-1, x))')
replace_text('q_10_1483', 'a = 5, b = 20', 'a = -5, b = 20', 'mất dấu trừ (dữ liệu âm không hợp lệ)')
replace_text('q_10_335', 'typeC', 'Type-C', 'mất gạch nối')
replace_text('q_10_339', 'TypeA', 'Type-A', 'mất gạch nối')
for qid in ['q_10_564', 'q_10_639', 'q_10_723']:
    replace_text(qid, '(zorder)', '(z-order)', 'mất gạch nối')
replace_text('q_10_640', 'ĐỏXanh láXanh dương', 'Đỏ - Xanh lá - Xanh dương', 'mất gạch nối')
for qid in ['q_10_913', 'q_10_915', 'q_10_930', 'q_10_935', 'q_10_938']:
    item = q(qid)
    changed = False
    for f in ['question']:
        if 'ifelse' in item[f]:
            item[f] = item[f].replace('ifelse', 'if-else'); changed = True
    for i, o in enumerate(item['options']):
        if 'ifelse' in o:
            item['options'][i] = o.replace('ifelse', 'if-else'); changed = True
    if changed:
        log.append(f'{qid}: ifelse -> if-else')
replace_text('q_10_1286', '(builtin)', '(built-in)', 'mất gạch nối')
replace_text('q_10_1672', 'từ AZ', 'từ A đến Z', 'mất gạch nối')
replace_text('q_10_692', 'endnotes', 'endnodes', 'sai chính tả')
replace_text('q_10_822', 'A + "B" trả về', '"A" + "B" trả về', 'mất dấu nháy (A là biến chưa khai báo)')
for qid in ['q_10_1513', 'q_10_1520', 'q_10_1532']:
    replace_text(qid, 'ax2+bx+c=0', 'ax² + bx + c = 0', 'mất số mũ')
rewrite('q_10_1513', q('q_10_1513')['question'], ['b² − 4ac', 'b² + 4ac', 'c² − 4ab', 'a² − 4bc'], 'A', 'mất số mũ trong công thức')
replace_text('q_12_3201', 'trong thẻ .', 'trong thẻ <img>.', 'mất thẻ HTML <img>')
replace_text('q_12_3203', 'trong thẻ .', 'trong thẻ <img>.', 'mất thẻ HTML <img>')

# =============================================================================
# 6. CÂU ĐÚNG/SAI NỘI DUNG CHƯA CHUẨN
# =============================================================================
rewrite('q_10_1082', 'Đánh giá tính Đúng/Sai của các lệnh khởi tạo danh sách sau trong Python:', [
    'Lệnh A = [] khởi tạo một danh sách rỗng hợp lệ.',
    "Lệnh B = [1, 'hai', 3.0] khởi tạo danh sách hợp lệ dù các phần tử khác kiểu dữ liệu.",
    'Lệnh C = list(1, 2, 3) khởi tạo hợp lệ danh sách [1, 2, 3].',
    'Lệnh D = [1; 2; 3] khởi tạo hợp lệ danh sách [1, 2, 3].'], 'Đ,Đ,S,S', 'mệnh đề chỉ là đoạn code -> câu hoàn chỉnh')
replace_text('q_10_1134', 'với mảng X = [7, 8, 9]:', 'với danh sách X = [7, 8, 9] (mỗi lệnh thực hiện độc lập trên X ban đầu):', 'làm rõ các lệnh độc lập')
set_option('q_10_1283', 0, 'Khi gọi một hàm không có tham số mặc định, số lượng đối số truyền vào phải khớp với số lượng tham số khai báo.',
           'số lượng đối số truyền vào phải khớp', 'mâu thuẫn với tham số mặc định')
set_option('q_10_1283', 2, 'Hai tham số trong cùng một hàm có thể đặt trùng tên nhau mà không bị lỗi.',
           'trùng lặp với tên của chính hàm', 'mệnh đề cũ thực tế ĐÚNG trong Python (def f(f) hợp lệ)')
replace_text('q_10_1332', 'Cho hàm def nhan(a, b=2):.', 'Cho hàm def nhan(a, b=2): return a * b.', 'thiếu thân hàm nên không tính được')
set_option('q_12_2952', 3, 'Phần chân trang web bắt buộc phải viết bằng JavaScript, không thể chỉ dùng HTML và CSS.',
           'JavaScript không cần thiết', 'mệnh đề cũ thực tế ĐÚNG (HTML+CSS là đủ)')
set_option('q_12_3085', 1, 'Dữ liệu biểu mẫu chỉ có thể được xử lý bằng JavaScript, không thể gửi trực tiếp tới máy chủ.',
           'JavaScript không cần thiết', 'mệnh đề cũ thực tế ĐÚNG')
for qid in ['q_12_3018', 'q_12_3019', 'q_12_3020']:
    set_option(qid, 3, 'Thanh điều hướng nên được đặt ở vị trí nhất quán trên các trang để người dùng dễ định hướng.',
               'không cần thiết phải xuất hiện', 'mệnh đề gây tranh cãi -> mệnh đề rõ ràng')
rewrite('q_12_3020', 'Khi xây dựng hệ thống liên kết và thanh điều hướng cho trang web, các phát biểu sau đây là đúng hay sai:', [
    'Thuộc tính href của thẻ <a> xác định địa chỉ đích của liên kết.',
    'Liên kết chỉ có thể dẫn tới một trang web khác, không thể dẫn tới một vị trí trong cùng trang.',
    'Thuộc tính target="_blank" giúp mở liên kết trong một thẻ (tab) mới của trình duyệt.',
    'Thanh điều hướng nên được đặt ở vị trí nhất quán trên các trang để người dùng dễ định hướng.'], 'Đ,S,Đ,Đ', 'trùng gần như hoàn toàn với q_12_3018/3019')
set_option('q_12_3087', 3, 'Biểu mẫu thường gồm các trường nhập liệu và nút gửi dữ liệu.', 'ít nhất một trường nhập liệu', 'làm rõ mệnh đề')
set_option('q_12_3151', 0, 'Công việc của dự án nên được phân công cụ thể cho từng thành viên trong nhóm.', 'có thể gồm 5 người', 'mệnh đề học thuộc theo sách')
set_field('q_12_3151', 'answer', 'Đ,Đ,S,Đ', 'S,Đ,S,Đ', 'đáp án theo mệnh đề mới')
set_field('q_12_3152', 'question', 'Đánh giá các phát biểu sau khi xây dựng trang web trên Google Sites:', 'Khi xây dựng trang web trên Google Sites (Nhiệm vụ 3).', 'bỏ tham chiếu "Nhiệm vụ 3"')
set_field('q_12_3153', 'question', 'Đánh giá các phát biểu về các bước chuẩn bị khi làm website:', 'Phân tích các bước chuẩn bị (Nhiệm vụ 2) khi làm website.', 'bỏ tham chiếu "Nhiệm vụ 2"')
set_field('q_12_3200', 'question', 'Đánh giá tính đúng/sai của các phát biểu sau về HTML và CSS:', 'Cho các phát biểu sau đây dựa trên bài học về cấu trúc HTML và CSS:', 'bỏ tham chiếu bài học')
for qid in ['q_12_3201', 'q_12_3202', 'q_12_3203']:
    set_field(qid, 'question', 'Đánh giá tính đúng/sai của các phát biểu sau về HTML và CSS:', 'Dựa trên bài học về HTML và CSS:', 'bỏ tham chiếu bài học')

# =============================================================================
# 7. CÂU HỎI VỀ CẤU TRÚC BÀI GIẢNG / VIDEO (không kiểm tra kiến thức) -> thay câu kiến thức cùng bài, cùng mức
# =============================================================================
rewrite('q_10_153', 'Số 19 trong hệ thập phân khi chuyển sang hệ nhị phân có kết quả là gì?',
        ['10011', '10101', '11001', '10111'], 'A', 'thay câu hỏi về phần mở đầu bài học')
rewrite('q_10_154', 'Hệ đếm nhị phân sử dụng những chữ số nào để biểu diễn số?',
        ['Chỉ hai chữ số 0 và 1.', 'Các chữ số từ 0 đến 9.', 'Các chữ số từ 0 đến 7.', 'Các chữ số từ 0 đến 9 và chữ cái từ A đến F.'], 'A', 'thay câu hỏi "bài học có bao nhiêu nội dung"')
rewrite('q_10_1255', 'Hàm nào sau đây là hàm thiết kế sẵn (built-in) của Python?',
        ['len()', 'tinh_tong()', 'hien_thi()', 'chao_mung()'], 'A', 'thay câu hỏi "vị trí thứ mấy trong menu bài học"')
rewrite('q_10_1256', 'Từ khóa nào dùng để kết thúc hàm và trả kết quả về nơi gọi hàm?',
        ['return', 'print', 'def', 'break'], 'A', 'thay câu hỏi "menu bài học có bao nhiêu mục"')
rewrite('q_10_1257', 'Cho hàm def binh_phuong(x): return x * x. Lệnh print(binh_phuong(3) + 1) in ra kết quả nào?',
        ['10', '9', '7', '16'], 'A', 'thay câu hỏi "mục thuộc phần thứ mấy của bài học"')
rewrite('q_10_1258', "Hàm kiem_tra(n) trả về 'Chẵn' nếu n % 2 == 0, ngược lại trả về 'Lẻ'. Lệnh print(kiem_tra(7), kiem_tra(10)) in ra kết quả nào?",
        ['Lẻ Chẵn', 'Chẵn Lẻ', 'Lẻ Lẻ', 'Chẵn Chẵn'], 'A', 'thay câu hỏi "bước nào không có trong menu bài học"')
rewrite('q_10_1502', 'Số nguyên n > 1 được gọi là số nguyên tố khi nào?',
        ['Khi n chỉ có đúng hai ước là 1 và chính nó.', 'Khi n là số lẻ.', 'Khi n không chia hết cho 2.', 'Khi n có nhiều hơn hai ước.'], 'A', 'thay câu hỏi "mục tiêu của Nhiệm vụ 1"')
rewrite('q_12_1796', 'Khi ứng dụng AI vào đời sống, điều nào cần được ưu tiên để AI phục vụ con người một cách an toàn?',
        ['Bảo đảm tính minh bạch, an toàn dữ liệu và tuân thủ đạo đức, pháp luật.', 'Để AI tự đưa ra mọi quyết định thay con người.',
         'Thu thập càng nhiều dữ liệu cá nhân càng tốt mà không cần xin phép.', 'Chỉ quan tâm tới lợi nhuận thu được từ AI.'], 'A', 'thay câu hỏi "thông điệp video gửi gắm"')
rewrite('q_12_1976', 'Hành vi nào sau đây thể hiện ứng xử văn minh trên không gian mạng?',
        ['Tôn trọng ý kiến khác biệt, dùng ngôn từ lịch sự khi bình luận.', 'Chia sẻ ngay tin chưa kiểm chứng để mọi người cùng biết.',
         'Dùng tài khoản ảo để công kích người khác.', 'Đăng ảnh của người khác khi chưa được phép.'], 'A', 'thay câu hỏi "video ví von bằng hình ảnh nào"')
rewrite('q_12_2320', 'Trong xây dựng trang web, HTML đảm nhận vai trò chính nào?',
        ['Tạo cấu trúc và nội dung cho trang web.', 'Định dạng màu sắc, phông chữ cho trang web.', 'Lưu trữ cơ sở dữ liệu của trang web.', 'Tăng tốc độ đường truyền Internet.'], 'A', 'thay câu hỏi "video ví HTML như nhân vật nào"')
rewrite('q_12_2339', 'Vì sao nên đặt phần định dạng vào tệp CSS riêng thay vì viết thuộc tính style trong từng thẻ HTML?',
        ['Một tệp CSS dùng chung cho nhiều trang, sửa giao diện ở một chỗ là cập nhật toàn bộ website.', 'Vì trình duyệt không đọc được thuộc tính style.',
         'Để trang web không cần dùng HTML nữa.', 'Vì tệp CSS riêng làm tăng dung lượng trang web.'], 'A', 'thay câu hỏi "theo video CSS còn để làm gì"')
rewrite('q_12_2373', 'Thuộc tính CSS nào dùng để thay đổi phông chữ của văn bản?',
        ['font-family', 'text-align', 'color', 'line-height'], 'A', 'thay câu hỏi "hình ảnh đầu video nhằm mục đích gì"')
rewrite('q_12_2600', 'Trong một trang web, thành phần nào đảm nhận việc định dạng giao diện (màu sắc, bố cục, phông chữ)?',
        ['CSS', 'HTML', 'Trình duyệt web', 'Máy chủ web'], 'A', 'thay câu hỏi "video ví von HTML là gì"')
rewrite('q_12_2700', 'Công việc nào sau đây thuộc nhóm nghề quản trị trong ngành Công nghệ thông tin?',
        ['Quản trị mạng và hệ thống máy tính của doanh nghiệp.', 'Thiết kế trang phục thời trang.', 'Lắp ráp ô tô trong nhà máy.', 'Biên tập tin tức truyền hình.'], 'A', 'thay câu hỏi "xu hướng nào không được nhắc trong video"')
rewrite('q_12_2704', 'Tham gia hội thảo hướng nghiệp về ngành Công nghệ thông tin giúp học sinh điều gì?',
        ['Hiểu rõ đặc điểm, yêu cầu và cơ hội việc làm của các nghề trong ngành.', 'Được cấp chứng chỉ hành nghề lập trình viên.',
         'Không cần học thêm kiến thức tin học.', 'Chắc chắn trúng tuyển vào ngành học mong muốn.'], 'A', 'thay câu hỏi "nội dung nằm trong sách giáo khoa nào"')
rewrite('q_12_2708', "Phương pháp 'học qua dự án' (học qua hành động) mang lại lợi ích chính nào cho học sinh?",
        ['Rèn luyện kỹ năng thực hành và giải quyết vấn đề thực tế.', 'Giảm hoàn toàn thời gian học lý thuyết.', 'Không cần làm việc nhóm.', 'Chỉ cần học thuộc lòng kiến thức.'], 'A', 'thay câu hỏi "phương pháp được giới thiệu trong bài"')
rewrite('q_12_2847', 'Vì sao cần lập kế hoạch (mục tiêu, đối tượng, cấu trúc, tư liệu) trước khi xây dựng trang web?',
        ['Giúp quá trình xây dựng có định hướng, tránh phải làm lại và tiết kiệm thời gian.', 'Vì không có kế hoạch thì không đăng ký được tên miền.',
         'Để trang web chắc chắn có nhiều lượt truy cập.', 'Vì công cụ tạo web bắt buộc phải nhập kế hoạch trước.'], 'A', 'thay câu hỏi "thông điệp video gửi gắm"')
rewrite('q_12_2885', 'Thẻ HTML5 nào thường dùng để bao phần đầu trang (chứa logo, tên website, thanh điều hướng)?',
        ['<header>', '<footer>', '<aside>', '<section>'], 'A', 'thay câu hỏi trùng "video ví Header là gì"')
rewrite('q_12_2455', 'Bộ chọn CSS h1 + p có tác dụng gì?',
        ['Chọn thẻ <p> đứng ngay sau thẻ <h1> (cùng cấp).', 'Chọn mọi thẻ <p> nằm bên trong thẻ <h1>.', 'Chọn đồng thời thẻ <h1> và mọi thẻ <p>.', 'Chọn thẻ <h1> đứng ngay sau thẻ <p>.'], 'A', 'câu hỏi mơ hồ "ứng dụng trong video"')
rewrite('q_12_2441', 'Thuộc tính CSS nào sau đây KHÔNG được phần tử con tự động kế thừa từ phần tử cha?',
        ['Màu đường viền (border-color).', 'Màu chữ (color).', 'Kiểu chữ (font-family).', 'Cỡ chữ (font-size).'], 'A', '2 phương án cùng đúng (border và background-color đều không kế thừa)')

# Viết lại lời dẫn: bỏ "trong video/theo video/được nhắc đến trong bài", giữ nguyên kiến thức & phương án
REWORD = {
    'q_10_1648': 'Kết quả mong đợi cuối cùng của một sản phẩm thiết kế đồ hoạ là gì?',
    'q_12_1704': 'Đâu là một đặc trưng cơ bản của trí tuệ nhân tạo (AI)?',
    'q_12_1705': 'Hệ chuyên gia MYCIN có chức năng chính là gì?',
    'q_12_1707': 'Robot Asimo của hãng Honda nổi tiếng với khả năng đặc biệt nào?',
    'q_12_1734': 'Mục tiêu cốt lõi của trí tuệ nhân tạo (AI) là gì?',
    'q_12_1736': 'Theo định nghĩa về trí tuệ nhân tạo, yếu tố nào sau đây KHÔNG phải là đặc điểm của một hệ thống AI?',
    'q_12_1750': 'Phần mềm IBM Watson for Oncology là ví dụ cho ứng dụng AI trong lĩnh vực nào?',
    'q_12_1752': 'Đâu là một ứng dụng của AI trong lĩnh vực Tài chính - Ngân hàng?',
    'q_12_1787': 'Một lập trình viên đang gặp khó khăn với đoạn mã lỗi. Anh ta có thể dùng ChatGPT để hỗ trợ tác vụ nào sau đây?',
    'q_12_1790': '"Áp lực thất nghiệp" khi ứng dụng AI là hệ quả chủ yếu của yếu tố nào?',
    'q_12_1853': 'Sự khác biệt chính giữa địa chỉ IP và địa chỉ MAC là gì?',
    'q_12_1876': 'Giao thức mạng được định nghĩa là gì?',
    'q_12_1977': '"Không gian mạng" bao gồm những phạm vi nào?',
    'q_12_1983': 'Đâu là một nghịch lý (mặt trái) của thế giới ảo trên không gian mạng?',
    'q_12_2029': 'Vì sao HTML thường được ví như "bộ khung xương" của một ngôi nhà?',
    'q_12_2091': 'Khi xây dựng trang web, nên tuân theo nguyên tắc nào?',
    'q_12_2136': 'Khi nào nên ưu tiên sử dụng bảng (table) trong trang web?',
    'q_12_2298': 'Mối quan hệ giữa HTML và CSS được mô tả như thế nào?',
    'q_12_2316': 'Ý tưởng cốt lõi khi sử dụng CSS trong thiết kế web là gì?',
    'q_12_2508': 'Theo cách tính điểm trọng số thường dùng khi xác định độ ưu tiên của bộ chọn CSS, bộ chọn ID có trọng số bao nhiêu?',
    'q_12_2706': 'Đâu là ví dụ cụ thể về ứng dụng công nghệ thông tin trong ngành Y tế?',
    'q_12_2707': 'Trước một tương lai nhiều biến động, thách thức lớn nhất của phương pháp giáo dục truyền thống "thầy đọc trò chép" là gì?',
    'q_12_2716': 'Khi thực hiện các dự án học tập trải nghiệm, giá trị lớn nhất học sinh nhận được thường là gì?',
    'q_12_2756': 'Ứng dụng nào sau đây là ví dụ về phần mềm quản lý thiết bị nhà thông minh?',
    'q_12_2796': 'Ngoài chức năng xem giờ, đồng hồ thông minh còn có vai trò nổi bật nào?',
    'q_12_2833': 'Phần đầu trang (Header) của một website thường có vai trò tương tự bộ phận nào của một cuốn sách?',
    'q_12_2840': 'Công cụ tạo trang web miễn phí nào của Google cho phép xây dựng website không cần viết mã, phù hợp cho người mới bắt đầu?',
    'q_12_3095': '"Sự nhất quán" trong thiết kế web (màu sắc, phông chữ) có tác dụng gì đối với người dùng?',
    'q_12_3144': 'Khi tạo menu ngang phía trên cùng gồm "Trang chủ", "Tin tức", "Giới thiệu" trên Google Sites, bạn đang thực hiện công việc gì?',
}
for qid, text in REWORD.items():
    if q(qid)['question'] != text:
        q(qid)['question'] = text
        log.append(f'{qid}: viết lại lời dẫn, bỏ tham chiếu video/bài học')

# =============================================================================
# 8. CHUẨN HÓA TÊN BÀI KHỐI 12 (một bài đang bị tách làm 2 trong bộ lọc)
# =============================================================================
LESSON_FIX = {
    'Bài 11. Chèn tệp đa phương tiên và khung nội tuyến vào trang web': 'Bài 11. Chèn tệp đa phương tiện và khung nội tuyến vào trang web',
    'Bài 21 Hội thảo hướng nghiệp': 'Bài 21. Hội thảo hướng nghiệp',
    'Bài 21: Hội thảo hướng nghiệp': 'Bài 21. Hội thảo hướng nghiệp',
    'Bài 25 Xây dựng phần thân và chân trang web': 'Bài 25. Xây dựng phần thân và chân trang web',
    'Bài 26: Liên kết và thanh điều hướng.': 'Bài 26. Liên kết và thanh điều hướng',
    'Bài 27: Biểu mẫu trên trang web.': 'Bài 27. Biểu mẫu trên trang web',
    'Bài 28: Thực hành tổng hợp': 'Bài 28. Thực hành tổng hợp',
}
n_lesson = 0
for item in data['12']:
    if item['lesson'] in LESSON_FIX:
        item['lesson'] = LESSON_FIX[item['lesson']]
        n_lesson += 1
if n_lesson:
    log.append(f'Khối 12: chuẩn hóa tên bài cho {n_lesson} câu')

# =============================================================================
# Ghi dữ liệu + tính lại thống kê manifest
# =============================================================================
for g in data:
    with open(f'{ROOT}/grade_{g}.json', 'w', encoding='utf-8', newline='\n') as f:
        f.write(json.dumps(data[g], ensure_ascii=False, indent=2) + '\n')

manifest = json.load(open(f'{ROOT}/manifest.json', encoding='utf-8'), object_pairs_hook=OrderedDict)
total = 0
for g, items in data.items():
    gm = manifest['grades'][g]
    levels = OrderedDict()
    topics = OrderedDict()
    for it in items:
        lv = it['level']
        levels[lv] = levels.get(lv, 0) + 1
        t = topics.setdefault(it['topic'], OrderedDict(name=it['topic'], total=0, lessons=OrderedDict()))
        t['total'] += 1
        ls = t['lessons'].setdefault(it['lesson'], OrderedDict(name=it['lesson'], total=0, levels=OrderedDict()))
        ls['total'] += 1
        ls['levels'][lv] = ls['levels'].get(lv, 0) + 1
    gm['total'] = len(items)
    gm['levels'] = OrderedDict(sorted(levels.items(), key=lambda kv: ('1234DSTLN'.find(kv[0][0]), kv[0])))
    gm['topics'] = topics
    total += len(items)
manifest['total_questions'] = total
with open(f'{ROOT}/manifest.json', 'w', encoding='utf-8', newline='\n') as f:
    f.write(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')

print(f'{len(log)} thay đổi:')
for line in log:
    print('  -', line)
