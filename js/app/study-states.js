/**
 * js/app/study-states.js — Tên, biểu tượng và màu của bốn mức bài học (dùng chung cho học sinh và giáo viên).
 * Luôn hiện cả chữ và biểu tượng, không chỉ dựa vào màu.
 */
export const LESSON_STATES = {
  review: { label: 'Cần ôn lại', icon: 'fa-solid fa-rotate', badge: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300', bar: 'bg-rose-500' },
  learning: { label: 'Đang học', icon: 'fa-solid fa-book-open', badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300', bar: 'bg-amber-500' },
  strong: { label: 'Vững', icon: 'fa-solid fa-circle-check', badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300', bar: 'bg-emerald-500' },
  new: { label: 'Chưa học', icon: 'fa-regular fa-circle', badge: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300', bar: 'bg-slate-300 dark:bg-slate-600' }
};

/** '2026-12-29' -> '29/12' */
export const shortDay = (day) => String(day || '').split('-').slice(1).reverse().join('/');
