/**
 * js/storage/constants.js — Khóa localStorage và dữ liệu mặc định của Storage.
 */
import { FIREBASE_API_KEY } from '../core/firebase-config.js?v=20261226_349';


export const STORAGE_KEYS = {
  BOOKMARKS: 'tinhoc_bookmarks',
  EXAM_HISTORY: 'tinhoc_exam_history',
  SETTINGS: 'tinhoc_settings',
  PRACTICE_STATS: 'tinhoc_practice_stats',
  CUSTOM_QUESTIONS: 'tinhoc_custom_questions',
  MODIFIED_QUESTIONS: 'tinhoc_modified_questions',
  DELETED_QUESTIONS: 'tinhoc_deleted_question_ids',
  QUESTION_LOG: 'tinhoc_question_log', // { id: ms } lần đổi gần nhất của từng câu tùy biến
  ACCOUNTS: 'tinhoc_user_accounts',
  ADMIN_CONFIG: 'tinhoc_admin_config',
  EXAM_ROOMS: 'tinhoc_exam_rooms',
  ACTIVE_EXAM_SESSION: 'tinhoc_active_exam_session',
  ACTIVE_VIDEO_SESSIONS: 'tinhoc_active_video_sessions',
  WRONG_QUESTIONS: 'tinhoc_wrong_questions',
  MASTERED_QUESTIONS: 'tinhoc_mastered_questions',
  USER_NOTES: 'tinhoc_user_notes',
  PROGRESS_SYNC: 'tinhoc_progress_sync', // { owner: uid, dirtyAt: ms|0 }
  STUDY_STREAK: 'tinhoc_study_streak',
  STUDY_PLAN: 'tinhoc_study_plan',       // bài đang học, bộ câu trong ngày, lịch ôn thi (đồng bộ cùng tiến trình học)
  VIDEO_CONFIG: 'tinhoc_video_config',
  VIDEO_PROGRESS: 'tinhoc_video_progress',
  CUSTOM_VIDEO_QUESTIONS: 'tinhoc_custom_video_questions',
  CUSTOM_VIDEO_URLS: 'tinhoc_custom_video_urls',
  SCHOOLS_DATA: 'tinhoc_schools_data',
  SUBJECTS: 'tinhoc_subjects_list',
  TEACHER_ASSIGNMENTS: 'tinhoc_teacher_assignments',
  TEACHER_CONTRIBUTIONS: 'tinhoc_teacher_contributions',
  TEACHER_VIDEOS: 'tinhoc_teacher_videos',
  ARENA_ROOMS: 'tinhoc_arena_rooms',
  ARENA_HISTORY: 'tinhoc_arena_history',
  ARENA_PLAYER: 'tinhoc_arena_player',
  ARENA3D: 'tinhoc_arena3d',             // tiến trình Đấu trường 3D (đồng bộ cùng tiến trình học)
  ARENA3D_MUTED: 'tinhoc_arena3d_muted',
  CLASSROOM_PRESETS: 'tinhoc_classroom_presets'
};
export const DEFAULT_FIREBASE_API_KEY = FIREBASE_API_KEY;
export const DEFAULT_SCHOOLS_DATA = {
  'EMASI': {
    name: 'Hệ thống Trường Song ngữ Quốc tế EMASI',
    aliases: ['EMASI', 'EMASI Nam Long', 'THPT EMASI Nam Long', 'Trường EMASI', 'Song ngữ EMASI', 'Trường Song ngữ Quốc tế EMASI'],
    classes: {
      '10': ['10E', '10I1', '10I2'],
      '11': ['11E'],
      '12': ['12E']
    }
  },
  'Phổ thông Năng khiếu': {
    name: 'Trường Phổ thông Năng khiếu - ĐHQG TP.HCM',
    aliases: ['PTNK', 'Phổ thông Năng khiếu', 'Phổ thông Năng Khiếu', 'Trường PTNK', 'THPT Năng Khiếu', 'Trường Phổ thông Năng khiếu'],
    classes: {
      '10': ['10TOAN', '10TIN', '10LI', '10HOA', '10SINH', '10VAN', '10ANH'],
      '11': ['11TOAN', '11TIN', '11LI', '11HOA', '11SINH', '11VAN', '11ANH'],
      '12': ['12TOAN', '12LI', '12HOA', '12SINH', '12VAN', '12ANH']
    }
  },
  'TT GDNN GDTX Chu Văn An': {
    name: 'Trung tâm GDNN - GDTX Chu Văn An',
    aliases: [
      'TT GDNN GDTX Chu Văn An',
      'TT GDNN - GDTX Chu Văn An',
      'THPT Chu Văn An',
      'Chu Văn An',
      'CVA',
      'TT GDTX Chu Văn An'
    ],
    classes: {
      '10': ['10TN', '10A1', '10A2', '10A3', '10A4', '10A5', '10A6', '10A7', '10A8', '10A9', '10A10', '10A11', '10A12'],
      '11': ['11A1', '11A2', '11A3', '11A4', '11A5'],
      '12': ['12A1', '12A2', '12A3', '12A4', '12A5', '12A6', '12A7', '12A8', '12A9', '12A10']
    }
  }
};

export const DEFAULT_SUBJECTS = ['Tin học', 'Chuyên đề Tin học', 'Công nghệ'];
