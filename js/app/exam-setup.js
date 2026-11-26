/**
 * js/app/exam-setup.js — nhóm phương thức `AppExamSetup` của class App (mixin vào App.prototype tại js/app.js).
 */
import { Storage } from '../storage.js?v=20261126_312';
import { Exam } from '../exam.js?v=20261126_312';
import { Auth } from '../auth.js?v=20261126_312';
import { escapeHtml } from '../utils.js?v=20261126_312';
import { CloudSync } from '../cloud-sync.js?v=20261126_312';
import { getLevelLabel } from '../core/question.js?v=20261126_312';
import { alertDialog, confirmDialog } from '../ui/dialog.js?v=20261126_312';

export const AppExamSetup = {
  renderMockExamSetup() {
    const gradeSelect = document.getElementById('exam-cfg-grade');
    if (gradeSelect) {
      gradeSelect.value = this.currentGrade;
      gradeSelect.onchange = (e) => {
        this.populateExamSetupDropdowns(e.target.value);
      };
    }

    const getExamShuffleConfig = () => {
      return {
        shuffleQuestions: true,
        shuffleOptions: true,
        antiCheat: {
          enabled: true,
          maxViolations: 3,
          enforceFullscreen: true,
          preventTabSwitch: true,
          disableCopyPaste: true,
          blockDevTools: true,
          detectSplitScreen: true
        }
      };
    };

    // Chuyển đổi giữa 4 chế độ tạo đề thi thử (Tabs)
    const modeTabs = document.querySelectorAll('[data-exam-tab]');
    const panels = {
      bgd: document.getElementById('panel-exam-bgd'),
      topic: document.getElementById('panel-exam-topic'),
      lesson: document.getElementById('panel-exam-lesson'),
      matrix: document.getElementById('panel-exam-matrix')
    };

    modeTabs.forEach(tab => {
      tab.onclick = () => {
        const targetMode = tab.getAttribute('data-exam-tab');
        modeTabs.forEach(t => {
          const isSelected = (t === tab);
          t.classList.toggle('border-blue-600', isSelected);
          t.classList.toggle('bg-blue-50/60', isSelected);
          t.classList.toggle('dark:bg-blue-950/40', isSelected);
          t.classList.toggle('ring-2', isSelected);
          t.classList.toggle('ring-blue-500/20', isSelected);
          t.classList.toggle('shadow-sm', isSelected);

          t.classList.toggle('border-slate-200', !isSelected);
          t.classList.toggle('dark:border-slate-700', !isSelected);
          t.classList.toggle('bg-white', !isSelected);
          t.classList.toggle('dark:bg-slate-800/80', !isSelected);

          const badge = t.querySelector('.mode-badge');
          if (badge) {
            badge.classList.toggle('bg-blue-600', isSelected);
            badge.classList.toggle('text-white', isSelected);
            badge.classList.toggle('bg-slate-100', !isSelected);
            badge.classList.toggle('dark:bg-slate-700', !isSelected);
            badge.classList.toggle('text-slate-600', !isSelected);
            badge.classList.toggle('dark:text-slate-300', !isSelected);
          }
        });

        Object.keys(panels).forEach(key => {
          if (panels[key]) {
            panels[key].classList.toggle('hidden', key !== targetMode);
          }
        });
      };
    });

    const grade = gradeSelect ? gradeSelect.value : this.currentGrade;
    this.populateExamSetupDropdowns(grade);

    // 1. Nút thi Đề chuẩn Bộ GD&ĐT 2025
    const btnStartBgd = document.getElementById('btn-start-bgd-exam');
    if (btnStartBgd) {
      btnStartBgd.onclick = async () => {
        const curGrade = gradeSelect ? gradeSelect.value : this.currentGrade;
        const { shuffleQuestions, shuffleOptions, antiCheat } = getExamShuffleConfig();
        const examCode = String(Math.floor(100 + Math.random() * 900));
        await this.startExam({
          type: 'bgd_2025',
          title: `Đề thi thử Tốt nghiệp THPT 2025 môn Tin học - Khối ${curGrade}`,
          grade: curGrade,
          duration: 50,
          count: 28,
          examCode,
          shuffleQuestions,
          shuffleOptions,
          antiCheat
        });
      };
    }

    // 2. Nút thi Trộn theo Chủ đề
    const btnStartTopic = document.getElementById('btn-start-topic-exam');
    if (btnStartTopic) {
      btnStartTopic.onclick = async () => {
        const curGrade = gradeSelect ? gradeSelect.value : this.currentGrade;
        const topic = document.getElementById('exam-topic-select')?.value || 'all';
        const count = parseInt(document.getElementById('exam-topic-count')?.value || '20', 10);
        const duration = parseInt(document.getElementById('exam-topic-duration')?.value || '30', 10);
        const customTitle = document.getElementById('exam-topic-custom-title')?.value.trim();
        const title = customTitle || (topic === 'all' ? `Thi thử tổng hợp các chủ đề - Khối ${curGrade}` : `Thi thử ${topic} - Khối ${curGrade}`);
        const { shuffleQuestions, shuffleOptions, antiCheat } = getExamShuffleConfig();
        const examCode = String(Math.floor(100 + Math.random() * 900));

        await this.startExam({
          type: 'by_topic',
          title,
          grade: curGrade,
          topic: topic === 'all' ? null : topic,
          count,
          duration,
          examCode,
          shuffleQuestions,
          shuffleOptions,
          antiCheat
        });
      };
    }

    // 3. Nút thi Trộn theo Bài học (1 hoặc nhiều bài, ôn toàn bộ hoặc tùy chọn)
    const btnStartLesson = document.getElementById('btn-start-lesson-exam');
    if (btnStartLesson) {
      btnStartLesson.onclick = async () => {
        const curGrade = gradeSelect ? gradeSelect.value : this.currentGrade;
        const isSingleMode = this.lessonSubMode !== 'multi';
        const { shuffleQuestions, shuffleOptions, antiCheat } = getExamShuffleConfig();
        const examCode = String(Math.floor(100 + Math.random() * 900));
        const rawCount = document.getElementById('exam-lesson-count')?.value || 'all';
        const count = (rawCount === 'all') ? 'all' : parseInt(rawCount, 10);
        const duration = parseInt(document.getElementById('exam-lesson-duration')?.value || '15', 10);
        const excludeMastered = !!document.getElementById('exam-lesson-exclude-mastered')?.checked;
        const customTitle = document.getElementById('exam-lesson-custom-title')?.value.trim();

        if (count === 0) {
          alertDialog('Không còn câu hỏi nào phù hợp với bộ lọc (tất cả câu đã làm đúng)! Hãy bỏ chọn "Bỏ qua các câu đã làm đúng" hoặc bấm "Ôn lại từ đầu".');
          return;
        }

        if (isSingleMode) {
          const topic = document.getElementById('exam-lesson-topic-select')?.value;
          const lesson = document.getElementById('exam-lesson-select')?.value;

          if (!topic) {
            alertDialog('Vui lòng chọn Chủ đề trước!');
            document.getElementById('exam-lesson-topic-select')?.focus();
            return;
          }
          if (!lesson) {
            alertDialog('Vui lòng chọn Bài học cụ thể cần ôn luyện!');
            document.getElementById('exam-lesson-select')?.focus();
            return;
          }

          const defaultTitle = duration === 0
            ? `Ôn tập toàn bộ: ${lesson} - Khối ${curGrade}`
            : `Thi thử: ${lesson} (${duration} phút) - Khối ${curGrade}`;
          const title = customTitle || defaultTitle;

          await this.startExam({
            type: 'by_lesson',
            title,
            grade: curGrade,
            topic,
            lesson,
            count,
            duration,
            excludeMastered,
            examCode,
            shuffleQuestions,
            shuffleOptions,
            antiCheat
          });
        } else {
          // Multi-lessons mode
          const checkedBoxes = Array.from(document.querySelectorAll('#exam-lesson-multi-checklist input[type="checkbox"]:checked'));
          if (checkedBoxes.length === 0) {
            alertDialog('Vui lòng tích chọn ít nhất 1 bài học để tạo đề ôn luyện!');
            return;
          }

          const selectedLessons = checkedBoxes.map(cb => ({
            lesson: cb.value,
            topic: cb.getAttribute('data-topic')
          }));

          const defaultTitle = duration === 0
            ? `Ôn tập tổng hợp ${selectedLessons.length} bài học - Khối ${curGrade}`
            : `Thi thử tổng hợp ${selectedLessons.length} bài học (${duration} phút) - Khối ${curGrade}`;
          const title = customTitle || defaultTitle;

          await this.startExam({
            type: 'by_lesson',
            title,
            grade: curGrade,
            selectedLessons,
            count,
            duration,
            excludeMastered,
            examCode,
            shuffleQuestions,
            shuffleOptions,
            antiCheat
          });
        }
      };
    }

    // 4. Nút thi Ma trận tự do
    const btnStartMatrix = document.getElementById('btn-start-matrix-exam');
    if (btnStartMatrix) {
      btnStartMatrix.onclick = async () => {
        const curGrade = gradeSelect ? gradeSelect.value : this.currentGrade;
        const level = document.getElementById('exam-matrix-level')?.value || 'all';
        const count = parseInt(document.getElementById('exam-matrix-count')?.value || '30', 10);
        const duration = parseInt(document.getElementById('exam-matrix-duration')?.value || '45', 10);

        const levelSuffix = ['1', '2', '3', '4', 'DS'].includes(level) ? ` (${getLevelLabel(level)})` : '';
        const title = `Thi thử Tin học ${duration} phút - Khối ${curGrade}${levelSuffix}`;
        const { shuffleQuestions, shuffleOptions, antiCheat } = getExamShuffleConfig();
        const examCode = String(Math.floor(100 + Math.random() * 900));

        await this.startExam({
          type: 'custom',
          title,
          grade: curGrade,
          level,
          count,
          duration,
          examCode,
          shuffleQuestions,
          shuffleOptions,
          antiCheat
        });
      };
    }
  },

  // Hàm điền dữ liệu Chủ đề & Bài học theo Khối
  populateExamSetupDropdowns(grade) {
    if (!this.manifest || !this.manifest.grades[grade]) return;
    const gradeData = this.manifest.grades[grade];
    const topics = Object.keys(gradeData.topics || {});

    // 1. Panel Theo Chủ đề
    const topicSelect = document.getElementById('exam-topic-select');
    if (topicSelect) {
      let tHtml = `<option value="all">-- Tất cả các chủ đề trong Khối ${grade} (${gradeData.total} câu) --</option>`;
      topics.forEach(t => {
        tHtml += `<option value="${escapeHtml(t)}">${escapeHtml(t)} (${gradeData.topics[t].total} câu)</option>`;
      });
      topicSelect.innerHTML = tHtml;
    }

    // 2. Panel Theo Bài học (1 bài hoặc kết hợp nhiều bài)
    this.setupLessonExamUI(grade, gradeData);

    // 3. Cập nhật mã đề thi ngẫu nhiên gợi ý
    const bgdCodeEl = document.getElementById('bgd-suggested-code');
    if (bgdCodeEl) {
      bgdCodeEl.textContent = `Mã đề ${Math.floor(100 + Math.random() * 900)}`;
    }
  },


  // Quản lý toàn bộ giao diện và logic Panel Luyện Theo Bài Học (1 bài hoặc nhiều bài, ôn toàn bộ, loại trừ câu đã làm đúng)
  setupLessonExamUI(grade, gradeData) {
    this.lessonSubMode = this.lessonSubMode || 'single';
    const topics = Object.keys(gradeData.topics || {});

    const btnSingle = document.getElementById('btn-lesson-mode-single');
    const btnMulti = document.getElementById('btn-lesson-mode-multi');
    const singleBox = document.getElementById('lesson-submode-single-box');
    const multiBox = document.getElementById('lesson-submode-multi-box');
    const topicSelect = document.getElementById('exam-lesson-topic-select');
    const lessonSelect = document.getElementById('exam-lesson-select');
    const multiTopicFilter = document.getElementById('exam-lesson-multi-topic-filter');
    const multiChecklist = document.getElementById('exam-lesson-multi-checklist');
    const btnCheckAll = document.getElementById('btn-lesson-multi-check-all');
    const btnUncheckAll = document.getElementById('btn-lesson-multi-uncheck-all');
    const multiSummaryText = document.getElementById('lesson-multi-summary-text');
    const excludeMasteredCb = document.getElementById('exam-lesson-exclude-mastered');
    const btnResetProgress = document.getElementById('btn-reset-lesson-progress');
    const masteredStatsText = document.getElementById('lesson-mastered-stats-text');
    const remainingStatsText = document.getElementById('lesson-remaining-stats-text');
    const progressBar = document.getElementById('lesson-mastered-progress-bar');
    const countSelect = document.getElementById('exam-lesson-count');

    // Helper: Cập nhật dropdown số lượng câu hỏi
    const updateCountDropdown = (availableCount, totalCount) => {
      if (!countSelect) return;
      if (availableCount <= 0) {
        countSelect.innerHTML = `<option value="0">Tất cả câu hỏi đã làm đúng! Bấm "Ôn lại từ đầu" để làm lại</option>`;
        return;
      }
      let html = `<option value="all" selected>Toàn bộ câu hỏi (${availableCount} câu - Ôn trọn vẹn)</option>`;
      const steps = [10, 15, 20, 25, 30, 40, 50, 60, 80, 100];
      steps.forEach(s => {
        if (s < availableCount) {
          html += `<option value="${s}">${s} câu (${s <= 15 ? 'Kiểm tra 15p' : (s <= 25 ? 'Kiểm tra 1 tiết' : 'Luyện đề dài')})</option>`;
        }
      });
      countSelect.innerHTML = html;
    };

    // Helper: Cập nhật thống kê và dropdown cho Single Lesson
    const updateSingleStats = () => {
      const selTopic = topicSelect?.value;
      const selLesson = lessonSelect?.value;
      if (!selTopic || !selLesson || !gradeData.topics[selTopic]?.lessons[selLesson]) {
        if (masteredStatsText) masteredStatsText.textContent = '🎯 Đã nắm vững: 0/0 câu (0%)';
        if (remainingStatsText) remainingStatsText.textContent = 'Còn lại: 0 câu cần ôn';
        if (progressBar) progressBar.style.width = '0%';
        if (countSelect) countSelect.innerHTML = `<option value="all">Vui lòng chọn bài học ở trên</option>`;
        return;
      }

      const totalLessonQ = gradeData.topics[selTopic].lessons[selLesson].total || 0;
      const masteredIds = Storage.getMasteredQuestionIds(grade, selTopic, selLesson);
      const masteredCount = masteredIds.size;
      const remainingCount = Math.max(0, totalLessonQ - masteredCount);
      const pct = totalLessonQ > 0 ? Math.round((masteredCount / totalLessonQ) * 100) : 0;

      if (masteredStatsText) masteredStatsText.textContent = `🎯 Đã nắm vững: ${masteredCount}/${totalLessonQ} câu (${pct}%)`;
      if (remainingStatsText) remainingStatsText.textContent = `Còn lại: ${remainingCount} câu cần ôn`;
      if (progressBar) progressBar.style.width = `${pct}%`;

      const isExclude = excludeMasteredCb?.checked;
      const available = isExclude ? remainingCount : totalLessonQ;
      updateCountDropdown(available, totalLessonQ);
    };

    // Helper: Cập nhật thống kê và dropdown cho Multi Lessons
    const updateMultiStats = () => {
      if (!multiChecklist) return;
      const checkedBoxes = Array.from(multiChecklist.querySelectorAll('input[type="checkbox"]:checked'));
      if (checkedBoxes.length === 0) {
        if (multiSummaryText) multiSummaryText.textContent = 'Chưa chọn bài học nào. Vui lòng tích chọn các bài cần ôn.';
        if (masteredStatsText) masteredStatsText.textContent = '🎯 Đã nắm vững: 0/0 câu (0%)';
        if (remainingStatsText) remainingStatsText.textContent = 'Còn lại: 0 câu cần ôn';
        if (progressBar) progressBar.style.width = '0%';
        if (countSelect) countSelect.innerHTML = `<option value="all">Vui lòng tích chọn bài học ở trên</option>`;
        return;
      }

      let totalQ = 0;
      let totalMastered = 0;
      checkedBoxes.forEach(cb => {
        const c = parseInt(cb.getAttribute('data-count') || '0', 10);
        const t = cb.getAttribute('data-topic');
        const l = cb.value;
        totalQ += c;
        const m = Storage.getMasteredQuestionIds(grade, t, l);
        totalMastered += m.size;
      });

      const remainingQ = Math.max(0, totalQ - totalMastered);
      const pct = totalQ > 0 ? Math.round((totalMastered / totalQ) * 100) : 0;

      if (multiSummaryText) multiSummaryText.textContent = `Đã chọn: ${checkedBoxes.length} bài học • Tổng cộng: ${totalQ} câu hỏi`;
      if (masteredStatsText) masteredStatsText.textContent = `🎯 Đã nắm vững: ${totalMastered}/${totalQ} câu (${pct}%)`;
      if (remainingStatsText) remainingStatsText.textContent = `Còn lại: ${remainingQ} câu cần ôn`;
      if (progressBar) progressBar.style.width = `${pct}%`;

      const isExclude = excludeMasteredCb?.checked;
      const available = isExclude ? remainingQ : totalQ;
      updateCountDropdown(available, totalQ);
    };

    // Chuyển đổi tab Single vs Multi
    const switchSubMode = (mode) => {
      this.lessonSubMode = mode;
      const isSingle = (mode === 'single');
      if (singleBox) singleBox.classList.toggle('hidden', !isSingle);
      if (multiBox) multiBox.classList.toggle('hidden', isSingle);

      if (btnSingle) {
        btnSingle.className = isSingle
          ? 'px-3 py-1.5 rounded-lg text-xs font-bold bg-teal-600 text-white shadow-xs transition'
          : 'px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-teal-600 transition';
      }
      if (btnMulti) {
        btnMulti.className = !isSingle
          ? 'px-3 py-1.5 rounded-lg text-xs font-bold bg-teal-600 text-white shadow-xs transition'
          : 'px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-teal-600 transition';
      }

      if (isSingle) {
        updateSingleStats();
      } else {
        updateMultiStats();
      }
    };

    if (btnSingle) btnSingle.onclick = () => switchSubMode('single');
    if (btnMulti) btnMulti.onclick = () => switchSubMode('multi');

    // 1. Setup Single Mode Dropdowns
    if (topicSelect) {
      let ltHtml = `<option value="">-- Vui lòng chọn chủ đề --</option>`;
      topics.forEach(t => {
        ltHtml += `<option value="${escapeHtml(t)}">${escapeHtml(t)} (${gradeData.topics[t].total} câu)</option>`;
      });
      topicSelect.innerHTML = ltHtml;

      topicSelect.onchange = () => {
        const selTopic = topicSelect.value;
        if (!selTopic || !gradeData.topics[selTopic]) {
          lessonSelect.innerHTML = `<option value="">-- Vui lòng chọn chủ đề trước --</option>`;
          lessonSelect.disabled = true;
          updateSingleStats();
          return;
        }
        const lessons = Object.keys(gradeData.topics[selTopic].lessons || {});
        let lHtml = `<option value="">-- Chọn bài học --</option>`;
        lessons.forEach(l => {
          const count = gradeData.topics[selTopic].lessons[l].total;
          lHtml += `<option value="${escapeHtml(l)}">${escapeHtml(l)} (${count} câu)</option>`;
        });
        lessonSelect.innerHTML = lHtml;
        lessonSelect.disabled = false;
        updateSingleStats();
      };
    }

    if (lessonSelect) {
      lessonSelect.onchange = updateSingleStats;
    }

    // 2. Setup Multi Mode Checklist & Filter
    if (multiTopicFilter) {
      let mtfHtml = `<option value="all">Tất cả chủ đề trong Khối ${grade} (${gradeData.total} câu)</option>`;
      topics.forEach(t => {
        mtfHtml += `<option value="${escapeHtml(t)}">${escapeHtml(t)} (${gradeData.topics[t].total} câu)</option>`;
      });
      multiTopicFilter.innerHTML = mtfHtml;

      const renderChecklist = () => {
        if (!multiChecklist) return;
        const filterTopic = multiTopicFilter.value;
        let html = '';

        topics.forEach(t => {
          if (filterTopic !== 'all' && filterTopic !== t) return;
          const lessons = Object.keys(gradeData.topics[t]?.lessons || {});
          if (lessons.length === 0) return;

          html += `
            <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700/60 space-y-1.5">
              <div class="text-[11px] font-bold text-teal-700 dark:text-teal-300 flex items-center justify-between">
                <span><i class="fa-solid fa-folder-open mr-1"></i> ${escapeHtml(t)}</span>
                <span class="text-[10px] text-slate-400 font-normal">${gradeData.topics[t].total} câu</span>
              </div>
              <div class="space-y-1 pl-1">
          `;

          lessons.forEach(l => {
            const count = gradeData.topics[t].lessons[l].total;
            const mastered = Storage.getMasteredQuestionIds(grade, t, l).size;
            const masteredBadge = mastered > 0
              ? `<span class="px-1.5 py-0.5 text-[9px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 rounded">Đã đúng ${mastered}/${count}</span>`
              : '';

            html += `
              <label class="flex items-center justify-between p-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-800 cursor-pointer text-xs transition">
                <div class="flex items-center gap-2 min-w-0 pr-2">
                  <input type="checkbox" name="exam-lesson-multi-item" value="${escapeHtml(l)}" data-topic="${escapeHtml(t)}" data-count="${count}" class="w-4 h-4 rounded text-teal-600 focus:ring-teal-500 cursor-pointer shrink-0" />
                  <span class="font-medium text-slate-700 dark:text-slate-200 truncate">${escapeHtml(l)}</span>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  ${masteredBadge}
                  <span class="text-[10px] font-semibold text-slate-400">${count} câu</span>
                </div>
              </label>
            `;
          });

          html += `
              </div>
            </div>
          `;
        });

        multiChecklist.innerHTML = html;

        // Gắn listener change cho từng checkbox
        multiChecklist.querySelectorAll('input[type="checkbox"]').forEach(cb => {
          cb.onchange = updateMultiStats;
        });
        updateMultiStats();
      };

      multiTopicFilter.onchange = renderChecklist;
      renderChecklist();
    }

    if (btnCheckAll && multiChecklist) {
      btnCheckAll.onclick = () => {
        multiChecklist.querySelectorAll('input[type="checkbox"]').forEach(cb => {
          cb.checked = true;
        });
        updateMultiStats();
      };
    }

    if (btnUncheckAll && multiChecklist) {
      btnUncheckAll.onclick = () => {
        multiChecklist.querySelectorAll('input[type="checkbox"]').forEach(cb => {
          cb.checked = false;
        });
        updateMultiStats();
      };
    }

    // 3. Setup Checkbox Exclude Mastered
    if (excludeMasteredCb) {
      excludeMasteredCb.onchange = () => {
        if (this.lessonSubMode === 'single') {
          updateSingleStats();
        } else {
          updateMultiStats();
        }
      };
    }

    // 4. Setup Nút Reset Tiến Trình Bài Học
    if (btnResetProgress) {
      btnResetProgress.onclick = async () => {
        if (this.lessonSubMode === 'single') {
          const selTopic = topicSelect?.value;
          const selLesson = lessonSelect?.value;
          if (!selTopic || !selLesson) {
            alertDialog('Vui lòng chọn bài học cần đặt lại tiến trình!');
            return;
          }
          if (!await confirmDialog(`Bạn có chắc muốn đặt lại tiến trình nắm vững câu hỏi của "${selLesson}" để ôn lại từ đầu không?`)) {
            return;
          }
          Storage.clearMasteredQuestions(grade, selTopic, selLesson);
          updateSingleStats();
          alertDialog(`Đã đặt lại tiến trình của "${selLesson}" thành công!`);
        } else {
          const checkedBoxes = Array.from(multiChecklist.querySelectorAll('input[type="checkbox"]:checked'));
          if (checkedBoxes.length === 0) {
            alertDialog('Vui lòng chọn các bài học cần đặt lại tiến trình!');
            return;
          }
          if (!await confirmDialog(`Bạn có chắc muốn đặt lại tiến trình câu hỏi của ${checkedBoxes.length} bài học đã chọn để ôn lại từ đầu không?`)) {
            return;
          }
          checkedBoxes.forEach(cb => {
            const t = cb.getAttribute('data-topic');
            const l = cb.value;
            Storage.clearMasteredQuestions(grade, t, l);
          });
          if (multiTopicFilter) multiTopicFilter.dispatchEvent(new Event('change'));
          updateMultiStats();
          alertDialog(`Đã đặt lại tiến trình của ${checkedBoxes.length} bài học thành công!`);
        }
      };
    }

    // Thiết lập trạng thái ban đầu
    switchSubMode(this.lessonSubMode);
  },

  // --- EXAM SETUP VIEW (PHÒNG KIỂM TRA TRỰC TUYẾN - CHỈ HIỆN KIỂM TRA CHÍNH THỨC) ---
  renderExamSetup() {
    // 1. Hiển thị banner khôi phục bài thi đang làm dở (nếu có)
    const recoveryBannerEl = document.getElementById('active-exam-recovery-banner');
    if (recoveryBannerEl) {
      const activeSession = Storage.getActiveExamSession();
      recoveryBannerEl.innerHTML = activeSession ? this.getActiveSessionBannerHtml(activeSession) : '';
      this.bindActiveSessionBannerEvents(recoveryBannerEl);
    }

    // 2. Nút Bắt đầu vào phòng kiểm tra của lớp
    const btnEnterRoom = document.getElementById('btn-enter-room-exam');
    if (btnEnterRoom) {
      btnEnterRoom.onclick = async () => {
        const roomIdInput = document.getElementById('input-enter-room-id');
        const pwdInput = document.getElementById('input-enter-room-pwd');
        const rawCode = roomIdInput ? roomIdInput.value : '';
        const roomId = String(rawCode || '').trim().toUpperCase();
        const pwd = pwdInput ? pwdInput.value.trim() : '';

        if (!roomId) {
          alertDialog('Em vui lòng nhập Mã bài kiểm tra hoặc mã PIN do Thầy/Cô cung cấp nhé!');
          roomIdInput?.focus();
          return;
        }

        if (CloudSync.isConfigured()) {
          try {
            await CloudSync.fetchRoomFromCloud(roomId);
          } catch (e) {}
        }

        const access = Storage.validateRoomAccess(roomId, pwd, Auth.currentUser);
        if (!access.valid) {
          alertDialog(`⚠️ KHÔNG THỂ VÀO KIỂM TRA:\n${access.message}`);
          return;
        }

        const room = access.room;

        await this.startExam({
          type: room.type || 'bgd_2025',
          title: room.title,
          grade: room.grade,
          duration: room.duration || 50,
          roomId: room.id,
          roomTitle: room.title,
          topic: room.topic || null,
          lesson: room.lesson || null,
          contentScope: room.contentScope || (room.fixedQuestions?.length ? 'questions' : (room.selectedLessons?.length ? 'custom' : 'all')),
          selectedTopics: room.selectedTopics || null,
          selectedLessons: room.selectedLessons || null,
          fixedQuestions: room.fixedQuestions || null,
          count: room.questionCount || (room.fixedQuestions?.length || (room.type === 'bgd_2025' ? 28 : 30)),
          shuffleQuestions: room.shuffleQuestions ?? true,
          shuffleOptions: room.shuffleOptions ?? true,
          examCode: room.randomExamCode ? String(Math.floor(100 + Math.random() * 900)) : (room.examCode || '101'),
          antiCheat: room.antiCheat || { enabled: false },
          resultDisplayMode: room.resultDisplayMode || 'both'
        });
      };
    }

    // 3. Hiển thị danh sách các bài kiểm tra được giao của lớp
    this.renderExamSetupAssignedTasks();
  },

  // --- DANH SÁCH BÀI KIỂM TRA ĐƯỢC GIAO TẠI TAB KIỂM TRA ---
  renderExamSetupAssignedTasks() {
    const container = document.getElementById('exam-setup-assigned-tasks-container');
    if (!container) return;

    const user = Auth.getCurrentUser();
    const isStudent = Auth.isStudent();
    const isTeacher = Auth.isTeacher() || Auth.isAdmin();

    if (!Auth.isLoggedIn()) {
      container.innerHTML = `
        <div class="p-6 rounded-3xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-center">
          <p class="text-xs text-slate-500 dark:text-slate-400">Đăng nhập tài khoản học sinh để xem các bài kiểm tra được Giáo viên giao cho lớp bạn.</p>
        </div>
      `;
      return;
    }

    const rooms = Storage.getExamRooms();
    const history = isStudent ? Storage.getUserExamHistory(user) : Storage.getExamHistory();
    const now = new Date();

    const matchingRooms = rooms.filter(room => {
      if (isTeacher) return true;
      const matchGrade = (!room.grade || room.grade === user?.grade);
      const matchSchool = (room.targetSchool === 'all' || !room.targetSchool || (user?.school && room.targetSchool.toLowerCase() === user.school.toLowerCase()));
      const matchClass = (room.targetClass === 'all' || !room.targetClass || (user?.className && room.targetClass.toLowerCase() === user.className.toLowerCase()));
      return matchGrade && matchSchool && matchClass;
    });

    if (matchingRooms.length === 0) {
      container.innerHTML = `
        <div class="p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-center space-y-3">
          <div class="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xl mx-auto shadow-sm">
            <i class="fa-solid fa-clipboard-check"></i>
          </div>
          <h4 class="text-sm font-bold text-slate-800 dark:text-white">Hiện tại chưa có bài kiểm tra mới nào được giao cho lớp ${escapeHtml(user?.className || '')}</h4>
          <p class="text-xs text-slate-400 max-w-md mx-auto">Khi Thầy/Cô tạo bài kiểm tra cho lớp, danh sách sẽ hiển thị ngay tại đây. Em có thể sang tab Ôn tập để tự ôn luyện kiến thức hoặc tự thi thử nhé!</p>
          <div class="pt-2 flex flex-wrap items-center justify-center gap-2">
            <button type="button" onclick="window.openEditProfileModal()" class="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-xs font-bold transition">
              <i class="fa-solid fa-pen-to-square mr-1"></i> Đổi Lớp / Trường (${escapeHtml(user?.className || '')})
            </button>
            <button type="button" data-tab-target="practice" class="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition shadow-sm">
              <i class="fa-solid fa-book-open mr-1"></i> Sang Tab Ôn Tập & Tự Thi Thử
            </button>
          </div>
        </div>
      `;
      container.querySelector('[data-tab-target="practice"]')?.addEventListener('click', () => {
        this.switchTab('practice');
      });
      return;
    }

    const categorized = matchingRooms.map(room => {
      const record = history.find(h => h.roomId === room.id);
      let status = 'pending';
      const start = room.startTime ? new Date(room.startTime) : null;
      const end = room.endTime ? new Date(room.endTime) : null;

      if (record) {
        status = 'completed';
      } else if (start && now < start) {
        status = 'upcoming';
      } else if (end && now > end) {
        status = 'expired';
      } else {
        status = 'pending';
      }

      return { room, record, status, start, end };
    });

    const statusPriority = { pending: 1, upcoming: 2, completed: 3, expired: 4 };
    categorized.sort((a, b) => statusPriority[a.status] - statusPriority[b.status]);

    container.innerHTML = `
      <div class="space-y-4">
        <div class="flex items-center justify-between pb-1">
          <h3 class="text-sm sm:text-base font-extrabold text-slate-800 dark:text-white flex items-center gap-2">
            <i class="fa-solid fa-list-check text-blue-600"></i> Bài Kiểm Tra Của Lớp Được Giao (${matchingRooms.length})
          </h3>
          <span class="text-xs text-slate-400">Đồng bộ theo Lớp ${escapeHtml(user?.className || '')}</span>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          ${categorized.map(item => this.renderAssignedTaskCard(item)).join('')}
        </div>
      </div>
    `;

    this.bindStudentAssignedTasksEvents(container);
  },

  async startExam(config) {
    // Kiểm tra đăng nhập và hồ sơ học sinh bắt buộc
    if (!Auth.isLoggedIn()) {
      alertDialog('Quy định: Vui lòng đăng nhập bằng Google để hệ thống ghi nhận Họ tên, Lớp và Trường của bạn!');
      document.getElementById('modal-login')?.classList.remove('hidden');
      return;
    }
    if (!Auth.isProfileComplete()) {
      alertDialog('Hồ sơ học sinh chưa hoàn tất! Bạn bắt buộc phải điền Họ và tên, Lớp, Trường để tham gia thi.');
      Auth.openRequiredProfileModal();
      return;
    }

    await this.loadGradeData(config.grade);
    let questions = [...(this.gradeCache[config.grade] || [])];

    // Đối với đề chuẩn Bộ GD&ĐT (BGD 2025): Cần 24 câu MCQ + 4 câu Đúng/Sai.
    // Nếu khối đang chọn thiếu câu Đúng/Sai (ví dụ K11), tự động bổ sung câu Đúng/Sai từ K12/K10.
    if (config.type === 'bgd_2025') {
      const dsCount = questions.filter(q => q.level === 'DS').length;
      if (dsCount < 4) {
        await this.loadGradeData('12');
        const ds12 = (this.gradeCache['12'] || []).filter(q => q.level === 'DS');
        if (ds12.length > 0) {
          questions = [...questions, ...ds12];
        }
      }
    }

    this.switchTab('exam-room');
    const roomEl = document.getElementById('view-exam-room');
    Exam.init(roomEl, questions, this.manifest);
    Exam.generateExam(config);
  },
};
