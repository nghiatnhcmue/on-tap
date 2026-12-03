/**
 * test/audit-questions.test.js — Luật rà soát ngân hàng câu hỏi (scripts/audit-questions.mjs):
 * vẫn bắt lỗi thật, không báo nhầm các mẫu đã gặp ngày 30/11/2026, và kho đề hiện tại sạch lỗi "error".
 * Chạy: node test/audit-questions.test.js
 */
import assert from 'node:assert/strict';
import { auditQuestion, auditAll } from '../scripts/audit-questions.mjs';
import { filterIndependentQuestions } from '../js/core/question.js';

const mcq = (question, options, answer = 'A', extra = {}) => ({ id: 't', level: '2', question, options, answer, ...extra });
const codes = q => auditQuestion(q).map(i => i.code);
const has = (q, code) => codes(q).includes(code);

// --- 1. Phải bắt ---
assert.ok(has(mcq('Có bao nhiêu phát biểu đúng trong các phát biểu sau?', ['1', '2', '3', '4']), 'COUNT_QUESTION_NO_ITEMS'));
assert.ok(has(mcq('Có bao nhiêu phát biểu sau đây là sai?', ['1', '2', '3', '4']), 'COUNT_QUESTION_NO_ITEMS'));
assert.ok(!has(mcq('Cho các phát biểu: (1) A; (2) B; (3) C. Có bao nhiêu phát biểu đúng?', ['1', '2', '3', '0']), 'COUNT_QUESTION_NO_ITEMS'), 'đã liệt kê phát biểu');
assert.ok(has(mcq('Thiết bị nào là thiết bị vào?', ['Tất cả các đáp án trên', 'Bàn phím', 'Chuột', 'Máy quét']), 'ALL_OF_ABOVE_NOT_LAST'));
assert.ok(has(mcq('Thiết bị nào là thiết bị vào?', ['Bàn phím', 'Tất cả đều đúng', 'Chuột', 'Máy quét']), 'ALL_OF_ABOVE_NOT_LAST'));
assert.ok(has(mcq('Thiết bị nào là thiết bị vào?', ['Cả A, B và C', 'Bàn phím', 'Chuột', 'Máy quét']), 'ALL_OF_ABOVE_NOT_LAST'));
assert.ok(has(mcq('Kết quả là gì đây vậy?', ['Ã¡ lỗi font', 'b', 'c', 'd']), 'MOJIBAKE'));
assert.ok(has(mcq('Kết quả là gì đây vậy?', ['undefined', 'b', 'c', 'd']), 'MOJIBAKE'), 'cả phương án là "undefined"');
assert.ok(has(mcq('Kết quả là gì đây vậy?', ['A. Một', 'B. Hai', 'C. Ba', 'D. Bốn']), 'OPTION_HAS_LETTER_PREFIX'));
assert.ok(has(mcq('Kết quả là gì đây vậy?', ['1. Một', '2) Hai', 'Ba', 'Bốn']), 'OPTION_HAS_LETTER_PREFIX'));
assert.ok(has(mcq('Lệnh nào in ra chữ?', ['print("abc)', 'b', 'c', 'd']), 'UNBALANCED_QUOTES'));
assert.ok(has(mcq('Đáp án nào đúng nhất?', ['Đây là đáp án đúng', 'b', 'c', 'd']), 'OPTION_REVEALS_ANSWER'));
assert.ok(has(mcq('Tính $x^2 khi x = 2?', ['4', '2', '8', '0']), 'UNBALANCED_MATH'));
assert.ok(has(mcq('Trang chủ bị thay đổi liên tụBạn nên làm gì?', ['a', 'b', 'c', 'd']), 'TEXT_GLUED'));
assert.ok(has(mcq('Bảng HOC_SINH liên kết với bảng LOP_HOKhóa ngoại là gì?', ['a', 'b', 'c', 'd']), 'TEXT_GLUED'));
assert.ok(has(mcq('Muốn sao lưu vào USBước nào an toàn?', ['a', 'b', 'c', 'd']), 'TEXT_GLUED'));
assert.ok(has(mcq('Thiết bị nào thuộc nhóm thiết bị vào?', ['Cả phương án 1 và 3 đều đúng', 'b', 'c', 'd']), 'ALL_OF_ABOVE_NOT_LAST'));
assert.ok(has(mcq('Thẻ nào dùng để chèn ảnh?', ['(Lỗi AI bỏ trống)', '<a>', '<div>', '<p>']), 'PLACEHOLDER_TEXT'));
assert.ok(has(mcq('Liên kết được tạo bằng cách nào?', ['Sử dụng thẻ <a>', 'Sử dụng thẻ', 'Sử dụng thẻ <div>', 'Sử dụng thẻ <p>']), 'PLACEHOLDER_TEXT'));
assert.ok(has(mcq('Sau khi sử dụng lệnh  để hiển thị hình ảnh, cần gì?', ['a', 'b', 'c', 'd']), 'TEXT_GAP'));
assert.ok(has(mcq('Tên miền https://www.google.com/search?q=google.com là gì?', ['a', 'b', 'c', 'd']), 'AUTOLINK_ARTIFACT'));
assert.ok(has(mcq('Số 19 trong hệ thập phân được đặt ra ở phần đầu bài học về hệ nhị phân để làm gì?', ['a', 'b', 'c', 'd']), 'CONTEXT_DEPENDENT_QUESTION'));
assert.ok(has(mcq('Mục tiêu chính về kiến thức của bài học "Hội thảo hướng nghiệp" là gì?', ['a', 'b', 'c', 'd']), 'CONTEXT_DEPENDENT_QUESTION'));
assert.ok(!has(mcq('Thông điệp cuối cùng của video là gì?', ['a', 'b', 'c', 'd'], 'A', { video_only: true }), 'CONTEXT_DEPENDENT_QUESTION'));
assert.ok(!has(mcq('Để nhấn mạnh một chi tiết quan trọng trong video, bạn nên làm gì?', ['a', 'b', 'c', 'd']), 'CONTEXT_DEPENDENT_QUESTION'));
assert.deepEqual(filterIndependentQuestions([{ id: '1' }, { id: '2', video_only: true }]).map(q => q.id), ['1']);
assert.ok(!has(mcq('Bảng 2 hàng cần bao nhiêu cặp thẻ <tr>?', ['4 cặp thẻ', '1 cặp thẻ', '5 cặp thẻ', '2 cặp thẻ'], 'D'), 'PLACEHOLDER_TEXT'));
console.log('  ✔ vẫn bắt lỗi thật');

// --- 2. Không báo nhầm (mẫu thật trong kho đề 30/11/2026) ---
assert.ok(!has(mcq('Có bao nhiêu loại lỗi cơ bản trong lập trình Python?', ['3 loại.', '5 loại.', '2 loại.', '4 loại.']), 'COUNT_QUESTION_NO_ITEMS'));
assert.ok(!has(mcq('Sơ đồ xử lý thông tin của máy tính gồm bao nhiêu bước cơ bản?', ['3 bước', '5 bước', '2 bước', '4 bước']), 'COUNT_QUESTION_NO_ITEMS'));
assert.ok(!has(mcq('Khi áp dụng CSS cho thẻ <h1>, điều gì xảy ra?', ['Tất cả các thẻ <h1> đều thay đổi', 'Chỉ thẻ đầu', 'Chỉ thẻ cuối', 'Không thẻ nào']), 'ALL_OF_ABOVE_NOT_LAST'));
assert.ok(!has(mcq('INNER JOIN trả về gì?', ['Các bản ghi khớp', 'Tất cả bản ghi của bảng bên trái', 'Tất cả bản ghi của bảng bên phải', 'Bản ghi không khớp']), 'ALL_OF_ABOVE_NOT_LAST'));
assert.ok(!has(mcq("Lỗi 'Cannot read properties of undefined (reading 'style')' do đâu?", ['Phần tử trả về undefined', 'b', 'c', 'd']), 'MOJIBAKE'));
assert.ok(!has(mcq('Cuối dòng while cần dấu gì?', ['Dấu chấm phẩy (;).', 'Dấu ngoặc kép (").', 'Dấu hai chấm (:).', 'Dấu chấm hỏi (?).']), 'UNBALANCED_QUOTES'));
assert.ok(!has(mcq('Tốc độ khung hình chuẩn?', ['10 - 15 fps', '100 - 200 fps', '24 - 30 fps', '1 - 5 fps'], 'C'), 'OPTION_HAS_LETTER_PREFIX'));
assert.ok(!has(mcq('Kết quả của "1 OR 0" là gì?', ['2 (Không hợp lệ).', '0 (Sai).', '1 (Đúng).', 'null (Trống).'], 'C'), 'OPTION_REVEALS_ANSWER'));
assert.ok(!has(mcq("Lỗi 'Uncaught ReferenceError: $ is not defined' do đâu?", ['Chưa nạp jQuery', 'b', 'c', 'd']), 'UNBALANCED_MATH'));
assert.ok(!has(mcq('Tính $x^2$ khi x = 2?', ['4', '2', '8', '0']), 'UNBALANCED_MATH'));
assert.ok(!has(mcq('Ứng dụng PowerPoint, YouTube, iPhone, macOS và LibreOffice là gì?', ['a', 'b', 'c', 'd']), 'TEXT_GLUED'));
assert.ok(!has(mcq('Hệ quản trị CSDL MySQL dùng ngôn ngữ nào? Thông tư 09/2021/TT-BGDĐT', ['a', 'b', 'c', 'd']), 'TEXT_GLUED'));
console.log('  ✔ không báo nhầm các mẫu hợp lệ');

// --- 3. Kho đề hiện tại: không còn lỗi mức "error" ---
const errors = auditAll().filter(r => r.issues.some(i => i.severity === 'error'));
assert.deepEqual(errors.map(r => `${r.id}: ${r.issues.map(i => i.code).join(',')}`), []);
console.log('  ✔ ngân hàng câu hỏi không còn lỗi mức "error"');

console.log('\n🎉 audit-questions.test.js: PASS');
process.exit(0);
