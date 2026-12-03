"""
scripts/fix-independent-questions.py — Loại bỏ / làm sạch các câu hỏi không phù hợp
làm câu hỏi độc lập (phụ thuộc "đầu bài", mục tiêu bài học, nhiệm vụ SGK, video/demo...).

1. data/emasi_hk1_exams.json:
   - Thay thế 4 câu hỏi phụ thuộc ngữ cảnh bài học/sơ đồ (trong đó có emasi_10_de2_q4
     "Số 19 trong hệ thập phân được đặt ra ở phần đầu bài học về hệ nhị phân để làm gì?")
     bằng câu hỏi độc lập chuẩn kiến thức cùng bài học & mức độ, giữ đủ 28 câu/đề.
   - Làm sạch cách diễn đạt tham chiếu bài học ở các câu còn lại để hoàn toàn độc lập.

2. data/grade_10.json & data/grade_12.json:
   - Xóa hẳn các câu không gắn video (video_stop == null) mà chỉ hỏi về bài học/nhiệm vụ SGK
     hoặc tham chiếu video/dự án minh họa.
   - Làm rõ ngữ cảnh độc lập cho các câu kiến thức tốt nhưng thiếu mệnh đề/đề bài đầy đủ.
   - Gắn `"video_only": true` cho các câu kiểm tra mốc video (video_stop != null) chỉ có ý nghĩa
     khi học sinh đang xem video tương tác, để chế độ Thi/Luyện tập/Đấu trường loại ra.

3. Cập nhật lại data/manifest.json (số câu độc lập theo khối/chủ đề/bài/mức độ, giữ nguyên interactive_videos).

Chạy:
    python scripts/fix-independent-questions.py
    python scripts/build-answer-store.py
"""
import json
import sys

# =============================================================================
# 1. CẬP NHẬT data/emasi_hk1_exams.json
# =============================================================================
emasi_path = 'data/emasi_hk1_exams.json'
emasi = json.load(open(emasi_path, encoding='utf-8'))
emasi_by_id = {q['id']: q for ex in emasi['exams'] for q in ex['questions']}
log = []


def check_old(obj, field, expected, qid):
    if obj[field] != expected:
        sys.exit(f'{qid}.{field} khác dự kiến:\n  hiện tại: {obj[field]!r}\n  dự kiến : {expected!r}')


# --- 4 câu thay thế hoàn toàn trong EMASI ---
replacements = [
    (
        'emasi_10_de2_q4',
        'Số 19 trong hệ thập phân được đặt ra ở phần đầu bài học về hệ nhị phân để làm gì?',
        {
            'question': 'Khi sử dụng 1 byte (8 bit) để biểu diễn số nguyên có dấu theo phương pháp Dấu và Độ lớn, bit dấu ở ngoài cùng bên trái có giá trị bằng 1 biểu thị điều gì?',
            'options': [
                'Số đang biểu diễn là một số âm.',
                'Số đang biểu diễn là một số dương.',
                'Số đang biểu diễn có giá trị bằng 0.',
                'Số đang biểu diễn là một số thập phân.'
            ],
            'answer': 'A',
            'explanation': 'Trong phương pháp Dấu và Độ lớn, bit ngoài cùng bên trái là bit dấu: 0 biểu thị số dương, 1 biểu thị số âm; 7 bit còn lại biểu diễn độ lớn.'
        }
    ),
    (
        'emasi_10_de4_q2',
        'Theo sơ đồ phân loại, dữ liệu trong máy tính được chia thành những nhóm cơ bản nào?',
        {
            'question': 'Bộ mã chuẩn quốc tế nào hiện nay được sử dụng phổ biến nhất để mã hóa văn bản của hầu hết các ngôn ngữ trên thế giới, bao gồm tiếng Việt có dấu?',
            'options': [
                'Unicode.',
                'ASCII 7 bit.',
                'Mã Morse.',
                'EBCDIC.'
            ],
            'answer': 'A',
            'explanation': 'Unicode là bộ mã chuẩn quốc tế thống nhất có khả năng biểu diễn hầu hết các bộ chữ cái trên thế giới, bao gồm đầy đủ chữ tiếng Việt có dấu.'
        }
    ),
    (
        'emasi_12_de1_q14',
        'Phương pháp học tập chủ đạo được giới thiệu trong bài học Hội thảo hướng nghiệp có tên là gì?',
        {
            'question': 'Trong lĩnh vực Y tế hiện đại, vai trò của Công nghệ thông tin được thể hiện rõ nhất qua ứng dụng nào sau đây?',
            'options': [
                'Hồ sơ bệnh án điện tử và thiết bị chẩn đoán hình ảnh số',
                'Phần mềm thiết kế đồ họa 3D cho kiến trúc xây dựng',
                'Hệ thống quản lý kho hàng tự động trong siêu thị',
                'Ứng dụng chỉnh sửa video giải trí trên mạng xã hội'
            ],
            'answer': 'A',
            'explanation': 'Công nghệ thông tin hỗ trợ ngành Y tế quản lí hồ sơ bệnh án điện tử, lưu trữ và phân tích ảnh chụp X-quang, MRI, CT chính xác.'
        }
    ),
    (
        'emasi_12_de4_q13',
        'Mục tiêu chính về kiến thức của bài học "Hội thảo hướng nghiệp" là gì?',
        {
            'question': 'Trong lĩnh vực Sản xuất công nghiệp hiện đại, Công nghệ thông tin đóng góp quan trọng nhất thông qua công nghệ nào?',
            'options': [
                'Internet vạn vật (IoT) và phân tích dữ liệu lớn',
                'Phần mềm soạn thảo văn bản và trình chiếu',
                'Ứng dụng nhắn tin và gọi video trực tuyến',
                'Trình duyệt web và trò chơi điện tử'
            ],
            'answer': 'A',
            'explanation': 'Dây chuyền sản xuất thông minh kết hợp cảm biến IoT và phân tích dữ liệu giúp giám sát, tự động hóa và tối ưu chất lượng sản phẩm.'
        }
    ),
]

for qid, old_q, new_fields in replacements:
    item = emasi_by_id.get(qid)
    if not item:
        sys.exit(f'Không tìm thấy {qid}')
    if item['question'] != new_fields['question']:
        check_old(item, 'question', old_q, qid)
        item.update(new_fields)
        log.append(f'EMASI thay thế {qid}')

# --- 5 câu làm sạch cụm từ tham chiếu bài học/ví dụ SGK trong EMASI ---
emasi_reword = [
    (
        'emasi_12_de1_q1',
        'Hệ chuyên gia MYCIN được nhắc đến trong bài học có chức năng chính là gì?',
        'Hệ chuyên gia MYCIN (ra đời thập niên 1970) được phát triển với chức năng chính là gì?'
    ),
    (
        'emasi_12_de2_q2',
        'Phần mềm IBM Watson for Oncology được nhắc đến trong bài là ví dụ cho ứng dụng AI trong lĩnh vực nào?',
        'Hệ thống trí tuệ nhân tạo IBM Watson for Oncology là ứng dụng tiêu biểu trong lĩnh vực nào?'
    ),
    (
        'emasi_12_de3_q6',
        'Quy định pháp luật nào được nhắc đến liên quan đến quy tắc ứng xử trên mạng xã hội?',
        'Văn bản nào của Bộ Thông tin và Truyền thông ban hành Bộ Quy tắc ứng xử trên mạng xã hội tại Việt Nam?'
    ),
    (
        'emasi_12_de3_q24',
        'Ở bước cuối của dự án Hội thảo hướng nghiệp, hoạt động "Đánh giá chéo" giữa các nhóm học sinh có ý nghĩa gì?',
        'Trong hoạt động thảo luận và thuyết trình hướng nghiệp, việc "Đánh giá chéo" giữa các nhóm học sinh có ý nghĩa chính là gì?'
    ),
    (
        'emasi_10_de2_q13',
        'Hình ảnh miếng dưa hấu trong thiết kế đồ hoạ vector thường được tạo ra bằng phương pháp nào?',
        'Để vẽ các hình minh họa đơn giản (như miếng dưa hấu, chiếc lá, biển báo) trong phần mềm đồ hoạ vectơ, người ta thường thực hiện bằng phương pháp nào?'
    ),
]

for qid, old_q, new_q in emasi_reword:
    item = emasi_by_id.get(qid)
    if not item:
        sys.exit(f'Không tìm thấy {qid}')
    if item['question'] != new_q:
        check_old(item, 'question', old_q, qid)
        item['question'] = new_q
        log.append(f'EMASI làm sạch lời dẫn {qid}')

with open(emasi_path, 'w', encoding='utf-8', newline='\n') as f:
    json.dump(emasi, f, ensure_ascii=False, indent=2)
    f.write('\n')

# =============================================================================
# 2. CẬP NHẬT data/grade_{10,11,12}.json
# =============================================================================
grades_data = {g: json.load(open(f'data/grade_{g}.json', encoding='utf-8')) for g in ('10', '11', '12')}
by_id = {q['id']: q for g in grades_data for q in grades_data[g]}

# 2a. Xóa các câu video_stop == null không tốt cho câu hỏi độc lập (chỉ hỏi bài học/nhiệm vụ SGK/video)
DELETE_IDS = {
    'q_12_2317',  # Tại sao video lại so sánh trang Wikipedia và trang chủ Apple? (không gắn video_stop)
    'q_12_2560',  # Mục tiêu chính của dự án trong Bài 18 là xây dựng sản phẩm gì?
    'q_12_2720',  # Mục tiêu chính về kiến thức của bài học "Hội thảo hướng nghiệp" là gì?
    'q_12_2721',  # Chủ đề gợi ý cho dự án hội thảo trong bài học là gì?
    'q_12_2728',  # Tại sao bài học lại yêu cầu học sinh tổ chức hội thảo thay vì chỉ nghe giảng?
    'q_12_2733',  # Kỹ năng "Giao tiếp" trong mục tiêu bài học được rèn luyện qua hoạt động nào?
    'q_12_2807',  # Dự án minh họa "Việt Nam – Vẻ đẹp tiềm ẩn" trong bài học có mục đích chính là gì?
    'q_12_2814',  # Mối liên hệ giữa Thanh điều hướng (Header) và Nội dung (Body) trong dự án "Việt Nam – Vẻ đẹp tiềm ẩn" là gì?
    'q_12_2820',  # Trong dự án "Việt Nam – Vẻ đẹp tiềm ẩn", nếu muốn thêm một mục về "Ẩm thực 3 miền"...
    'q_12_3110',  # Mục tiêu chính của Bài thực hành 28 là gì?
    'q_12_3111',  # Công cụ nào được sử dụng để xây dựng website trong bài học?
    'q_12_3116',  # Số lượng thành viên tối đa trong một nhóm để thực hiện Nhiệm vụ 1 là bao nhiêu?
    'q_12_3117',  # Chủ đề nào sau đây KHÔNG được đề xuất trong Nhiệm vụ 1?
    'q_12_3123',  # Mục đích của việc thiết lập thanh điều hướng trong Nhiệm vụ 3 là gì?
    'q_12_3128',  # Favicon được nhắc đến trong bước nào của quá trình thực hiện dự án?
    'q_12_3133',  # Nhóm học sinh 4 người muốn thực hiện chung một dự án website theo yêu cầu của bài học...
    'q_12_3134',  # Việc thêm liên kết tới một trang Wikipedia để giải thích thuật ngữ trong bài viết thuộc tiêu chí đánh giá nào?
    'q_12_3137',  # Khẳng định nào phản ánh đúng nhất vai trò của bài thực hành 28?
    'q_12_3141',  # Trong quá trình thiết kế, nếu trang web trông rời rạc... Nhiệm vụ 2?
    'q_12_3146',  # ...theo hướng dẫn của Bài 28 là gì?
}

for g in ('10', '11', '12'):
    before = len(grades_data[g])
    grades_data[g] = [q for q in grades_data[g] if q['id'] not in DELETE_IDS]
    removed = before - len(grades_data[g])
    if removed:
        log.append(f'grade_{g}: đã xóa {removed} câu phụ thuộc bài học/nhiệm vụ SGK')

# Refresh map sau khi xóa
by_id = {q['id']: q for g in grades_data for q in grades_data[g]}

# 2b. Sửa câu chữ các câu kiến thức tốt nhưng lời dẫn phụ thuộc ngữ cảnh
grade_reword = [
    (
        'q_10_1264',
        'Theo hướng dẫn tạo hàm, sau từ khóa khởi tạo và tên hàm, ta cần thêm kí tự nào?',
        'Khi định nghĩa hàm trong Python, sau từ khóa def và tên hàm, ta cần thêm kí tự nào?'
    ),
    (
        'q_10_1501',
        'Trong bài toán phân tích số nguyên tố, số nguyên n cần thoả mãn điều kiện gì để có thể phân tích thành tích các thừa số?',
        'Trong bài toán phân tích một số nguyên n ra tích các thừa số nguyên tố, số nguyên n cần thoả mãn điều kiện gì?'
    ),
    (
        'q_10_1514',
        'Theo sơ đồ logic giải phương trình, nếu các hệ số a=0, b=0 và c=0 thì kết luận nào sau đây là đúng?',
        'Khi giải và biện luận phương trình bậc hai ax² + bx + c = 0, nếu các hệ số a = 0, b = 0 và c = 0 thì kết luận nào sau đây là đúng?'
    ),
    (
        'q_10_1515',
        'Theo sơ đồ logic, phương trình được coi là phương trình bậc nhất khi nào?',
        'Trong bài toán giải và biện luận phương trình ax² + bx + c = 0, phương trình trở thành phương trình bậc nhất một ẩn khi nào?'
    ),
    (
        'q_10_1529',
        'Lệnh append() thường được sử dụng trong bài toán phân tích số nguyên tố để làm gì?',
        'Trong thuật toán phân tích một số nguyên ra thừa số nguyên tố bằng Python, phương thức append() thường được dùng để làm gì?'
    ),
    (
        'q_12_1781',
        'Trong lĩnh vực y tế, hệ thống AI nào được nhắc đến với khả năng hỗ trợ đưa ra phác đồ điều trị ung thư?',
        'Trong lĩnh vực y tế, hệ thống trí tuệ nhân tạo nào nổi bật với khả năng hỗ trợ đưa ra phác đồ điều trị ung thư?'
    ),
    (
        'q_12_1836',
        'Chức năng quan trọng nhất của Router (Bộ định tuyến) được nhắc đến là gì?',
        'Chức năng quan trọng nhất của thiết bị Router (Bộ định tuyến) trong mạng máy tính là gì?'
    ),
    (
        'q_12_1947',
        'Quy định pháp luật nào được nhắc đến liên quan đến quy tắc ứng xử trên mạng xã hội?',
        'Văn bản nào của Bộ Thông tin và Truyền thông ban hành Bộ Quy tắc ứng xử trên mạng xã hội tại Việt Nam?'
    ),
    (
        'q_12_1981',
        'Nhược điểm lớn nhất của giao tiếp trực tuyến được nhắc đến là gì?',
        'Nhược điểm lớn nhất của giao tiếp trực tuyến qua tin nhắn văn bản so với giao tiếp trực tiếp là gì?'
    ),
    (
        'q_12_2561',
        'Tệp nào đóng vai trò là trang chủ (trang chính) của website trong dự án này?',
        'Khi xây dựng một website tĩnh gồm nhiều trang HTML, tệp nào theo quy ước mặc định đóng vai trò là trang chủ?'
    ),
    (
        'q_12_2567',
        'Thẻ HTML nào thường được dùng kết hợp với class để tạo các khối bố cục trong bài thực hành?',
        'Thẻ HTML nào thường được dùng kết hợp với thuộc tính class để tạo các khối bố cục trên trang web?'
    ),
    (
        'q_12_3160',
        'Trong bài thực hành tổng hợp, công cụ nào được sử dụng để tạo ra một trang web tĩnh đơn giản?',
        'Công cụ nào sau đây thường được sử dụng để soạn thảo mã tạo một trang web tĩnh đơn giản?'
    ),
    (
        'q_12_3162',
        'Trong bài thực hành, hàm nào được sử dụng để hiển thị thông báo cho người dùng?',
        'Trong JavaScript, hàm nào được sử dụng để hiển thị hộp thoại thông báo cho người dùng?'
    ),
    (
        'q_12_3164',
        'Trong bài thực hành, thuộc tính nào được sử dụng để chỉ định địa chỉ URL của một liên kết?',
        'Trong thẻ <a> của HTML, thuộc tính nào được sử dụng để chỉ định địa chỉ URL của một liên kết?'
    ),
    (
        'q_12_3166',
        'Trong bài thực hành, thuộc tính nào được sử dụng để chỉ định màu nền của một thẻ div?',
        'Trong HTML/CSS, khai báo nào được sử dụng để chỉ định màu nền của một thẻ <div>?'
    ),
    (
        'q_12_3168',
        'Trong bài thực hành, thuộc tính nào được sử dụng để chỉ định đường dẫn đến file hình ảnh?',
        'Trong thẻ <img> của HTML, thuộc tính nào được sử dụng để chỉ định đường dẫn đến tệp hình ảnh?'
    ),
    (
        'q_12_3174',
        'Trong bài thực hành về HTML, bạn cần tạo một liên kết đến trang web khác. Thuộc tính nào được sử dụng để chỉ định địa chỉ URL của trang web?',
        'Trong HTML, khi bạn cần tạo một liên kết đến trang web khác, thuộc tính nào được sử dụng để chỉ định địa chỉ URL?'
    ),
]

for qid, old_q, new_q in grade_reword:
    item = by_id.get(qid)
    if not item:
        sys.exit(f'Không tìm thấy {qid}')
    if item['question'] != new_q:
        check_old(item, 'question', old_q, qid)
        item['question'] = new_q
        log.append(f'Làm sạch lời dẫn {qid}')

# 2c. Gắn video_only = True cho các câu kiểm tra mốc video phụ thuộc trực tiếp vào nội dung video/demo/trạm
VIDEO_ONLY_IDS = [
    'q_10_101',   # Theo sơ đồ phân loại, dữ liệu trong máy tính được chia thành những nhóm cơ bản nào? (vstop=117)
    'q_12_1746',  # Tại sao video ví von "AI giống như một học sinh"?
    'q_12_1786',  # Tại sao ChatGPT được video đánh giá là một "bước đột phá thực sự lớn"?
    'q_12_1833',  # Video ví von thiết bị WAP với hình ảnh nào...
    'q_12_1878',  # Video so sánh "Giao thức mạng" với hình ảnh đời sống nào...
    'q_12_1933',  # Video so sánh hoạt động của Router với công việc gì?
    'q_12_1980',  # Giao tiếp trên mạng được video ví như vật dụng gì?
    'q_12_1993',  # Câu hỏi cuối cùng video đặt ra để người xem tự vấn là gì?
    'q_12_2125',  # Sự khác biệt chính giữa thẻ <ul> và <ol> được ví von như thế nào?
    'q_12_2127',  # "Danh sách lồng nhau" được video so sánh với hình ảnh thực tế nào?
    'q_12_2137',  # Thông điệp "Chọn đúng công cụ cho đúng việc" ám chỉ điều gì?
    'q_12_2271',  # Tại sao video lại so sánh biểu mẫu web với "phiếu đăng ký bằng giấy"?
    'q_12_2456',  # Trong demo, thuộc tính nào tạo màu cho h1?
    'q_12_2457',  # Kết quả của việc kết hợp màu và bộ chọn?
    'q_12_2458',  # Kỹ thuật nào làm các đoạn p sau có màu xanh lá?
    'q_12_2459',  # Thông điệp cuối cùng của video là gì?
    'q_12_2511',  # Thông điệp "viết CSS chủ động" nghĩa là gì?
    'q_12_2592',  # Dự án thực hành tổng hợp bài 18 có chủ đề là gì?
    'q_12_2593',  # Tại sao video ví học cú pháp HTML/CSS là "sưu tập đồ nghề"?
    'q_12_2607',  # Giới hạn duy nhất cho các dự án tiếp theo là gì?
    'q_12_2641',  # Video so sánh việc "bảo trì định kỳ" với hành động nào?
    'q_12_2688',  # Video ví von hạ tầng CNTT với hình ảnh nào?
    'q_12_2709',  # Nhiệm vụ trọng tâm mà học sinh cần thực hiện trong dự án này là gì?
    'q_12_2710',  # Sắp xếp đúng thứ tự 3 giai đoạn của hành trình dự án được nhắc đến?
    'q_12_2712',  # Trong bước "Lập kế hoạch", yếu tố nào sau đây được video gợi ý cân nhắc về thời lượng hội thảo?
    'q_12_2715',  # Video đánh giá thế nào về việc học sinh sử dụng công cụ AI để tìm kiếm thông tin cho dự án?
    'q_12_2717',  # "Kiến tạo tri thức" trong bối cảnh video này có nghĩa là gì?
    'q_12_2719',  # Thông điệp cuối cùng của video về mối quan hệ giữa "thế giới thay đổi" và "cách học" là gì?
    'q_12_2799',  # Thông điệp cuối cùng của video về "tương lai kết nối" hàm ý điều gì?
    'q_12_2836',  # Ba bước cốt lõi trong kế hoạch xây dựng trang web được nhắc đến là gì?
    'q_12_2844',  # Dự án thực tế được lấy làm ví dụ minh họa trong bài ("Việt Nam: Vẻ đẹp tiềm ẩn") có chủ đề gì?
    'q_12_2845',  # Cấu trúc điều hướng của trang web ví dụ được phân chia dựa trên logic nào?
    'q_12_2846',  # Với chủ đề du lịch "Vẻ đẹp tiềm ẩn", phong cách mỹ thuật nào được chọn?
    'q_12_3097',  # ...Dựa vào 5 chìa khóa thành công, nguyên nhân cốt lõi nhất là gì?
    'q_12_3100',  # Bạn muốn làm một trang web về kỷ yếu lớp. Việc đầu tiên bạn cần làm theo hướng dẫn là gì?
    'q_12_3102',  # Tại trạm thứ 2 trong lộ trình chuẩn bị, nhiệm vụ của bạn là gì?
    'q_12_3105',  # Bỏ qua bước phân tích đối tượng người xem (Trạm 1) sẽ dẫn đến rủi ro nghiêm trọng nào nhất?
]

marked_vo = 0
for qid in VIDEO_ONLY_IDS:
    item = by_id.get(qid)
    if not item:
        sys.exit(f'Không tìm thấy {qid} để gắn video_only')
    if item.get('video_stop') is None:
        sys.exit(f'{qid} không có video_stop, không thể gắn video_only')
    if not item.get('video_only'):
        item['video_only'] = True
        marked_vo += 1
if marked_vo:
    log.append(f'Đã gắn video_only=true cho {marked_vo} câu phụ thuộc video')

for g in ('10', '11', '12'):
    with open(f'data/grade_{g}.json', 'w', encoding='utf-8', newline='\n') as f:
        json.dump(grades_data[g], f, ensure_ascii=False, indent=2)
        f.write('\n')

# =============================================================================
# 3. CẬP NHẬT data/manifest.json (tổng câu độc lập, giữ nguyên interactive_videos)
# =============================================================================
manifest_path = 'data/manifest.json'
manifest = json.load(open(manifest_path, encoding='utf-8'))
manifest['total_questions'] = 0

for g in ('10', '11', '12'):
    old_grade = manifest['grades'][g]
    preserved_iv = old_grade.get('interactive_videos', {})
    # Xây lại checkpoints từ toàn bộ câu (gồm video_only), giữ duration cũ
    for vid_key, vid_meta in preserved_iv.items():
        cps = sorted({
            int(q['video_stop'])
            for q in grades_data[g]
            if q.get('video') == vid_key and q.get('video_stop') is not None
        })
        vid_meta['checkpoints'] = cps

    new_grade = {
        'name': old_grade['name'],
        'total': 0,
        'levels': {},
        'topics': {},
        'interactive_videos': preserved_iv,
    }

    for q in grades_data[g]:
        if q.get('video_only'):
            continue
        lvl = str(q['level'])
        topic = q['topic']
        lesson = q['lesson']

        manifest['total_questions'] += 1
        new_grade['total'] += 1
        new_grade['levels'][lvl] = new_grade['levels'].get(lvl, 0) + 1

        if topic not in new_grade['topics']:
            new_grade['topics'][topic] = {'name': topic, 'total': 0, 'lessons': {}}
        t_obj = new_grade['topics'][topic]
        t_obj['total'] += 1

        if lesson not in t_obj['lessons']:
            t_obj['lessons'][lesson] = {'name': lesson, 'total': 0, 'levels': {}}
        l_obj = t_obj['lessons'][lesson]
        l_obj['total'] += 1
        l_obj['levels'][lvl] = l_obj['levels'].get(lvl, 0) + 1

    manifest['grades'][g] = new_grade

with open(manifest_path, 'w', encoding='utf-8', newline='\n') as f:
    json.dump(manifest, f, ensure_ascii=False, indent=2)
    f.write('\n')

print(f'Hoàn tất {len(log)} nhóm thay đổi:')
for line in log:
    print('  -', line)
print(f"Manifest mới: {manifest['total_questions']} câu độc lập "
      f"(K10={manifest['grades']['10']['total']}, "
      f"K11={manifest['grades']['11']['total']}, "
      f"K12={manifest['grades']['12']['total']})")
