/**
 * tinhoc-hub: Storage Manager (LocalStorage) — FACADE.
 * Quản lý dữ liệu người dùng: lịch sử thi, câu hỏi đã lưu, cài đặt, thống kê...
 *
 * Mã thực tế nằm theo từng miền trong js/storage/*.js; file này ghép chúng thành một
 * đối tượng `Storage` duy nhất (giữ nguyên API cho mọi module đang `import { Storage }`).
 * Thứ tự ghép giữ nguyên thứ tự khai báo cũ (khóa trùng: phần sau thắng, như object literal).
 */

export { STORAGE_KEYS, DEFAULT_FIREBASE_API_KEY, DEFAULT_SCHOOLS_DATA, DEFAULT_SUBJECTS } from './storage/constants.js?v=20261226_349';
export { CURRENT_BUILD, getCachedJson, setCachedJson, clearJsonCache } from './storage/idb-cache.js?v=20261226_349';

import { CoreStore } from './storage/core.js?v=20261226_349';
import { VideoStore } from './storage/video.js?v=20261226_349';
import { ConfigStore } from './storage/config.js?v=20261226_349';
import { AccountsStore } from './storage/accounts.js?v=20261226_349';
import { ExamRoomsStore } from './storage/exam-rooms.js?v=20261226_349';
import { QuestionsStore } from './storage/questions.js?v=20261226_349';
import { LeaderboardStore } from './storage/leaderboard.js?v=20261226_349';
import { SettingsStore } from './storage/settings.js?v=20261226_349';
import { ResultsStore } from './storage/results.js?v=20261226_349';
import { LearningStore } from './storage/learning.js?v=20261226_349';
import { StudyStore } from './storage/study.js?v=20261226_349';
import { SchoolsStore } from './storage/schools.js?v=20261226_349';
import { BackupStore } from './storage/backup.js?v=20261226_349';
import { TeacherContentStore } from './storage/teacher-content.js?v=20261226_349';
import { ArenaStore } from './storage/arena.js?v=20261226_349';
import { ClassroomStore } from './storage/classroom.js?v=20261226_349';

export const Storage = Object.assign(
  {},
  CoreStore,
  VideoStore,
  ConfigStore,
  AccountsStore,
  ExamRoomsStore,
  QuestionsStore,
  LeaderboardStore,
  SettingsStore,
  ResultsStore,
  LearningStore,
  StudyStore,
  SchoolsStore,
  BackupStore,
  TeacherContentStore,
  ArenaStore,
  ClassroomStore
);
