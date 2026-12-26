/**
 * js/gradebook-study.js — Tab "Tự học theo bài" của Sổ điểm: mỗi bài có bao nhiêu em vững, đang học, cần ôn lại.
 *
 * Số liệu là bản tóm tắt do máy học sinh gửi lên user_progress/<uid>/lessons (xem summarizeLessons ở
 * js/core/study-core.js). Chỉ tải phần đó, không tải từng câu trả lời. Đây không phải điểm.
 */
import { Storage } from './storage.js?v=20261226_349';
import { Auth } from './auth.js?v=20261226_349';
import { dbGet } from './core/db.js?v=20261226_349';
import { roleOf } from './core/roles.js?v=20261226_349';
import { loadManifest } from './core/grade-data.js?v=20261226_349';
import { lessonsOfGrade } from './storage/study.js?v=20261226_349';
import { lessonKey, lessonStats, lessonState } from './core/study-core.js?v=20261226_349';
import { LESSON_STATES } from './app/study-states.js?v=20261226_349';
import { escapeHtml, localDay } from './utils.js?v=20261226_349';

const PARALLEL = 6;
const FRESH_MS = 5 * 60 * 1000;
const STATE_ORDER = ['strong', 'learning', 'review', 'new'];

const text = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');
const byName = (a, b) => a.localeCompare(b, 'vi', { numeric: true });

// --- DANH SÁCH LỚP ---
/** Uid Firebase dùng để đọc tiến trình, '' nếu bản ghi tài khoản không có. */
export function readableUid(acc) {
  return [acc?.firebaseUid, acc?.uid].map(text).find(id => id && !/^(google|user)_/i.test(id)) || '';
}

// Vai trò không được lưu trong /accounts trên Cloud, nên hồ sơ giáo viên tải về nhận ra qua lớp mặc định của họ
const isStaff = (acc) => roleOf(acc) !== 'student' || /^(tổ\s|quản trị)/i.test(text(acc.className));

/** [{ key, school, grade, className, students: [{ name, uid }] }]. `allowed(school, grade, className)`: lớp được xem. */
export function buildClasses(accounts, allowed = () => true) {
  const classes = new Map();
  for (const acc of accounts || []) {
    const [school, grade, className] = [text(acc?.school), text(acc?.grade), text(acc?.className)];
    if (!school || !className || !['10', '11', '12'].includes(grade) || isStaff(acc) || !allowed(school, grade, className)) continue;
    const key = [school, grade, className].join('|').toLowerCase();
    if (!classes.has(key)) classes.set(key, { key, school, grade, className: className.toUpperCase(), students: [] });
    const { students } = classes.get(key);
    const ids = [acc.email, acc.firebaseUid, acc.uid].map(v => text(v).toLowerCase()).filter(Boolean);
    const same = students.find(s => ids.some(id => s.ids.has(id)));
    if (same) {
      ids.forEach(id => same.ids.add(id));
      same.uid = text(acc.firebaseUid) ? (readableUid(acc) || same.uid) : (same.uid || readableUid(acc));
    } else students.push({ name: text(acc.fullName) || text(acc.email) || 'Học sinh chưa ghi tên', uid: readableUid(acc), ids: new Set(ids) });
  }
  return [...classes.values()]
    .map(c => ({ ...c, students: c.students.map(({ name, uid }) => ({ name, uid })).sort((a, b) => byName(a.name, b.name)) }))
    .sort((a, b) => byName(a.school, b.school) || Number(a.grade) - Number(b.grade) || byName(a.className, b.className));
}

// --- TẢI VÀ TỔNG HỢP ---
/**
 * Đọc bản tóm tắt của từng em, tối đa 6 em cùng lúc. Mỗi em nhận thêm:
 *   status 'ok' có số liệu | 'none' chưa có số liệu | 'error' không đọc được;  lessons: số liệu của khối này
 * Trả null nếu giữa chừng `isCurrent()` thành false (đã đổi sang lớp khác).
 */
export async function loadClassProgress(students, { grade, get = dbGet, onProgress = () => {}, isCurrent = () => true }) {
  const out = students.map(s => ({ ...s, status: 'none', lessons: null }));
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < out.length && isCurrent()) {
      const student = out[next++];
      if (student.uid) {
        // dbGet: undefined khi máy chủ từ chối, ném lỗi khi mất mạng, null khi chưa có dữ liệu
        const data = await get(`user_progress/${student.uid}/lessons`).catch(() => undefined);
        if (data === undefined) student.status = 'error';
        else if (data && typeof data === 'object') Object.assign(student, { status: 'ok', lessons: data[grade] || {} });
      }
      if (isCurrent()) onProgress(++done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, out.length) }, worker));
  return isCurrent() ? out : null;
}

/** Mỗi bài thêm { counts: { review, learning, strong, new }, reviewNames }. Chỉ tính em có số liệu. */
export function summarizeClass(students, lessons, today) {
  const ready = students.filter(s => s.status === 'ok');
  return lessons.map(lesson => {
    const counts = { review: 0, learning: 0, strong: 0, new: 0 };
    const reviewNames = [];
    ready.forEach(s => {
      const state = lessonState(lessonStats(s.lessons?.[lessonKey(lesson.name)], today), lesson.total);
      counts[state] += 1;
      if (state === 'review') reviewNames.push(s.name);
    });
    return { ...lesson, counts, reviewNames };
  });
}

// --- GIAO DIỆN ---
const CARD = 'bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm';
const SELECT = 'w-full px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-700 dark:text-slate-300';
const LABEL = 'block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1';

const notice = (icon, title, body) => `
  <div class="${CARD} p-8 text-center">
    <i class="fa-solid ${icon} text-3xl text-slate-300 dark:text-slate-600 mb-3" aria-hidden="true"></i>
    <h3 class="text-sm font-bold text-slate-800 dark:text-white">${title}</h3>
    <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto leading-relaxed">${body}</p>
  </div>`;

/** Trạng thái nằm ở đây, không nằm trong DOM, vì Sổ điểm vẽ lại toàn bộ mỗi khi đồng bộ xong. */
export const GradebookStudy = {
  area: null,
  classKey: '',
  sort: 'book',            // 'book' thứ tự trong sách | 'review' nhiều em cần ôn lại trước
  openLessons: new Set(),
  openGroups: new Set(),
  results: new Map(),      // khóa lớp -> { at, students, lessons, error }
  loading: null,           // { done, total }
  run: 0,
  owner: '',

  // Thay được khi kiểm thử
  get: dbGet,
  loadManifest,

  classes() {
    const user = Auth.getCurrentUser();
    return buildClasses(Storage.getAccountsList(), (school, grade, className) => Storage.isTeacherAssignedToClass(user, school, grade, className));
  },

  current() {
    return this.classes().find(c => c.key === this.classKey) || null;
  },

  mount(area) {
    this.area = area;
    const user = Auth.getCurrentUser();
    const owner = String(user?.email || user?.uid || '');
    if (owner !== this.owner) {        // người khác đăng nhập trên cùng máy
      this.reset();
      this.results.clear();
      this.classKey = '';
      this.owner = owner;
    }
    this.render();
  },

  reset() {
    this.run++;
    this.loading = null;
    this.openLessons.clear();
    this.openGroups.clear();
  },

  selectClass(key) {
    if (key === this.classKey) return;
    this.reset();
    this.classKey = key;
    this.render();
  },

  toggleLesson(name) {
    if (!this.openLessons.delete(name)) this.openLessons.add(name);
    return this.openLessons.has(name);
  },

  async view({ force = false } = {}) {
    const cls = this.current();
    if (!cls || (this.loading && !force)) return;
    const old = this.results.get(cls.key);
    const usable = old && !old.error && !old.students.some(s => s.status === 'error') && Date.now() - old.at < FRESH_MS;
    if (usable && !force) return this.render();

    const run = ++this.run;
    const isCurrent = () => run === this.run;
    this.loading = { done: 0, total: cls.students.length };
    this.render();
    const [manifest, students] = await Promise.all([
      this.loadManifest().catch(() => null),
      loadClassProgress(cls.students, {
        grade: cls.grade, get: (path) => this.get(path), isCurrent,
        onProgress: (done) => { this.loading = { done, total: cls.students.length }; this.showProgress(); }
      })
    ]);
    if (!isCurrent() || !students) return;
    const lessons = lessonsOfGrade(manifest, cls.grade);
    this.results.set(cls.key, { at: Date.now(), students, lessons, error: !lessons.length });
    this.loading = null;
    this.render();
  },

  showProgress() {
    const el = this.area?.querySelector('#gb-study-progress');
    if (el) el.textContent = this.progressText();
  },

  progressText() {
    return `Đang tải số liệu: ${this.loading.done}/${this.loading.total} em…`;
  },

  render() {
    if (!this.area) return;
    const focusId = this.area.contains(document.activeElement) ? document.activeElement.id : '';
    const classes = this.classes();
    const cls = classes.find(c => c.key === this.classKey) || null;
    const result = cls && this.results.get(cls.key);
    this.area.innerHTML = `
      <div class="space-y-4">
        <div class="${CARD} p-5 space-y-4 text-xs">
          <div>
            <h3 class="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
              <i class="fa-solid fa-book-open-reader text-blue-600" aria-hidden="true"></i> Cả lớp đang vững và yếu bài nào
            </h3>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              Số liệu tự học do máy của học sinh gửi, không phải điểm. Chỉ có số liệu của em đã làm ít nhất một câu từ bản cập nhật này.
            </p>
          </div>
          ${classes.length ? this.controlsHtml(classes, cls, result) : ''}
        </div>
        ${this.bodyHtml(classes, cls, result)}
      </div>`;
    this.bind();
    if (focusId) this.area.querySelector(`#${focusId}`)?.focus?.({ preventScroll: true });
  },

  controlsHtml(classes, cls, result) {
    const schools = [...new Set(classes.map(c => c.school.toLowerCase()))];
    const option = (c) => `<option value="${escapeHtml(c.key)}" ${c.key === this.classKey ? 'selected' : ''}>Lớp ${escapeHtml(c.className)} (${c.students.length} em)${schools.length > 1 ? ` · ${escapeHtml(c.school)}` : ''}</option>`;
    return `
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label for="gb-study-class" class="${LABEL}">Lớp</label>
          <select id="gb-study-class" class="${SELECT}">
            <option value="">Chọn lớp</option>
            ${['10', '11', '12'].map(g => [g, classes.filter(c => c.grade === g)]).filter(([, list]) => list.length)
              .map(([g, list]) => `<optgroup label="Khối ${g}">${list.map(option).join('')}</optgroup>`).join('')}
          </select>
        </div>
        <div>
          <label for="gb-study-sort" class="${LABEL}">Sắp xếp</label>
          <select id="gb-study-sort" class="${SELECT}">
            <option value="book" ${this.sort === 'book' ? 'selected' : ''}>Theo thứ tự bài trong sách</option>
            <option value="review" ${this.sort === 'review' ? 'selected' : ''}>Bài nhiều em cần ôn lại trước</option>
          </select>
        </div>
        <div class="flex items-center">
          <button type="button" id="gb-study-view" ${cls && !this.loading ? '' : 'disabled'} class="w-full px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition disabled:opacity-40 disabled:cursor-not-allowed">
            <i class="fa-solid ${result ? 'fa-arrows-rotate' : 'fa-eye'} mr-1.5" aria-hidden="true"></i>${result ? 'Tải lại số liệu' : 'Xem lớp này'}
          </button>
        </div>
      </div>`;
  },

  bodyHtml(classes, cls, result) {
    if (!classes.length) {
      return notice('fa-users', 'Chưa có lớp nào để xem', 'Lớp hiện ở đây khi có học sinh đã điền Trường, Khối và Lớp trong hồ sơ. Thầy/Cô được phân công lớp thì chỉ thấy các lớp đó.');
    }
    if (!cls) return notice('fa-hand-pointer', 'Thầy/Cô chọn một lớp để xem', 'Mỗi bài sẽ cho biết bao nhiêu em đã vững, đang học, cần ôn lại và chưa học.');
    if (this.loading) {
      return `<div class="${CARD} p-8 text-center text-xs font-bold text-slate-600 dark:text-slate-300">
        <i class="fa-solid fa-spinner fa-spin mr-1.5 text-blue-600" aria-hidden="true"></i><span id="gb-study-progress">${this.progressText()}</span>
      </div>`;
    }
    if (!result) return notice('fa-eye', `Lớp ${escapeHtml(cls.className)} có ${cls.students.length} em`, 'Thầy/Cô bấm "Xem lớp này" để tải số liệu.');
    if (result.error) return notice('fa-triangle-exclamation', 'Chưa tải được danh sách bài học', 'Thầy/Cô kiểm tra mạng rồi bấm "Tải lại số liệu".');

    const { students, lessons } = result;
    const ready = students.filter(s => s.status === 'ok').length;
    const failed = students.filter(s => s.status === 'error');
    const none = students.filter(s => s.status === 'none');
    const groups = this.groupHtml('error', 'Không đọc được', failed, 'Do mất mạng hoặc tài khoản của Thầy/Cô chưa được cấp quyền giáo viên trên máy chủ. Thầy/Cô bấm "Tải lại số liệu" để thử lại.')
      + this.groupHtml('none', 'Chưa có số liệu', none, 'Các em này chưa làm câu nào từ bản cập nhật này, nên chưa biết các em học tới đâu.');
    if (!ready) {
      return (failed.length
        ? notice('fa-triangle-exclamation', 'Chưa đọc được số liệu của lớp này', 'Thầy/Cô kiểm tra mạng rồi tải lại. Nếu vẫn không được, có thể tài khoản chưa được cấp quyền giáo viên trên máy chủ: Thầy/Cô nhờ Quản trị viên kiểm tra.')
        : notice('fa-hourglass-half', 'Lớp này chưa có em nào có số liệu', 'Số liệu sẽ có sau khi các em ôn tập hoặc làm bài trên bản cập nhật này.')) + groups;
    }
    const rows = summarizeClass(students, lessons, localDay());
    if (this.sort === 'review') rows.sort((a, b) => b.counts.review - a.counts.review);   // bằng nhau thì giữ thứ tự sách
    this.rows = rows;
    const at = new Date(result.at);
    return `
      <div class="${CARD} overflow-hidden">
        <div class="p-5 border-b border-slate-100 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
          <strong class="text-slate-800 dark:text-white">${ready}/${students.length} em có số liệu</strong>
          <span class="text-slate-500 dark:text-slate-400"> · tải lúc ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}. Bấm vào một bài để xem tên các em cần ôn lại.</span>
        </div>
        <ul class="divide-y divide-slate-100 dark:divide-slate-700/60">${rows.map((r, i) => this.rowHtml(r, i, ready)).join('')}</ul>
      </div>
      ${groups}`;
  },

  rowHtml(row, i, ready) {
    const open = this.openLessons.has(row.name);
    const shown = STATE_ORDER.filter(s => row.counts[s] > 0);
    return `
      <li>
        <button type="button" id="gb-study-row-${i}" data-study-lesson="${i}" aria-expanded="${open}" aria-controls="gb-study-names-${i}" class="w-full text-left p-4 sm:p-5 hover:bg-slate-50 dark:hover:bg-slate-700/40 transition">
          <span class="flex items-start justify-between gap-3">
            <span class="min-w-0">
              <span class="block text-[11px] text-slate-500 dark:text-slate-400">${escapeHtml(row.topic)}</span>
              <span class="block text-sm font-bold text-slate-800 dark:text-white break-words">${escapeHtml(row.name)}</span>
            </span>
            <i class="fa-solid fa-chevron-down text-xs text-slate-400 mt-1 shrink-0 transition ${open ? 'rotate-180' : ''}" aria-hidden="true"></i>
          </span>
          <span class="flex h-2 rounded-full overflow-hidden bg-slate-100 dark:bg-slate-700 mt-3" aria-hidden="true">
            ${shown.map(s => `<span class="${LESSON_STATES[s].bar}" style="width:${(row.counts[s] / ready) * 100}%"></span>`).join('')}
          </span>
          <span class="flex flex-wrap gap-2 mt-3">
            ${shown.map(s => `<span class="px-2 py-0.5 rounded-lg text-[11px] font-bold ${LESSON_STATES[s].badge}"><i class="${LESSON_STATES[s].icon} mr-1" aria-hidden="true"></i>${LESSON_STATES[s].label}: ${row.counts[s]} em</span>`).join('')}
          </span>
        </button>
        <div id="gb-study-names-${i}" class="px-5 pb-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed ${open ? '' : 'hidden'}">
          ${row.reviewNames.length ? `<strong>Cần ôn lại:</strong> ${row.reviewNames.map(escapeHtml).join(', ')}` : 'Chưa có em nào cần ôn lại bài này.'}
        </div>
      </li>`;
  },

  groupHtml(id, title, students, note) {
    if (!students.length) return '';
    return `
      <details data-study-group="${id}" ${this.openGroups.has(id) ? 'open' : ''} class="${CARD} p-4 text-xs text-slate-600 dark:text-slate-300">
        <summary class="font-bold cursor-pointer">${title} (${students.length} em)</summary>
        <p class="mt-2 text-slate-500 dark:text-slate-400 leading-relaxed">${note}</p>
        <p class="mt-2 leading-relaxed">${students.map(s => escapeHtml(s.name)).join(', ')}</p>
      </details>`;
  },

  bind() {
    const $ = (sel) => this.area.querySelector(sel);
    const cls = $('#gb-study-class');
    if (cls) cls.onchange = () => this.selectClass(cls.value);
    const sort = $('#gb-study-sort');
    if (sort) sort.onchange = () => { this.sort = sort.value; this.render(); };
    const view = $('#gb-study-view');
    if (view) view.onclick = () => this.view({ force: this.results.has(this.classKey) });
    this.area.querySelectorAll('[data-study-lesson]').forEach(btn => {
      btn.onclick = () => {
        const i = btn.getAttribute('data-study-lesson');
        const open = this.toggleLesson(this.rows[i].name);
        btn.setAttribute('aria-expanded', String(open));
        btn.querySelector('.fa-chevron-down')?.classList.toggle('rotate-180', open);
        $(`#gb-study-names-${i}`)?.classList.toggle('hidden', !open);
      };
    });
    this.area.querySelectorAll('[data-study-group]').forEach(el => {
      el.ontoggle = () => {
        if (!el.isConnected) return;
        this.openGroups[el.open ? 'add' : 'delete'](el.getAttribute('data-study-group'));
      };
    });
  }
};
