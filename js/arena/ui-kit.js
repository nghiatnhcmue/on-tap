/**
 * js/arena/ui-kit.js — Hình & biểu tượng SVG dùng chung cho giao diện game show Đấu trường.
 * Mỗi phương án có MÀU + HÌNH riêng (▲ ◆ ● ■) để phân biệt cả khi mù màu.
 */
const S = (body, vb = '0 0 24 24') => `<svg viewBox="${vb}" aria-hidden="true" focusable="false">${body}</svg>`;

export const SHAPES = [
  S('<path d="M12 3 22 20H2Z" fill="currentColor"/>'),
  S('<path d="M12 2 22 12 12 22 2 12Z" fill="currentColor"/>'),
  S('<circle cx="12" cy="12" r="10" fill="currentColor"/>'),
  S('<rect x="3" y="3" width="18" height="18" rx="2" fill="currentColor"/>')
];
export const SHAPE_NAMES = ['Tam giác', 'Thoi', 'Tròn', 'Vuông'];
export const LETTERS = ['A', 'B', 'C', 'D'];
export const ANSWER_COLORS = ['#d63a45', '#2f5bd3', '#f0a20a', '#1d8a55'];

const stroke = d => S(`<path d="${d}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`);
export const ICONS = {
  check: stroke('M4 12.5 9.5 18 20 6'),
  cross: stroke('M6 6l12 12M18 6 6 18'),
  clock: stroke('M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z'),
  bolt: S('<path d="M13 2 4 14h7l-1 8 9-12h-7Z" fill="currentColor"/>'),
  coin: S('<circle cx="12" cy="12" r="9.2" fill="#ffd34d" stroke="#a86b00" stroke-width="1.6"/><circle cx="12" cy="12" r="5.6" fill="none" stroke="#a86b00" stroke-width="1.4"/>'),
  shield: S('<path d="M12 2 4 5v6c0 5 3.4 9.3 8 11 4.6-1.7 8-6 8-11V5Z" fill="currentColor"/>'),
  snow: stroke('M12 2v20M4 7l16 10M20 7 4 17M9 3l3 3 3-3M9 21l3-3 3 3'),
  times2: S('<text x="12" y="16.5" text-anchor="middle" font-size="12" font-weight="800" fill="currentColor" font-family="inherit">x2</text>'),
  chest: S('<rect x="3" y="9" width="18" height="11" rx="2" fill="currentColor"/><path d="M3 11V8a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v3Z" fill="currentColor" opacity=".75"/><rect x="10" y="10" width="4" height="5" rx="1" fill="rgba(0,0,0,.4)"/>'),
  boss: S('<path d="M5 9a7 7 0 0 1 14 0v6l2 4h-4l-1-2-2 2h-4l-2-2-1 2H3l2-4Z" fill="#fff"/><circle cx="9.5" cy="10" r="1.6" fill="#e5484d"/><circle cx="14.5" cy="10" r="1.6" fill="#e5484d"/>'),
  crown: S('<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5Z" fill="currentColor"/>'),
  users: stroke('M16 20v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V20M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M21 20v-1.5a4 4 0 0 0-3-3.9M15.5 4.2a3.5 3.5 0 0 1 0 6.6'),
  exit: stroke('M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11'),
  expand: stroke('M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'),
  play: S('<path d="M7 4v16l13-8Z" fill="currentColor"/>'),
  next: stroke('M5 12h14M13 6l6 6-6 6'),
  sound: stroke('M4 9v6h4l5 4V5L8 9ZM16.5 8.5a5 5 0 0 1 0 7'),
  mute: stroke('M4 9v6h4l5 4V5L8 9ZM17 9l5 5M22 9l-5 5'),
  trash: stroke('M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13'),
  screen: stroke('M3 5h18v11H3zM8 20h8'),
  sheet: stroke('M6 3h9l4 4v14H6zM9 12h7M9 16h7'),
  dice: stroke('M4 4h16v16H4zM8.5 8.5h.01M15.5 15.5h.01M12 12h.01'),
  plus: stroke('M12 5v14M5 12h14'),
  copy: stroke('M9 9h10v11H9zM5 15V4h10')
};

/** Ô đáp án (nút cho học sinh, khối tĩnh cho màn chiếu). */
export function answerTile(idx, labelHtml, { button = false, tile = false, extraClass = '', attrs = '' } = {}) {
  const tag = button ? 'button' : 'div';
  const type = button ? ' type="button"' : '';
  const aria = button ? ` aria-label="Phương án ${LETTERS[idx]} (${SHAPE_NAMES[idx]})"` : '';
  return `<${tag}${type} class="ag-ans${tile ? ' ag-ans--tile' : ''} ${extraClass}" data-k="${idx}"${aria} ${attrs}>${SHAPES[idx]}<span class="ag-ans__txt">${labelHtml}</span></${tag}>`;
}

/** Số đẹp kiểu Việt Nam: 12 500 */
export function fmt(n) {
  return (Number(n) || 0).toLocaleString('vi-VN');
}

/** 4 chế độ chơi — dùng chung cho trang chính và cửa sổ tạo phòng. */
export const MODES = [
  { id: 'resource_quest', name: 'Đào vàng', icon: 'chest', k: 2, desc: 'Đúng thì mở 1 trong 3 rương: vàng, nhân đôi, khiên hoặc cướp vàng của bạn.' },
  { id: 'speed_race', name: 'Đua tốc độ', icon: 'bolt', k: 1, desc: 'Càng nhanh càng nhiều điểm. Đúng liên tiếp được nhân điểm và nhận thẻ Đóng băng, Nhân đôi.' },
  { id: 'boss_hunt', name: 'Săn boss', icon: 'boss', k: 0, desc: 'Cả lớp cùng một đội. Mỗi câu đúng trừ máu Siêu Trùm Bug trên màn chiếu.' },
  { id: 'classic', name: 'Cổ điển', icon: 'clock', k: 3, desc: 'Ai cũng trả lời cùng lúc, xem biểu đồ A–D sau mỗi câu và bục vinh danh cuối trận.' }
];
