/**
 * js/arena/self.js — tham chiếu sống (live binding) tới đối tượng Arena đã ghép, cho các phần
 * cần gọi `Arena.x` trong callback. Không import facade để tránh vòng import.
 */
export let Arena = null;

export function setArena(obj) {
  Arena = obj;
}
