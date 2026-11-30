/**
 * js/storage/schools.js — phần `SchoolsStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */
import { STORAGE_KEYS, DEFAULT_SCHOOLS_DATA, DEFAULT_SUBJECTS } from './constants.js?v=20261130_321';

export const SchoolsStore = {
  // --- QUẢN LÝ CẤU TRÚC TRƯỜNG HỌC & LỚP THEO KHỐI ---
  getSchoolsData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SCHOOLS_DATA);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
          for (const key of Object.keys(parsed)) {
            if (!parsed[key].classes) parsed[key].classes = { '10': [], '11': [], '12': [] };
            if (!parsed[key].classes['10']) parsed[key].classes['10'] = [];
            if (!parsed[key].classes['11']) parsed[key].classes['11'] = [];
            if (!parsed[key].classes['12']) parsed[key].classes['12'] = [];
            if (!parsed[key].aliases) parsed[key].aliases = [key];
            if (!parsed[key].name) parsed[key].name = key;
          }
          return parsed;
        }
      }
    } catch (e) {
      console.warn('Lỗi đọc schools data từ localStorage:', e);
    }
    return JSON.parse(JSON.stringify(DEFAULT_SCHOOLS_DATA));
  },

  saveSchoolsData(schools) {
    try {
      localStorage.setItem(STORAGE_KEYS.SCHOOLS_DATA, JSON.stringify(schools));
      const sync = this.getCloudSync();
      if (sync && typeof sync.pushSchoolsDataToCloud === 'function') {
        sync.pushSchoolsDataToCloud(schools).catch(() => {});
      }
      return true;
    } catch (e) {
      console.error('Lỗi lưu schools data:', e);
      return false;
    }
  },

  addSchool(schoolKey, schoolName, aliases = []) {
    const key = (schoolKey || '').trim();
    const name = (schoolName || key).trim();
    if (!key) return { success: false, message: 'Mã trường không được để trống' };
    const schools = this.getSchoolsData();
    if (!schools[key]) {
      schools[key] = {
        name: name,
        aliases: Array.from(new Set([key, name, ...(aliases || [])])).filter(Boolean),
        classes: { '10': [], '11': [], '12': [] }
      };
    } else {
      schools[key].name = name;
      if (aliases && aliases.length > 0) {
        schools[key].aliases = Array.from(new Set([...(schools[key].aliases || []), ...aliases])).filter(Boolean);
      }
    }
    this.saveSchoolsData(schools);
    return { success: true, message: `Đã lưu trường [${key}]` };
  },

  deleteSchool(schoolKey) {
    const key = (schoolKey || '').trim();
    const schools = this.getSchoolsData();
    if (schools[key]) {
      delete schools[key];
      this.saveSchoolsData(schools);
      return { success: true, message: `Đã xóa trường [${key}]` };
    }
    return { success: false, message: 'Trường không tồn tại' };
  },

  addClassToSchool(schoolKey, grade, className) {
    const key = (schoolKey || '').trim();
    const g = String(grade).trim();
    const cls = (className || '').trim().toUpperCase();
    if (!key || !g || !cls) return { success: false, message: 'Thông tin lớp không hợp lệ' };
    const schools = this.getSchoolsData();
    if (!schools[key]) return { success: false, message: 'Trường không tồn tại' };
    if (!schools[key].classes) schools[key].classes = { '10': [], '11': [], '12': [] };
    if (!schools[key].classes[g]) schools[key].classes[g] = [];
    if (!schools[key].classes[g].includes(cls)) {
      schools[key].classes[g].push(cls);
      this.saveSchoolsData(schools);
      return { success: true, message: `Đã thêm lớp ${cls} vào ${key} (Khối ${g})` };
    }
    return { success: false, message: `Lớp ${cls} đã tồn tại trong ${key}` };
  },

  deleteClassFromSchool(schoolKey, grade, className) {
    const key = (schoolKey || '').trim();
    const g = String(grade).trim();
    const cls = (className || '').trim().toUpperCase();
    const schools = this.getSchoolsData();
    if (!schools[key] || !schools[key].classes || !schools[key].classes[g]) {
      return { success: false, message: 'Không tìm thấy lớp' };
    }
    schools[key].classes[g] = schools[key].classes[g].filter(c => c !== cls);
    this.saveSchoolsData(schools);
    return { success: true, message: `Đã xóa lớp ${cls}` };
  },

  // --- QUẢN LÝ DANH MỤC MÔN HỌC ---
  getSubjectsList() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SUBJECTS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {
      console.warn('Lỗi đọc subjects list:', e);
    }
    return [...DEFAULT_SUBJECTS];
  },

  saveSubjectsList(list) {
    try {
      const cleanList = Array.from(new Set((list || []).map(s => String(s).trim()).filter(Boolean)));
      if (!cleanList.includes('Tin học')) cleanList.unshift('Tin học');
      localStorage.setItem(STORAGE_KEYS.SUBJECTS, JSON.stringify(cleanList));
      const sync = this.getCloudSync();
      if (sync && typeof sync.pushSubjectsToCloud === 'function') {
        sync.pushSubjectsToCloud(cleanList).catch(() => {});
      }
      return true;
    } catch (e) {
      console.error('Lỗi lưu danh sách môn học:', e);
      return false;
    }
  },

  addSubject(subjectName) {
    const name = (subjectName || '').trim();
    if (!name) return { success: false, message: 'Tên môn học không được để trống' };
    const list = this.getSubjectsList();
    if (!list.includes(name)) {
      list.push(name);
      this.saveSubjectsList(list);
      return { success: true, message: `Đã thêm môn [${name}]` };
    }
    return { success: false, message: 'Môn học đã tồn tại' };
  },

  deleteSubject(subjectName) {
    const name = (subjectName || '').trim();
    if (name === 'Tin học') return { success: false, message: 'Không thể xóa môn Tin học mặc định' };
    const list = this.getSubjectsList();
    const filtered = list.filter(s => s !== name);
    this.saveSubjectsList(filtered);
    return { success: true, message: `Đã xóa môn [${name}]` };
  },

  // --- QUẢN LÝ PHÂN CÔNG GIẢNG DẠY GIÁO VIÊN (TEACHER ASSIGNMENTS) ---
  getAllTeacherAssignments() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.TEACHER_ASSIGNMENTS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (e) {
      console.warn('Lỗi đọc teacher assignments:', e);
    }
    return {};
  },

  saveAllTeacherAssignments(assignments) {
    try {
      localStorage.setItem(STORAGE_KEYS.TEACHER_ASSIGNMENTS, JSON.stringify(assignments || {}));
      const sync = this.getCloudSync();
      if (sync && typeof sync.pushTeacherAssignmentsToCloud === 'function') {
        sync.pushTeacherAssignmentsToCloud(assignments).catch(() => {});
      }
      return true;
    } catch (e) {
      console.error('Lỗi lưu teacher assignments:', e);
      return false;
    }
  },

  getTeacherAssignments(teacherEmail) {
    if (!teacherEmail) return [];
    const emailKey = String(teacherEmail).trim().toLowerCase();
    const all = this.getAllTeacherAssignments();
    return Array.isArray(all[emailKey]) ? all[emailKey] : [];
  },

  saveTeacherAssignments(teacherEmail, assignmentsList) {
    if (!teacherEmail) return false;
    const emailKey = String(teacherEmail).trim().toLowerCase();
    const all = this.getAllTeacherAssignments();
    all[emailKey] = (assignmentsList || []).map(a => ({
      school: String(a.school || '').trim(),
      grade: String(a.grade || '').trim(),
      className: String(a.className || '').trim().toUpperCase(),
      subject: String(a.subject || 'Tin học').trim()
    })).filter(a => a.school && a.grade && a.className);
    return this.saveAllTeacherAssignments(all);
  },

  getTeacherAssignedSchools(teacherEmail) {
    const assignments = this.getTeacherAssignments(teacherEmail);
    return Array.from(new Set(assignments.map(a => a.school).filter(Boolean)));
  },

  getTeacherAssignedGrades(teacherEmail, school = null) {
    let assignments = this.getTeacherAssignments(teacherEmail);
    if (school && school !== 'all') {
      assignments = assignments.filter(a => a.school === school);
    }
    return Array.from(new Set(assignments.map(a => String(a.grade)).filter(Boolean))).sort();
  },

  getTeacherAssignedClasses(teacherEmail, school = null, grade = null) {
    let assignments = this.getTeacherAssignments(teacherEmail);
    if (school && school !== 'all') {
      assignments = assignments.filter(a => a.school === school);
    }
    if (grade && grade !== 'all') {
      assignments = assignments.filter(a => String(a.grade) === String(grade));
    }
    return Array.from(new Set(assignments.map(a => a.className).filter(Boolean))).sort();
  },

  isTeacherAssignedToClass(userOrEmail, school, grade, className) {
    let email = '';
    if (typeof userOrEmail === 'object' && userOrEmail) {
      if (userOrEmail.role === 'admin') return true;
      email = userOrEmail.email;
    } else {
      email = String(userOrEmail || '');
    }
    if (!email) return false;

    const all = this.getAllTeacherAssignments();
    const emailKey = email.trim().toLowerCase();
    if (!all[emailKey] || all[emailKey].length === 0) {
      return true;
    }

    const assignments = all[emailKey];
    const s = String(school || '').trim();
    const g = String(grade || '').trim();
    const c = String(className || '').trim().toUpperCase();

    return assignments.some(a => {
      const matchSchool = (a.school === 'all' || !s || s === 'all' || a.school === s);
      const matchGrade = (a.grade === 'all' || !g || g === 'all' || String(a.grade) === g);
      const matchClass = (a.className === 'all' || !c || c === 'all' || a.className === c);
      return matchSchool && matchGrade && matchClass;
    });
  },
};
