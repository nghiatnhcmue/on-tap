/**
 * js/storage/accounts.js — phần `AccountsStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */
import { STORAGE_KEYS } from './constants.js?v=20261226_348';

export const AccountsStore = {
  // --- QUẢN LÝ TÀI KHOẢN & PHÂN QUYỀN (ADMIN) ---
  /**
   * Trước đây hàm này gieo sẵn 3 tài khoản (admin / tesths / testgv, mật khẩu 123456,
   * có cả quyền admin) vào MỌI trình duyệt — cửa sau. Nay không gieo tài khoản nào.
   */
  getDefaultTestAccounts() {
    return [];
  },

  /** Nhận diện bản ghi tài khoản mẫu cũ đã bị gieo vào localStorage để loại bỏ. */
  isLegacySeedAccount(acc) {
    return Boolean(acc && ['admin', 'tesths', 'testgv'].includes(String(acc.uid || '').toLowerCase()) &&
      acc.createdAt === '2026-10-30T00:00:00.000Z');
  },

  /** Tài khoản theo Firebase uid (máy giáo viên/admin có danh sách này). Tài khoản Google có `uid` dạng `google_…`, uid Firebase nằm ở `firebaseUid`. */
  getAccountByUid(uid) {
    if (!uid) return null;
    const list = this.getAccountsList();
    return list.find(a => a?.firebaseUid === uid) || list.find(a => a?.uid === uid) || null;
  },

  getAccountsList() {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.ACCOUNTS) || localStorage.getItem('tinhoc_accounts');
      const parsed = data ? JSON.parse(data) : [];
      const list = parsed
        .filter(acc => !this.isLegacySeedAccount(acc))
        .map(acc => {
          if (acc && ('password' in acc || 'passwordHash' in acc || 'pass' in acc)) {
            const { password, passwordHash, pass, ...clean } = acc;
            return clean;
          }
          return acc;
        });
      const hadPasswords = parsed.some(acc => acc && ('password' in acc || 'passwordHash' in acc || 'pass' in acc));
      const defaults = this.getDefaultTestAccounts();
      let changed = list.length !== parsed.length || hadPasswords;
      if (localStorage.getItem('tinhoc_accounts')) {
        localStorage.removeItem('tinhoc_accounts');
        changed = true;
      }
      defaults.forEach(def => {
        const exists = list.some(u =>
          (u.email && u.email.toLowerCase() === def.email.toLowerCase()) ||
          (u.uid && u.uid.toLowerCase() === def.uid.toLowerCase()) ||
          (u.username && u.username.toLowerCase() === def.username.toLowerCase())
        );
        if (!exists) {
          list.push(def);
          changed = true;
        }
      });
      if (changed) {
        localStorage.setItem(STORAGE_KEYS.ACCOUNTS, JSON.stringify(list));
      }
      return list;
    } catch (e) {
      return this.getDefaultTestAccounts();
    }
  },

  saveAccountRecord(user) {
    if (!user) return;
    const identifier = (user.email && user.email.trim()) ? user.email.trim().toLowerCase() : (user.uid || '');
    if (!identifier) return;
    try {
      let list = this.getAccountsList();
      const idx = list.findIndex(u =>
        (u.email && u.email.toLowerCase() === identifier) ||
        (u.uid && u.uid.toLowerCase() === identifier) ||
        (user.username && u.username && u.username.toLowerCase() === user.username.toLowerCase())
      );
      const record = {
        uid: user.uid || (idx >= 0 ? list[idx].uid : ('user_' + Date.now())),
        firebaseUid: user.firebaseUid || (idx >= 0 ? list[idx].firebaseUid : '') || '',
        username: user.username || (idx >= 0 ? list[idx].username : (user.email ? user.email.split('@')[0] : '')),
        email: user.email || (idx >= 0 ? list[idx].email : ''),
        fullName: user.fullName || 'Người dùng',
        grade: user.grade || '12',
        className: user.className || '',
        school: user.school || '',
        avatar: user.avatar || '',
        role: user.role || 'student',
        profileCompleted: Boolean(user.profileCompleted || user.profileUpdatedAt || (idx >= 0 && list[idx].profileCompleted) || (user.school && user.className)),
        firstLoginDone: Boolean(user.firstLoginDone || (idx >= 0 && list[idx].firstLoginDone) || (user.school && user.className) || user.profileCompleted),
        profileUpdatedAt: user.profileUpdatedAt || (idx >= 0 ? list[idx].profileUpdatedAt : null) || null,
        lastActive: user.lastActive || new Date().toISOString()
      };
      if (idx >= 0) {
        list[idx] = { ...list[idx], ...record };
      } else {
        list.unshift(record);
      }
      localStorage.setItem(STORAGE_KEYS.ACCOUNTS, JSON.stringify(list));
      const cs = this.getCloudSync();
      const shouldPushCloud = record.role !== 'student' || record.profileCompleted || Boolean(record.profileUpdatedAt);
      if (cs && typeof cs.pushAccountToCloud === 'function' && shouldPushCloud) {
        cs.pushAccountToCloud(record).catch(() => {});
      }
    } catch (e) {
      console.error('Error saving account record', e);
    }
  },

  updateAccountRole(emailOrUid, newRole) {
    if (!emailOrUid) return false;
    try {
      const target = String(emailOrUid).trim().toLowerCase();
      let list = this.getAccountsList();
      const user = list.find(u =>
        (u.email && u.email.toLowerCase() === target) ||
        (u.uid && u.uid.toLowerCase() === target)
      );
      if (user) {
        user.role = newRole;
        localStorage.setItem(STORAGE_KEYS.ACCOUNTS, JSON.stringify(list));
        const cs = this.getCloudSync();
        if (cs && typeof cs.pushAccountToCloud === 'function') {
          cs.pushAccountToCloud(user).catch(() => {});
        }
      }
      // Cập nhật session hiện tại nếu trùng email hoặc uid
      const currentUserStr = localStorage.getItem('tinhoc_user');
      if (currentUserStr) {
        const cur = JSON.parse(currentUserStr);
        if ((cur.email && cur.email.toLowerCase() === target) || (cur.uid && cur.uid.toLowerCase() === target)) {
          cur.role = newRole;
          localStorage.setItem('tinhoc_user', JSON.stringify(cur));
        }
      }
      return true;
    } catch (e) {
      console.error('Error updating role', e);
      return false;
    }
  },

  updateAccount(emailOrUid, updatedData) {
    if (!emailOrUid || !updatedData) return { success: false, message: 'Thiếu thông tin cập nhật!' };
    try {
      const target = String(emailOrUid).trim().toLowerCase();
      let list = this.getAccountsList();
      const user = list.find(u =>
        (u.email && u.email.toLowerCase() === target) ||
        (u.uid && u.uid.toLowerCase() === target) ||
        (u.username && u.username.toLowerCase() === target)
      );
      if (!user) return { success: false, message: 'Không tìm thấy tài khoản!' };

      if (updatedData.fullName !== undefined) user.fullName = String(updatedData.fullName).trim();
      if (updatedData.email !== undefined && String(updatedData.email).trim()) {
        user.email = String(updatedData.email).trim().toLowerCase();
      }
      if (updatedData.username !== undefined && String(updatedData.username).trim()) {
        user.username = String(updatedData.username).trim().toLowerCase();
      }
      if (updatedData.grade !== undefined) user.grade = String(updatedData.grade).trim();
      if (updatedData.className !== undefined) user.className = String(updatedData.className).trim();
      if (updatedData.school !== undefined) user.school = String(updatedData.school).trim();
      if (updatedData.role !== undefined) user.role = String(updatedData.role).trim();
      delete user.password;
      delete user.passwordHash;
      delete user.pass;
      user.profileCompleted = true;
      user.profileUpdatedAt = new Date().toISOString();
      user.lastActive = new Date().toISOString();

      localStorage.setItem(STORAGE_KEYS.ACCOUNTS, JSON.stringify(list));
      localStorage.setItem('tinhoc_user_accounts', JSON.stringify(list));

      const cs = this.getCloudSync();
      if (cs && typeof cs.pushAccountToCloud === 'function') {
        cs.pushAccountToCloud(user).catch(() => {});
      }

      // Đồng bộ Lớp/Trường/Tên mới sang lịch sử bài thi hiện có trên máy để Sổ điểm & Vinh danh khớp ngay
      try {
        const uEmail = String(user.email || '').trim().toLowerCase();
        const uUid = String(user.uid || '').trim().toLowerCase();
        const uFbUid = String(user.firebaseUid || '').trim().toLowerCase();
        const history = typeof this.getExamHistory === 'function' ? this.getExamHistory() : [];
        let changed = false;
        const nowIso = new Date().toISOString();
        history.forEach(h => {
          if (!h || h.manuallyEditedByTeacher) return;
          const hEmail = String(h.studentEmail || '').trim().toLowerCase();
          const hUid = String(h.uid || h.studentUid || h.firebaseUid || '').trim().toLowerCase();
          const uidMatch = Boolean(hUid && ((uUid && hUid === uUid) || (uFbUid && hUid === uFbUid)));
          if ((uEmail && hEmail === uEmail) || uidMatch) {
            if (user.fullName) h.studentName = user.fullName;
            if (user.className) { h.studentClass = user.className; h.className = user.className; }
            if (user.school) { h.studentSchool = user.school; h.school = user.school; }
            h.updatedAt = nowIso;
            changed = true;
            if (cs && typeof cs.pushExamResultToCloud === 'function') {
              cs.pushExamResultToCloud(h).catch(() => {});
            }
          }
        });
        if (changed && typeof this.setExamHistory === 'function') {
          this.setExamHistory(history);
        }
        if (typeof window !== 'undefined' && window.Leaderboard?.remoteCache?.clear) {
          window.Leaderboard.remoteCache.clear();
        }
      } catch (e) {}

      // Cập nhật session hiện tại nếu tài khoản đang đăng nhập
      const currentUserStr = localStorage.getItem('tinhoc_user');
      if (currentUserStr) {
        try {
          const cur = JSON.parse(currentUserStr);
          if ((cur.email && cur.email.toLowerCase() === target) || (cur.uid && cur.uid.toLowerCase() === target)) {
            const updatedCur = { ...cur, ...user };
            localStorage.setItem('tinhoc_user', JSON.stringify(updatedCur));
          }
        } catch (e) {}
      }

      return { success: true, message: 'Đã cập nhật thông tin tài khoản thành công!', account: user };
    } catch (e) {
      console.error('Error updating account', e);
      return { success: false, message: 'Lỗi khi cập nhật tài khoản: ' + e.message };
    }
  },

  deleteAccount(emailOrUid) {
    if (!emailOrUid) return { success: false, message: 'Thiếu thông tin tài khoản!' };
    try {
      const target = String(emailOrUid).trim().toLowerCase();
      let list = this.getAccountsList();
      const userToDelete = list.find(u =>
        (u.email && u.email.toLowerCase() === target) ||
        (u.uid && u.uid.toLowerCase() === target) ||
        (u.username && u.username.toLowerCase() === target)
      );
      if (!userToDelete) return { success: false, message: 'Không tìm thấy tài khoản!' };

      const filtered = list.filter(u =>
        (u.email && u.email.toLowerCase() === target) ? false :
        (u.uid && u.uid.toLowerCase() === target) ? false :
        (u.username && u.username.toLowerCase() === target) ? false : true
      );

      localStorage.setItem(STORAGE_KEYS.ACCOUNTS, JSON.stringify(filtered));
      localStorage.setItem('tinhoc_user_accounts', JSON.stringify(filtered));

      const cs = this.getCloudSync();
      if (cs && typeof cs.deleteAccountFromCloud === 'function') {
        cs.deleteAccountFromCloud(userToDelete.email || userToDelete.uid || userToDelete.username).catch(() => {});
      }

      return { success: true, message: 'Đã xóa tài khoản thành công!' };
    } catch (e) {
      console.error('Error deleting account', e);
      return { success: false, message: 'Lỗi khi xóa tài khoản: ' + e.message };
    }
  },
};
