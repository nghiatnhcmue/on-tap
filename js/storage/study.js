/**
 * js/storage/study.js — phần `StudyStore` của đối tượng Storage (ghép tại js/storage.js).
 * Bài đang học, bộ câu trong ngày và lịch ôn thi. Phép tính nằm ở js/core/study-core.js.
 *
 * Hình dạng: { updatedAt: ms, lessons: { '10': <tên bài> }, exam: { name, date, grade, lessons: [], createdAt, need } | null,
 *              days: { '10': { date, ids: [], done: { <id>: 1 đúng | 0 sai }, review, fresh } } }
 */
import { STORAGE_KEYS } from './constants.js?v=20261226_349';
import { localDay } from '../utils.js?v=20261226_349';
import {
  buildDailySet, planStatus, summarizeLessons, lessonNeeds, lessonStats, lessonState, lessonKey, dueCount, DAILY_SIZE, DAILY_MAX
} from '../core/study-core.js?v=20261226_349';

/** Khối này có những bài nào, theo thứ tự trong sách: [{ topic, name, total, video, checkpoints }] */
export function lessonsOfGrade(manifest, grade) {
  const info = manifest?.grades?.[grade];
  const videos = Object.values(info?.interactive_videos || {});
  const lessons = Object.values(info?.topics || {}).flatMap(t => Object.values(t.lessons || {}).map(l => ({ topic: t.name, ...l })));
  const names = new Set(lessons.map(l => l.name));
  // Vài bài lớp 12 ghi tên hơi khác nhau ở hai nơi ("Bài 21. ..." và "Bài 21 ..."): so theo số bài
  const numberOf = (name) => String(name).match(/^Bài\s*0*(\d+)/i)?.[1];
  // Dữ liệu có chỗ để Bài 10 trước Bài 9; xếp sai thì bài lớp chưa học lọt vào bộ câu mỗi ngày
  if (lessons.every(l => numberOf(l.name))) lessons.sort((a, b) => numberOf(a.name) - numberOf(b.name));
  return lessons.map(({ topic, name, total }) => {
    const v = videos.find(x => x.lesson === name)
      || videos.find(x => !names.has(x.lesson) && numberOf(name) && numberOf(x.lesson) === numberOf(name));
    return { topic, name, total: total || 0, video: v?.video || '', checkpoints: v?.checkpoints || [] };
  });
}

export const StudyStore = {
  getStudyPlan() {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEYS.STUDY_PLAN) || '{}');
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch (e) {
      return {};
    }
  },

  /** `push: false`: chỉ lưu trên máy và đánh dấu chờ đẩy, nơi gọi sẽ đẩy ngay sau đó. */
  saveStudyPlan(patch, { push = true } = {}) {
    const plan = { ...this.getStudyPlan(), ...patch, updatedAt: Date.now() };
    try {
      localStorage.setItem(STORAGE_KEYS.STUDY_PLAN, JSON.stringify(plan));
    } catch (e) {
      console.warn('Không lưu được lịch học trên máy:', e);
    }
    if (push) this.notifyUserProgressChanged();
    else this.setProgressSyncState({ dirtyAt: Date.now() });
    return plan;
  },

  /** Tóm tắt theo khối và bài, không chứa từng câu trả lời. Xem summarizeLessons. */
  getLessonSummary(lookup) {
    return summarizeLessons(this.getAllMasteredQuestions(), this.getWrongQuestions(), lookup);
  },

  /**
   * Mức của mọi bài trong khối: [{ topic, name, total, video, checkpoints, state, stats }].
   * `questions` (ngân hàng của khối) giúp xếp đúng các bản ghi cũ thiếu tên bài.
   */
  getLessonProgress(grade, manifest, questions = []) {
    const byId = new Map(questions.map(q => [q.id, q]));
    const summary = this.getLessonSummary(id => byId.get(id))[grade] || {};
    const today = localDay();
    return lessonsOfGrade(manifest, grade).map(lesson => {
      const stats = lessonStats(summary[lessonKey(lesson.name)], today);
      return { ...lesson, stats, state: lessonState(stats, lesson.total) };
    });
  },

  getCurrentLesson(grade) {
    return this.getStudyPlan().lessons?.[grade] || '';
  },

  /** Đổi bài lớp đang học: bộ câu hôm nay được chọn lại, trừ các câu đã làm. */
  setCurrentLesson(grade, lesson) {
    const plan = this.getStudyPlan();
    this.saveStudyPlan({ lessons: { ...plan.lessons, [grade]: lesson }, days: this.staleDays(plan, grade) });
  },

  staleDays(plan, grade) {
    const day = plan.days?.[grade];
    return day ? { ...plan.days, [grade]: { ...day, stale: true } } : (plan.days || {});
  },

  planContext(grade, manifest, questions = []) {
    const lessons = lessonsOfGrade(manifest, grade);
    const byId = new Map(questions.map(q => [q.id, q]));
    return {
      summary: this.getLessonSummary(id => byId.get(id))[grade] || {},
      totals: Object.fromEntries(lessons.map(l => [l.name, l.total])),
      order: lessons.map(l => l.name),
      today: localDay()
    };
  },

  /** Lịch ôn thi của khối kèm tình hình hôm nay (xem planStatus), hoặc null. */
  getExamPlan(grade, manifest, questions = []) {
    const { exam } = this.getStudyPlan();
    if (!exam || String(exam.grade) !== String(grade)) return null;
    return { ...exam, status: planStatus(exam, this.planContext(grade, manifest, questions)) };
  },

  saveExamPlan({ name, date, grade, lessons }, manifest, questions = []) {
    const ctx = this.planContext(grade, manifest, questions);
    const need = lessonNeeds(lessons, ctx).reduce((n, l) => n + l.need, 0);
    this.saveStudyPlan({
      exam: { name, date, grade: String(grade), lessons, createdAt: ctx.today, need },
      days: this.staleDays(this.getStudyPlan(), grade)
    });
  },

  deleteExamPlan() {
    const plan = this.getStudyPlan();
    this.saveStudyPlan({ exam: null, days: plan.exam ? this.staleDays(plan, plan.exam.grade) : (plan.days || {}) });
  },

  /**
   * Bộ câu hôm nay của khối: { date, ids, done, review, fresh, later, questions }. Tạo mới khi sang ngày
   * hoặc khi đổi bài/lịch; trả null nếu chưa biết lớp đang học tới bài nào và cũng chưa có lịch ôn thi.
   */
  getDailySet(grade, manifest, questions) {
    const pool = questions.filter(q => q && !q.video_only);
    const today = localDay();
    const plan = this.getStudyPlan();
    const status = this.getExamPlan(grade, manifest, questions)?.status;
    const studying = status && ['study', 'final'].includes(status.phase);
    const current = this.getCurrentLesson(grade);
    if (!current && !studying) return null;

    let day = plan.days?.[grade];
    const sameDay = day?.date === today && Array.isArray(day.ids);
    if (!sameDay || day.stale) {
      const done = sameDay ? (day.done || {}) : {};
      const scope = studying ? plan.exam.lessons : [];
      const forToday = studying ? status.schedule[0].lessons.map(l => l.name) : [];
      const planned = forToday.length ? forToday : scope;
      const size = studying && status.phase === 'study'
        ? Math.min(DAILY_MAX, Math.max(DAILY_SIZE, status.perDay + 10)) : DAILY_SIZE;
      const { ids, review, fresh, later } = buildDailySet({
        pool, lessons: lessonsOfGrade(manifest, grade).map(l => l.name), planned, scope, current, today, size,
        mastered: this.getAllMasteredQuestions(), wrong: this.getWrongQuestions(), keep: Object.keys(done)
      });
      day = { date: today, ids, done, review, fresh, later };
      this.saveStudyPlan({ days: { ...plan.days, [grade]: day } });
    }
    const byId = new Map(pool.map(q => [q.id, q]));
    return { later: 0, ...day, done: day.done || {}, questions: day.ids.map(id => byId.get(id)).filter(Boolean) };
  },

  /**
   * Ghi một câu của bộ hôm nay là đã làm. Lần làm đầu tiên được tính, làm lại câu sai không đổi kết quả.
   * Gọi TRƯỚC recordPracticeResult: hàm đó đẩy cả hai thay đổi lên Cloud trong một lần.
   */
  markDailyAnswer(grade, id, isCorrect) {
    const plan = this.getStudyPlan();
    const day = plan.days?.[grade];
    if (!day || !day.ids?.includes(id) || day.done?.[id] !== undefined) return;
    this.saveStudyPlan({ days: { ...plan.days, [grade]: { ...day, done: { ...day.done, [id]: isCorrect ? 1 : 0 } } } }, { push: false });
  },

  /** Số câu của khối sẽ đến hạn ôn lại tính tới ngày mai. */
  getDueTomorrow(questions) {
    return dueCount(this.getAllMasteredQuestions(), questions, localDay(1));
  }
};
