/**
 * js/auth/self.js — tham chiếu sống (live binding) tới đối tượng Auth đã ghép, cho các phần
 * cần gọi `Auth.x` trong callback. Không import facade để tránh vòng import.
 */
export let Auth = null;

export function setAuth(obj) {
  Auth = obj;
}
