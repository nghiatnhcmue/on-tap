/**
 * js/auth/teacher-assignments.js — phần `AuthTeacherAssignments` của Auth (ghép tại js/auth.js).
 * Phương thức dùng `this` = Auth, gọi chéo được sang các phần khác.
 */
import { Storage } from '../storage.js?v=20261203_334';

export const AuthTeacherAssignments = {
  // --- PHÂN CÔNG GIẢNG DẠY & GIỚI HẠN PHẠM VI GIÁO VIÊN ---
  getTeacherAssignments() {
    if (!this.currentUser) return [];
    return Storage.getTeacherAssignments(this.currentUser.email);
  },

  isTeacherAssigned(school, grade, className) {
    return Storage.isTeacherAssignedToClass(this.currentUser, school, grade, className);
  },

  getAssignedSchools() {
    if (!this.currentUser) return [];
    if (this.isAdmin()) return Object.keys(Storage.getSchoolsData());
    return Storage.getTeacherAssignedSchools(this.currentUser.email);
  },

  getAssignedGrades(school = null) {
    if (!this.currentUser) return ['10', '11', '12'];
    if (this.isAdmin()) return ['10', '11', '12'];
    return Storage.getTeacherAssignedGrades(this.currentUser.email, school);
  },

  getAssignedClasses(school = null, grade = null) {
    if (!this.currentUser) return [];
    if (this.isAdmin()) {
      const schools = Storage.getSchoolsData();
      if (school && schools[school]) {
        if (grade && schools[school].classes?.[grade]) return schools[school].classes[grade];
        return Object.values(schools[school].classes || {}).flat();
      }
      return [];
    }
    return Storage.getTeacherAssignedClasses(this.currentUser.email, school, grade);
  },
};
