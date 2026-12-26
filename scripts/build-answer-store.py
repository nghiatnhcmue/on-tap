"""
scripts/build-answer-store.py — Tạo kho đáp án cho Worker chấm điểm phía máy chủ
(worker/data/answer_store.json + answer_store.js) từ data/grade_{10,11,12}.json
và data/emasi_hk1_exams.json; kèm bảng đếm số câu theo khối/chủ đề/bài
(worker/data/bank_counts.js) để máy chủ biết đề ngẫu nhiên phải có bao nhiêu câu.

PHẢI chạy lại sau mỗi lần sửa ngân hàng câu hỏi, nếu không Worker vẫn chấm theo đáp án cũ.
    python scripts/build-answer-store.py
"""
import json
import os

store = {}
counts = {}
for g in ('10', '11', '12'):
    grade = counts[g] = {'total': 0, 'topics': {}}
    for q in json.load(open(f'data/grade_{g}.json', encoding='utf-8')):
        store[q['id']] = {'level': q['level'], 'answer': q['answer'], 'options': q['options']}
        if q.get('video_only'):
            continue  # câu chỉ dùng trong video, không vào đề thi (filterIndependentQuestions)
        topic = grade['topics'].setdefault(q['topic'], {'total': 0, 'lessons': {}})
        grade['total'] += 1
        topic['total'] += 1
        topic['lessons'][q['lesson']] = topic['lessons'].get(q['lesson'], 0) + 1

emasi_path = 'data/emasi_hk1_exams.json'
if os.path.exists(emasi_path):
    emasi_data = json.load(open(emasi_path, encoding='utf-8'))
    for exam in emasi_data.get('exams', []):
        for q in exam.get('questions', []):
            store[q['id']] = {'level': q['level'], 'answer': q['answer'], 'options': q['options']}

compact = json.dumps(store, ensure_ascii=False, separators=(', ', ': '))
with open('worker/data/answer_store.json', 'w', encoding='utf-8', newline='\n') as f:
    f.write(compact)
with open('worker/data/answer_store.js', 'w', encoding='utf-8', newline='\n') as f:
    f.write(f'export const answerStore = {compact};\n')
print(f'answer_store: {len(store)} câu')

with open('worker/data/bank_counts.js', 'w', encoding='utf-8', newline='\n') as f:
    f.write(f'export const bankCounts = {json.dumps(counts, ensure_ascii=False, separators=(", ", ": "))};\n')
print('bank_counts:', ', '.join(f"khối {g}: {c['total']} câu" for g, c in counts.items()))
