/**
 * js/admin/self.js — tham chiếu sống (live binding) tới đối tượng AdminManager đã ghép, cho các phần
 * cần gọi `AdminManager.x` trong callback. Không import facade để tránh vòng import.
 */
export let AdminManager = null;

export function setAdminManager(obj) {
  AdminManager = obj;
}
