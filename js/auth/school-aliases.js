/**
 * js/auth/school-aliases.js — phần `AuthSchoolAliases` của Auth (ghép tại js/auth.js).
 * Phương thức dùng `this` = Auth, gọi chéo được sang các phần khác.
 */
import { Storage } from '../storage.js?v=20261130_319';
import { escapeHtml } from '../utils.js?v=20261130_319';
import { SCHOOLS_DATA } from '../auth/shared.js?v=20261130_319';

export const AuthSchoolAliases = {
  normalizeSchoolName(schoolName) {
    if (!schoolName) return '';
    const clean = schoolName.trim().toLowerCase();
    const schoolsObj = (typeof Storage !== 'undefined' && Storage.getSchoolsData) ? Storage.getSchoolsData() : (typeof SCHOOLS_DATA !== 'undefined' ? SCHOOLS_DATA : {});

    // 1. So khớp chính xác
    for (const [key, data] of Object.entries(schoolsObj)) {
      if (key.toLowerCase() === clean) return key;
      if (data.name && data.name.toLowerCase() === clean) return key;
    }

    // 2. So khớp mờ / bao hàm 2 chiều (ví dụ: 'TT GDNN GDTX Chu' khớp 'TT GDNN GDTX Chu Văn An')
    for (const [key, data] of Object.entries(schoolsObj)) {
      const keyLower = key.toLowerCase();
      if (keyLower.includes(clean) || clean.includes(keyLower)) return key;
      if (data.name) {
        const nameLower = data.name.toLowerCase();
        if (nameLower.includes(clean) || clean.includes(nameLower)) return key;
      }
      if (data.aliases && Array.isArray(data.aliases)) {
        if (data.aliases.some(a => {
          const aLower = String(a).toLowerCase();
          return aLower === clean || aLower.includes(clean) || clean.includes(aLower);
        })) {
          return key;
        }
      }
    }
    return schoolName.trim();
  },

  setupSchoolClassSync({
    schoolSelectId,
    customSchoolInputId,
    gradeSelectId,
    classSelectId,
    customClassInputId,
    initialSchool = '',
    initialGrade = '12',
    initialClass = ''
  }) {
    const schoolSelect = document.getElementById(schoolSelectId);
    const customSchoolInput = document.getElementById(customSchoolInputId);
    const gradeSelect = document.getElementById(gradeSelectId);
    const classSelect = document.getElementById(classSelectId);
    const customClassInput = document.getElementById(customClassInputId);

    if (!schoolSelect || !classSelect) return;

    // 1. Nạp động danh sách các trường học từ Storage.getSchoolsData() để luôn đầy đủ trường mới
    const schoolsObj = Storage.getSchoolsData ? Storage.getSchoolsData() : SCHOOLS_DATA;
    const schoolNames = Object.keys(schoolsObj || {});
    let schoolOptionsHtml = `<option value="">-- Chọn trường học --</option>`;
    schoolNames.forEach(sName => {
      schoolOptionsHtml += `<option value="${escapeHtml(sName)}">${escapeHtml(sName)}</option>`;
    });
    schoolOptionsHtml += `<option value="__other__">Trường khác (Tự nhập)...</option>`;
    schoolSelect.innerHTML = schoolOptionsHtml;

    let isInternalUpdate = false;

    const renderClassDropdown = (preferredClass = '', allowCustomFallback = false) => {
      const selectedSchool = schoolSelect.value;
      const selectedGrade = gradeSelect ? gradeSelect.value : '12';

      if (!selectedSchool) {
        classSelect.innerHTML = `<option value="">-- Vui lòng chọn trường trước --</option>`;
        if (customClassInput) customClassInput.classList.add('hidden');
        return;
      }

      if (selectedSchool === '__other__') {
        if (customSchoolInput) customSchoolInput.classList.remove('hidden');
        classSelect.innerHTML = `
          <option value="">-- Tự nhập tên lớp bên dưới --</option>
          <option value="__other__" selected>Lớp khác (Tự nhập)...</option>
        `;
        if (customClassInput) {
          customClassInput.classList.remove('hidden');
          if (preferredClass && preferredClass !== '__other__') {
            customClassInput.value = preferredClass;
          }
        }
        return;
      }

      if (customSchoolInput) customSchoolInput.classList.add('hidden');

      const schoolInfo = SCHOOLS_DATA[selectedSchool];
      if (!schoolInfo) {
        classSelect.innerHTML = `<option value="">-- Vui lòng chọn trường trước --</option>`;
        return;
      }

      const gradeClasses = schoolInfo.classes[selectedGrade] || [];
      const allSchoolClasses = Object.entries(schoolInfo.classes).flatMap(([g, cls]) => cls.map(c => ({ grade: g, name: c })));

      let html = `<option value="">-- Chọn lớp học --</option>`;

      if (gradeClasses.length > 0) {
        html += `<optgroup label="Lớp thuộc Khối ${escapeHtml(selectedGrade)}">`;
        gradeClasses.forEach(cls => {
          html += `<option value="${escapeHtml(cls)}">${escapeHtml(cls)}</option>`;
        });
        html += `</optgroup>`;
      }

      const otherClasses = allSchoolClasses.filter(c => c.grade !== selectedGrade);
      if (otherClasses.length > 0) {
        html += `<optgroup label="Các lớp khối khác (${escapeHtml(selectedSchool)})">`;
        otherClasses.forEach(c => {
          html += `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)} (Khối ${escapeHtml(c.grade)})</option>`;
        });
        html += `</optgroup>`;
      }

      html += `<option value="__other__">Lớp khác (Tự nhập)...</option>`;
      classSelect.innerHTML = html;

      const target = preferredClass || '';
      const hasTarget = Boolean(target && allSchoolClasses.some(c => c.name === target));

      if (hasTarget) {
        classSelect.value = target;
        classSelect.dataset.prevClass = target;
        if (customClassInput) customClassInput.classList.add('hidden');
      } else if (allowCustomFallback && target && target !== '__other__') {
        classSelect.value = '__other__';
        if (customClassInput) {
          customClassInput.classList.remove('hidden');
          customClassInput.value = target;
        }
      } else if (gradeClasses.length > 0) {
        classSelect.value = gradeClasses[0];
        classSelect.dataset.prevClass = gradeClasses[0];
        if (customClassInput) customClassInput.classList.add('hidden');
      } else if (allSchoolClasses.length > 0) {
        classSelect.value = allSchoolClasses[0].name;
        classSelect.dataset.prevClass = allSchoolClasses[0].name;
        if (customClassInput) customClassInput.classList.add('hidden');
      } else {
        classSelect.value = '__other__';
        if (customClassInput) customClassInput.classList.remove('hidden');
      }
    };

    schoolSelect.onchange = () => {
      classSelect.dataset.prevClass = '';
      if (schoolSelect.value === '__other__') {
        if (customSchoolInput) {
          customSchoolInput.classList.remove('hidden');
          customSchoolInput.focus();
        }
        renderClassDropdown('__other__', true);
      } else {
        if (customSchoolInput) customSchoolInput.classList.add('hidden');
        if (customClassInput) customClassInput.classList.add('hidden');
        renderClassDropdown('', false);
      }
    };

    if (gradeSelect) {
      gradeSelect.onchange = () => {
        if (!isInternalUpdate && schoolSelect.value && schoolSelect.value !== '__other__') {
          classSelect.dataset.prevClass = '';
          if (customClassInput) customClassInput.classList.add('hidden');
          renderClassDropdown('', false);
        }
      };
    }

    classSelect.onchange = () => {
      const val = classSelect.value;
      classSelect.dataset.prevClass = val;

      if (val === '__other__') {
        if (customClassInput) {
          customClassInput.classList.remove('hidden');
          customClassInput.focus();
        }
      } else {
        if (customClassInput) customClassInput.classList.add('hidden');

        let detectedGrade = null;
        if (/^10/.test(val)) detectedGrade = '10';
        else if (/^11/.test(val)) detectedGrade = '11';
        else if (/^12/.test(val)) detectedGrade = '12';

        if (detectedGrade && gradeSelect && gradeSelect.value !== detectedGrade) {
          isInternalUpdate = true;
          gradeSelect.value = detectedGrade;
          renderClassDropdown(val, false);
          isInternalUpdate = false;
        }
      }
    };

    // Áp dụng trạng thái ban đầu
    classSelect.dataset.prevClass = initialClass || '';
    if (initialSchool) {
      const stdSchool = this.normalizeSchoolName(initialSchool);
      const schoolsObj = (typeof Storage !== 'undefined' && Storage.getSchoolsData) ? Storage.getSchoolsData() : SCHOOLS_DATA;
      if (schoolsObj && schoolsObj[stdSchool]) {
        schoolSelect.value = stdSchool;
        if (customSchoolInput) customSchoolInput.classList.add('hidden');
      } else {
        schoolSelect.value = '__other__';
        if (customSchoolInput) {
          customSchoolInput.classList.remove('hidden');
          customSchoolInput.value = initialSchool;
        }
      }
    } else {
      schoolSelect.value = '';
      if (customSchoolInput) customSchoolInput.classList.add('hidden');
    }

    if (gradeSelect && initialGrade) {
      gradeSelect.value = String(initialGrade);
    }

    renderClassDropdown(initialClass, Boolean(initialClass));
  },
};
