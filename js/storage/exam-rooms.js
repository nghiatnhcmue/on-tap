/**
 * js/storage/exam-rooms.js — phần `ExamRoomsStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */
import { STORAGE_KEYS } from './constants.js?v=20261205_338';

function isLegacyDemoRoom(r) {
  return Boolean(r && r.id === 'TIN12-HK1' && r.password === '123' && !r.cloudSyncedAt &&
    r.title === 'Kiểm tra Giữa kỳ I - Tin học 12');
}

export const ExamRoomsStore = {
  // --- QUẢN LÝ PHÒNG THI / GIAO ĐỀ THI (THỜI GIAN, PASSWORD, CHỐNG GIAN LẬN) ---
  getExamRooms() {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.EXAM_ROOMS);
      // Không còn tạo phòng mẫu 'TIN12-HK1' (mật khẩu "123") trên máy mới: máy giáo viên từng đẩy
      // nó lên Cloud nên phòng mẫu / phòng đã xóa cứ sống lại. Bản mẫu còn sót (chưa từng lên
      // Cloud, đúng nội dung mẫu) được lọc bỏ.
      const list = data ? JSON.parse(data) : [];
      return Array.isArray(list) ? list.filter(r => !isLegacyDemoRoom(r)) : [];
    } catch (e) {
      console.error('Error loading exam rooms', e);
      return [];
    }
  },

  getExamRoom(roomId) {
    if (!roomId) return null;
    const rooms = this.getExamRooms();
    const cleanId = String(roomId).trim().toUpperCase();
    const compactId = cleanId.replace(/[-_\s]/g, '');
    return rooms.find(r => {
      const rId = String(r.id || '').trim().toUpperCase();
      const rPin = String(r.pin || '').trim().toUpperCase();
      return rId === cleanId || rPin === cleanId || rId.replace(/[-_\s]/g, '') === compactId || rPin.replace(/[-_\s]/g, '') === compactId;
    }) || null;
  },

  /** Đánh dấu phòng đã lên Cloud (đồng bộ không đẩy ngược, không coi là phòng tạo offline). */
  markExamRoomCloudSynced(roomId) {
    try {
      const rooms = this.getExamRooms();
      const cleanId = String(roomId || '').trim().toUpperCase();
      const room = rooms.find(r => String(r.id || '').toUpperCase() === cleanId);
      if (!room) return;
      room.cloudSyncedAt = Date.now();
      localStorage.setItem(STORAGE_KEYS.EXAM_ROOMS, JSON.stringify(rooms));
    } catch (e) {}
  },

  saveExamRoom(roomData, skipCloud = false) {
    try {
      const rooms = this.getExamRooms();
      const cleanId = (roomData.id || ('ROOM-' + Math.floor(1000 + Math.random() * 9000))).trim().toUpperCase();
      const existingIdx = rooms.findIndex(r => r.id.toUpperCase() === cleanId);
      
      const newRoom = {
        ...roomData,
        id: cleanId,
        updatedAt: new Date().toISOString()
      };

      if (existingIdx >= 0) {
        rooms[existingIdx] = { ...rooms[existingIdx], ...newRoom };
      } else {
        newRoom.createdDate = new Date().toISOString();
        rooms.unshift(newRoom);
      }

      localStorage.setItem(STORAGE_KEYS.EXAM_ROOMS, JSON.stringify(rooms));
      if (!skipCloud) {
        const cs = this.getCloudSync();
        if (cs && typeof cs.pushRoomToCloud === 'function') {
          cs.pushRoomToCloud(newRoom).catch(() => {});
        }
      }
      return newRoom;
    } catch (e) {
      console.error('Error saving exam room', e);
      return null;
    }
  },

  deleteExamRoom(roomId) {
    try {
      let rooms = this.getExamRooms();
      const cleanId = roomId.trim().toUpperCase();
      rooms = rooms.filter(r => r.id.toUpperCase() !== cleanId);
      localStorage.setItem(STORAGE_KEYS.EXAM_ROOMS, JSON.stringify(rooms));
      const cs = this.getCloudSync();
      if (cs && typeof cs.deleteRoomFromCloud === 'function') {
        cs.deleteRoomFromCloud(cleanId).catch(() => {});
      }
      return true;
    } catch (e) {
      console.error('Error deleting exam room', e);
      return false;
    }
  },

  validateRoomAccess(roomId, enteredPassword, user = null) {
    const room = this.getExamRoom(roomId);
    if (!room) {
      return {
        valid: false,
        reason: 'NOT_FOUND',
        message: 'Mã phòng thi không tồn tại trong hệ thống! Em vui lòng kiểm tra lại mã phòng hoặc mã PIN do Thầy/Cô cung cấp nhé.'
      };
    }

    if (room.isDeleted || room.status === 'closed' || room.status === 'archived') {
      return {
        valid: false,
        room,
        reason: 'CLOSED',
        message: `Phòng thi [${room.title || room.id}] hiện đã đóng hoặc chưa được Thầy/Cô mở!\nEm hãy liên hệ với Thầy/Cô phụ trách để biết thời gian mở phòng thi nhé.`
      };
    }

    const isPrivileged = !!(user && (user.role === 'admin' || user.role === 'teacher'));

    // 1. Kiểm tra mật khẩu (nếu phòng có cài mật khẩu và người vào không phải Admin/GV)
    if (!isPrivileged) {
      if (room.hasPassword && !(room.password && room.password.trim() !== '')) {
        return {
          valid: false,
          room,
          reason: 'SERVER_REQUIRED',
          message: 'Phòng thi có mật khẩu bảo mật cần được xác thực trực tiếp qua máy chủ. Em vui lòng kiểm tra mạng và thử lại!'
        };
      }
      if (room.password && room.password.trim() !== '') {
        if (!enteredPassword || enteredPassword.trim() !== room.password.trim()) {
          return {
            valid: false,
            room,
            reason: 'WRONG_PASSWORD',
            message: 'Mật khẩu vào phòng thi chưa chính xác! Vui lòng hỏi lại Giáo viên phụ trách.'
          };
        }
      }
    }

    // Nếu là Quản trị viên (Admin) hoặc Giáo viên (GV) -> Cho phép vào thẳng mọi phòng thi để kiểm tra/giám sát
    if (isPrivileged) {
      return {
        valid: true,
        room,
        reason: 'OK',
        message: 'Hợp lệ'
      };
    }

    // 2. Kiểm tra khung thời gian
    const now = new Date();
    if (room.startTime) {
      const start = new Date(room.startTime);
      if (now < start) {
        return {
          valid: false,
          room,
          reason: 'NOT_STARTED',
          message: `Phòng thi chưa đến giờ mở đề!\nThời gian mở thi: ${start.toLocaleString('vi-VN')}`,
          startTime: start
        };
      }
    }

    if (room.endTime) {
      const end = new Date(room.endTime);
      if (now > end) {
        return {
          valid: false,
          room,
          reason: 'EXPIRED',
          message: `Đã hết thời hạn làm bài của phòng thi này!\nThời gian đóng đề: ${end.toLocaleString('vi-VN')}`,
          endTime: end
        };
      }
    }

    // 3. Kiểm tra Giới hạn Khối lớp (Target Grade)
    const targetGrade = room.targetGrade || room.grade;
    if (user && targetGrade && targetGrade !== 'all') {
      if (user.grade && user.grade !== targetGrade) {
        return {
          valid: false,
          room,
          reason: 'GRADE_MISMATCH',
          message: `Bài thi này chỉ dành cho học sinh Khối ${targetGrade}!\n(Hồ sơ hiện tại của bạn là Khối ${user.grade || 'khác'}).`
        };
      }
    }

    // 4. Kiểm tra Giới hạn Trường học (Target School)
    if (user && room.targetSchool && room.targetSchool !== 'all') {
      const studentSchool = (user.school || '').trim().toLowerCase();
      const targetSchool = room.targetSchool.trim().toLowerCase();
      const isMatch = studentSchool.includes(targetSchool) || targetSchool.includes(studentSchool);
      if (!isMatch) {
        return {
          valid: false,
          room,
          reason: 'SCHOOL_MISMATCH',
          message: `Bài thi này được giao riêng cho trường: ${room.targetSchool}!\n(Trường hiện tại của bạn: ${user.school || 'Chưa cập nhật'}).`
        };
      }
    }

    // 5. Kiểm tra Giới hạn Lớp học (Target Class / Classes)
    const targetClass = room.targetClass || room.targetClasses;
    if (user && targetClass && targetClass !== 'all') {
      const studentClass = (user.className || '').trim().toUpperCase();
      let isAllowed = false;
      if (Array.isArray(targetClass)) {
        isAllowed = targetClass.some(c => c.trim().toUpperCase() === studentClass);
      } else if (typeof targetClass === 'string') {
        const allowedList = targetClass.split(',').map(c => c.trim().toUpperCase());
        isAllowed = allowedList.includes(studentClass);
      }
      if (!isAllowed) {
        const classNames = Array.isArray(targetClass) ? targetClass.join(', ') : targetClass;
        return {
          valid: false,
          room,
          reason: 'CLASS_MISMATCH',
          message: `Bài thi này được giao riêng cho lớp: ${classNames}!\n(Lớp hiện tại của bạn: ${user.className || 'Chưa cập nhật'}).`
        };
      }
    }

    return {
      valid: true,
      room,
      reason: 'OK',
      message: 'Hợp lệ'
    };
  },
};
