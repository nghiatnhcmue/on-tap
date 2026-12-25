/**
 * Cầu nối với TinHocHub. App chính (js/arena/arena3d.js) đưa câu hỏi, tiến trình và các hàm lưu vào đây;
 * phần React không tự gọi Firebase, không tự đọc ghi localStorage.
 */
import type { ArenaProgress } from './game/progress'
import type { Level } from './game/types'

/** một câu trong ngân hàng của app, đúng như data/grade_*.json */
export interface BankItem {
  id: string
  topic?: string
  lesson?: string
  /** '1'..'4': trắc nghiệm theo mức độ, 'DS': đúng/sai bốn ý, 'TLN': trả lời ngắn */
  level: string
  question: string
  options?: string[]
  /** 'A'..'D', hoặc 'Đ,S,Đ,S' */
  answer: string
  explanation?: string
  video_only?: boolean
}

export interface Host {
  /** thư mục chứa model, chân dung và fight.glb, có dấu / ở cuối */
  assets: string
  /** khối của học sinh, dùng cho lần chơi đầu */
  grade: Level
  progress: Partial<ArenaProgress> | null
  saveProgress: (progress: ArenaProgress) => void
  loadGrade: (grade: Level) => Promise<BankItem[]>
  /** id các câu trong mục "Câu hay sai" */
  wrongIds: () => string[]
  /** ghi một lượt trả lời; không có câu gốc thì chỉ tính vào số câu đã luyện */
  record: (correct: boolean, item: BankItem | null) => void
  muted: boolean
  saveMuted: (muted: boolean) => void
  onExit: () => void
}

let current: Host

export const connect = (host: Host) => { current = host }
export const host = () => current
export const asset = (path: string) => current.assets + path
