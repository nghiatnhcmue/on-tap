"""
scripts/build-answer-store.py — Tạo kho đáp án cho Worker chấm điểm phía máy chủ
(worker/data/answer_store.json + answer_store.js) từ data/grade_{10,11,12}.json
và data/emasi_hk1_exams.json.

PHẢI chạy lại sau mỗi lần sửa ngân hàng câu hỏi, nếu không Worker vẫn chấm theo đáp án cũ.
    python scripts/build-answer-store.py
"""
import json
import os

store = {}
for g in ('10', '11', '12'):
    for q in json.load(open(f'data/grade_{g}.json', encoding='utf-8')):
        store[q['id']] = {'level': q['level'], 'answer': q['answer'], 'options': q['options']}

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
