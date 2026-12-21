// 2027 산업안전기사 1회차 합격 대시보드 앱 로직
(function () {
  const STORAGE_KEY = "ise_2027_dashboard_v1";

  const defaultState = {
    studyLog: {},          // { "YYYY-MM-DD": minutes }
    dailyActivity: {},     // { "YYYY-MM-DD": { quizSolved: 0, cardsMastered: 0, wrongReviewed: 0 } }
    routineDone: {},       // { "YYYY-MM-DD": { r1: true, ... } }
    weeksDone: {},         // { "1": true, ... }
    topicsDone: {},        // { "s1-0": true, ... }
    masteredCards: {},     // { "fc-101": true, ... }
    quizStats: {},         // { "q-101": { attempts, correct, wrong, nextReview: "YYYY-MM-DD", stage: 0 } }
    customQuestions: [],   // 사용자 직접 추가 CBT 오답 문제
    mockScores: [],        // [{ id, date, title, scores: { s1..s5 }, avg, pass }]
    past5Reads: {},        // { "2026-3": 1, ... } 최근 5년 기출 회차별 회독 횟수
    textbookRead: {}       // { "s1-0": true, ... } 핵심 교재 본문 단원별 정독 완료
  };

  // 단원(topic key)별 자동 진도 연동 매핑 (전 30개 단원 · 100문항 + 30암기카드 100% 연동)
  const TOPIC_LINK_MAP = {
    "s1-0": { q: ["q-109", "q-118"], fc: [] },
    "s1-1": { q: ["q-105", "q-108", "q-113", "q-114", "q-115"], fc: ["fc-104"] },
    "s1-2": { q: ["q-103", "q-104", "q-111", "q-112"], fc: ["fc-103"] },
    "s1-3": { q: ["q-101", "q-102", "q-116", "q-117", "q-120"], fc: ["fc-101", "fc-102"] },
    "s1-4": { q: ["q-106", "q-110"], fc: ["fc-105"] },
    "s1-5": { q: ["q-107", "q-119"], fc: ["fc-106"] },

    "s2-0": { q: ["q-210", "q-216", "q-219"], fc: [] },
    "s2-1": { q: ["q-207", "q-215"], fc: ["fc-206"] },
    "s2-2": { q: ["q-201", "q-202", "q-212", "q-217", "q-220"], fc: ["fc-201", "fc-202"] },
    "s2-3": { q: ["q-203", "q-204", "q-208", "q-209", "q-214"], fc: ["fc-203"] },
    "s2-4": { q: ["q-206", "q-213", "q-218"], fc: ["fc-205"] },
    "s2-5": { q: ["q-205", "q-211"], fc: ["fc-204"] },

    "s3-0": { q: ["q-301", "q-313", "q-314", "q-315", "q-320"], fc: [] },
    "s3-1": { q: ["q-302", "q-311"], fc: ["fc-301"] },
    "s3-2": { q: ["q-303", "q-308", "q-312", "q-317"], fc: ["fc-302", "fc-306"] },
    "s3-3": { q: ["q-307", "q-316"], fc: ["fc-305"] },
    "s3-4": { q: ["q-304", "q-305", "q-306", "q-309", "q-310", "q-318"], fc: ["fc-303", "fc-304"] },
    "s3-5": { q: ["q-319"], fc: [] },

    "s4-0": { q: ["q-408", "q-418"], fc: [] },
    "s4-1": { q: ["q-401", "q-409", "q-417"], fc: ["fc-401"] },
    "s4-2": { q: ["q-402", "q-403", "q-410"], fc: ["fc-402", "fc-403"] },
    "s4-3": { q: ["q-404", "q-411", "q-413", "q-416"], fc: ["fc-405"] },
    "s4-4": { q: ["q-405", "q-406", "q-412", "q-415"], fc: ["fc-404"] },
    "s4-5": { q: ["q-407", "q-414", "q-419", "q-420"], fc: ["fc-406"] },

    "s5-0": { q: ["q-501", "q-502", "q-503", "q-512", "q-516", "q-519"], fc: ["fc-501", "fc-502"] },
    "s5-1": { q: ["q-505", "q-506", "q-509", "q-510"], fc: ["fc-503"] },
    "s5-2": { q: ["q-504", "q-508"], fc: ["fc-504", "fc-506"] },
    "s5-3": { q: ["q-511", "q-514", "q-520"], fc: [] },
    "s5-4": { q: ["q-507", "q-518"], fc: ["fc-505"] },
    "s5-5": { q: ["q-513", "q-515", "q-517"], fc: [] }
  };

  function getTodayActivity() {
    const k = todayStr();
    if (!state.dailyActivity) state.dailyActivity = {};
    if (!state.dailyActivity[k]) state.dailyActivity[k] = { quizSolved: 0, cardsMastered: 0, wrongReviewed: 0 };
    return state.dailyActivity[k];
  }

  function getTopicAutoProgress(topicKey) {
    const link = TOPIC_LINK_MAP[topicKey];
    if (!link) return { total: 0, done: 0, autoDone: false };
    let done = 0;
    const total = link.q.length + link.fc.length;
    link.q.forEach(qid => {
      if (state.quizStats[qid] && state.quizStats[qid].correct > 0) done++;
    });
    link.fc.forEach(fcid => {
      if (state.masteredCards[fcid]) done++;
    });
    return { total, done, autoDone: total > 0 && done >= total };
  }

  function getSubjectAutoPct(subjId) {
    const subQs = window.QUESTIONS.filter(q => q.subject === subjId);
    const subFcs = window.FLASHCARDS.filter(f => f.subject === subjId);
    const total = subQs.length + subFcs.length;
    if (!total) return 0;
    let done = 0;
    subQs.forEach(q => { if (state.quizStats[q.id] && state.quizStats[q.id].correct > 0) done++; });
    subFcs.forEach(f => { if (state.masteredCards[f.id]) done++; });
    return Math.round((done / total) * 100);
  }

  function getWeekAutoProgress(weekNum) {
    if (weekNum >= 1 && weekNum <= 5) {
      const pct = getSubjectAutoPct(`s${weekNum}`);
      return { pct, autoDone: pct >= 80, label: `${weekNum}과목 자동 진도 ${pct}%` };
    }
    const solvedTotal = window.QUESTIONS.filter(q => state.quizStats[q.id] && state.quizStats[q.id].attempts > 0).length;
    const correctTotal = window.QUESTIONS.filter(q => state.quizStats[q.id] && state.quizStats[q.id].correct > 0).length;
    const mocks = state.mockScores.length;
    if (weekNum === 6) {
      const pct = Math.min(100, Math.round(((solvedTotal / 20) * 50) + (Math.min(mocks, 1) * 50)));
      return { pct, autoDone: pct >= 100, label: `문제 ${solvedTotal}/20 + 모의고사 ${Math.min(mocks, 1)}/1회` };
    }
    if (weekNum === 7) {
      const pct = Math.min(100, Math.round(((correctTotal / 30) * 50) + (Math.min(mocks, 2) / 2 * 50)));
      return { pct, autoDone: pct >= 100, label: `정답 ${correctTotal}/30 + 모의고사 ${Math.min(mocks, 2)}/2회` };
    }
    const pct = Math.min(100, Math.round(((correctTotal / window.QUESTIONS.length) * 50) + (Math.min(mocks, 3) / 3 * 50)));
    return { pct, autoDone: pct >= 100, label: `전체 정답 ${correctTotal}/${window.QUESTIONS.length} + 모의고사 ${Math.min(mocks, 3)}/3회` };
  }

  let state = loadState();

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(defaultState);
      return Object.assign(structuredClone(defaultState), JSON.parse(raw));
    } catch {
      return structuredClone(defaultState);
    }
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function todayStr(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function daysUntil(targetDateStr) {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const [y, m, d] = targetDateStr.split("-").map(Number);
    const target = new Date(y, m - 1, d);
    return Math.ceil((target - today) / (1000 * 60 * 60 * 24));
  }

  function allQuestions() {
    return [...window.QUESTIONS, ...state.customQuestions];
  }

  function subjectById(id) {
    return window.EXAM_DATA.subjects.find(s => s.id === id);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ==================== 탭 전환 ====================
  function switchTab(tabName) {
    document.querySelectorAll(".tab").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.tab === tabName);
    });
    document.querySelectorAll(".tab-panel").forEach(sec => {
      sec.classList.toggle("active", sec.id === `tab-${tabName}`);
    });
    if (tabName === "analytics") renderAnalytics();
    if (tabName === "home") renderHome();
    if (tabName === "textbook") renderTextbook();
    if (tabName === "roadmap") { renderRoadmap(); renderSubjects(); }
    if (tabName === "past5") renderPast5AndErrorAnalysis();
  }

  document.querySelectorAll(".tab").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // ==================== TAB 1: 홈 (D-Day, 타이머, 루틴, 잔디) ====================
  let timerSeconds = 25 * 60;
  let timerTotalSeconds = 25 * 60;
  let timerInterval = null;

  function formatMMSS(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, "0");
    const s = String(sec % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  function addStudyMinutes(mins) {
    const key = todayStr();
    state.studyLog[key] = (state.studyLog[key] || 0) + mins;
    saveState();
    renderHome();
  }

  function renderDDay() {
    const { dates } = window.EXAM_DATA;
    const items = [
      { label: "1회차 필기 원서접수", date: `${dates.writtenApplyStart} ~ ${dates.writtenApplyEnd}`, target: dates.writtenApplyStart, cls: "warn" },
      { label: "1회차 필기시험 (CBT)", date: `${dates.writtenExamStart} ~ ${dates.writtenExamEnd}`, target: dates.writtenExamStart, cls: "highlight" },
      { label: "1회차 실기시험 (예정)", date: dates.practicalExamDate, target: dates.practicalExamDate, cls: "" }
    ];
    const el = document.getElementById("dday-cards");
    el.innerHTML = items.map(it => {
      const diff = daysUntil(it.target);
      const badge = diff > 0 ? `D-${diff}` : diff === 0 ? "D-DAY!" : `D+${Math.abs(diff)}`;
      return `
        <div class="dday-card ${it.cls}">
          <div>
            <div class="dday-label">${it.label}</div>
            <div class="dday-date">${it.date}</div>
          </div>
          <div class="dday-num">${badge}</div>
        </div>
      `;
    }).join("");
  }

  function renderRoutine() {
    const key = todayStr();
    const doneMap = state.routineDone[key] || {};
    const act = getTodayActivity();
    const todayMins = state.studyLog[key] || 0;
    document.getElementById("today-minutes-badge").textContent = `오늘 ${todayMins} / 60분`;

    const autoRoutine = {
      r1: { done: act.cardsMastered >= 5, hint: `자동 ${Math.min(act.cardsMastered, 5)}/5장` },
      r2: { done: act.quizSolved >= 10, hint: `자동 ${Math.min(act.quizSolved, 10)}/10문항` },
      r3: { done: act.wrongReviewed >= 1, hint: act.wrongReviewed >= 1 ? `자동 복습 ${act.wrongReviewed}건` : "복습 대기" }
    };

    const el = document.getElementById("routine-list");
    el.innerHTML = window.EXAM_DATA.dailyRoutine.map(r => {
      const auto = autoRoutine[r.id] || { done: false, hint: "" };
      const checked = !!doneMap[r.id] || auto.done;
      return `
        <div class="routine-item ${checked ? "done" : ""}">
          <input type="checkbox" data-routine="${r.id}" ${checked ? "checked" : ""} />
          <div class="routine-body">
            <div class="routine-title">[${r.minutes}분] ${r.title} <span class="topic-meta ${auto.done ? "auto-done" : ""}" style="margin-left:6px;">${auto.hint}</span></div>
            <div class="routine-desc">${r.desc}</div>
          </div>
          <button class="btn btn-ghost" data-goto="${r.tab}" style="padding:5px 10px; font-size:0.78rem;">이동</button>
        </div>
      `;
    }).join("");

    el.querySelectorAll('input[type="checkbox"]').forEach(cb => {
      cb.addEventListener("change", () => {
        if (!state.routineDone[key]) state.routineDone[key] = {};
        state.routineDone[key][cb.dataset.routine] = cb.checked;
        saveState();
        renderRoutine();
      });
    });

    el.querySelectorAll("[data-goto]").forEach(btn => {
      btn.addEventListener("click", () => switchTab(btn.dataset.goto));
    });
  }

  function renderHeatmap() {
    const el = document.getElementById("heatmap");
    const cells = [];
    for (let i = 55; i >= 0; i--) {
      const dStr = todayStr(-i);
      const mins = state.studyLog[dStr] || 0;
      const lvl = mins >= 60 ? "l3" : mins >= 30 ? "l2" : mins >= 10 ? "l1" : "l0";
      cells.push(`<div class="hm-cell ${lvl}" title="${dStr}: ${mins}분 학습"></div>`);
    }
    el.innerHTML = cells.join("");

    // 연속 스트릭 계산
    let streak = 0;
    for (let i = 0; i < 365; i++) {
      const mins = state.studyLog[todayStr(-i)] || 0;
      if (mins >= 10) streak++;
      else if (i === 0) continue; // 오늘은 아직 시작 전일 수 있음
      else break;
    }
    document.getElementById("streak-badge").textContent = `🔥 ${streak}일 연속`;
  }

  function getDueWrongQuestions() {
    const today = todayStr();
    return allQuestions().filter(q => {
      const st = state.quizStats[q.id];
      return st && st.wrong > 0 && st.nextReview && st.nextReview <= today;
    });
  }

  function renderDueWrong() {
    const due = getDueWrongQuestions();
    document.getElementById("due-wrong-badge").textContent = `${due.length}문제`;
    const box = document.getElementById("due-wrong-preview");
    if (due.length === 0) {
      box.innerHTML = `<p>오늘 복습 예정인 오답이 없습니다. 문제풀이 탭에서 새로운 문제를 풀어보세요! 🎉</p>`;
    } else {
      box.innerHTML = `
        <p style="margin-bottom:10px;">망각곡선 주기에 도달한 오답이 <strong>${due.length}문제</strong> 있습니다. 지금 바로 해설과 함께 복습할까요?</p>
        <button id="btn-start-due-review" class="btn btn-primary">오늘 오답 바로 복습하기</button>
      `;
      document.getElementById("btn-start-due-review").addEventListener("click", () => {
        document.getElementById("quiz-subject-filter").value = "all";
        document.getElementById("quiz-mode-filter").value = "due";
        switchTab("quiz");
        loadQuizSet();
      });
    }
  }

  function renderHome() {
    renderDDay();
    renderRoutine();
    renderHeatmap();
    renderDueWrong();
  }

  // 타이머 이벤트
  document.querySelectorAll(".timer-presets .chip").forEach(chip => {
    chip.addEventListener("click", () => {
      if (timerInterval) return;
      document.querySelectorAll(".timer-presets .chip").forEach(c => c.classList.remove("active"));
      chip.classList.add("active");
      const m = Number(chip.dataset.min);
      timerSeconds = m * 60;
      timerTotalSeconds = m * 60;
      document.getElementById("timer-display").textContent = formatMMSS(timerSeconds);
    });
  });

  document.getElementById("btn-timer-toggle").addEventListener("click", (e) => {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
      const elapsedMin = Math.floor((timerTotalSeconds - timerSeconds) / 60);
      if (elapsedMin >= 1) {
        addStudyMinutes(elapsedMin);
        timerTotalSeconds = timerSeconds;
      }
      e.target.textContent = "▶ 공부 재개";
    } else {
      e.target.textContent = "⏸ 일시정지 (시간 저장)";
      timerInterval = setInterval(() => {
        timerSeconds--;
        document.getElementById("timer-display").textContent = formatMMSS(Math.max(0, timerSeconds));
        if (timerSeconds <= 0) {
          clearInterval(timerInterval);
          timerInterval = null;
          addStudyMinutes(Math.round(timerTotalSeconds / 60));
          e.target.textContent = "▶ 공부 시작";
          alert("수고하셨습니다! 설정한 공부 시간이 자동으로 기록되었습니다.");
        }
      }, 1000);
    }
  });

  document.getElementById("btn-timer-reset").addEventListener("click", () => {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
    const activeChip = document.querySelector(".timer-presets .chip.active");
    const m = activeChip ? Number(activeChip.dataset.min) : 25;
    timerSeconds = m * 60;
    timerTotalSeconds = m * 60;
    document.getElementById("timer-display").textContent = formatMMSS(timerSeconds);
    document.getElementById("btn-timer-toggle").textContent = "▶ 공부 시작";
  });

  document.getElementById("btn-add-15m").addEventListener("click", () => {
    addStudyMinutes(15);
  });

  // ==================== TAB 2: 8주 로드맵 & 5과목 ====================
  function renderRoadmap() {
    const list = document.getElementById("roadmap-list");
    let doneCount = 0;
    list.innerHTML = window.EXAM_DATA.roadmap.map(w => {
      const auto = getWeekAutoProgress(w.week);
      const checked = !!state.weeksDone[w.week] || auto.autoDone;
      if (checked) doneCount++;
      return `
        <div class="roadmap-item ${checked ? "done" : ""}">
          <input type="checkbox" data-week="${w.week}" ${checked ? "checked" : ""} title="공부하면 자동 체크되며, 수동 체크도 가능합니다" />
          <div class="roadmap-week">
            ${w.week}주차
            <div class="roadmap-period">${w.period}</div>
          </div>
          <div style="flex:1;">
            <div class="roadmap-focus">[${w.phase}] ${w.focus}</div>
            <div class="roadmap-goal">${w.goal} · <span>${w.hours}</span></div>
            <div class="roadmap-prog">
              <div class="mini-track"><div class="mini-fill" style="width:${checked ? 100 : auto.pct}%;"></div></div>
              <span class="mini-pct">${auto.autoDone ? "✅ 자동 완료" : auto.label}</span>
            </div>
          </div>
        </div>
      `;
    }).join("");
    document.getElementById("roadmap-progress-badge").textContent = `${doneCount} / ${window.EXAM_DATA.roadmap.length}주 완료`;

    list.querySelectorAll("input[data-week]").forEach(cb => {
      cb.addEventListener("change", () => {
        state.weeksDone[cb.dataset.week] = cb.checked;
        saveState();
        renderRoadmap();
      });
    });
  }

  function renderSubjects() {
    const grid = document.getElementById("subjects-grid");
    let totalTopics = 0;
    let doneTopics = 0;

    grid.innerHTML = window.EXAM_DATA.subjects.map(subj => {
      const subjPct = getSubjectAutoPct(subj.id);
      const itemsHtml = subj.topics.map((t, idx) => {
        totalTopics++;
        const key = `${subj.id}-${idx}`;
        const prog = getTopicAutoProgress(key);
        const checked = !!state.topicsDone[key] || prog.autoDone;
        if (checked) doneTopics++;
        const metaBadge = prog.total > 0
          ? `<span class="topic-meta ${prog.autoDone ? "auto-done" : ""}">${prog.autoDone ? "자동완료" : `${prog.done}/${prog.total}`}</span>`
          : `<span class="topic-meta">교재/CBT</span>`;
        return `
          <li>
            <label>
              <input type="checkbox" data-topic="${key}" ${checked ? "checked" : ""} />
              <span style="flex:1;">${t}</span>
              ${metaBadge}
              <button type="button" class="topic-read-btn" data-open-tb="${key}" title="이 단원의 핵심 교재 본문 읽기">📖 본문</button>
            </label>
          </li>
        `;
      }).join("");

      return `
        <div class="subject-card">
          <div class="subject-head">
            <span class="subject-code" style="background:${subj.color}22; color:${subj.color};">${subj.code} · 20문항</span>
            <span class="mini-pct">학습 ${subjPct}%</span>
          </div>
          <div class="subject-title">${subj.name}</div>
          <div class="subject-note">${subj.note}</div>
          <ul class="topic-list">${itemsHtml}</ul>
        </div>
      `;
    }).join("");

    const pct = totalTopics ? Math.round((doneTopics / totalTopics) * 100) : 0;
    document.getElementById("topic-progress-badge").textContent = `${pct}% 완료 (${doneTopics}/${totalTopics})`;

    grid.querySelectorAll("input[data-topic]").forEach(cb => {
      cb.addEventListener("change", () => {
        state.topicsDone[cb.dataset.topic] = cb.checked;
        saveState();
        renderSubjects();
      });
    });

    grid.querySelectorAll("button[data-open-tb]").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openTextbookChapter(btn.dataset.openTb);
      });
    });
  }

  // ==================== TAB 3: 문제풀이 · 오답노트 ====================
  let currentQuizList = [];
  let currentQuizIndex = 0;
  let currentAnswered = false;

  function loadQuizSet() {
    const subj = document.getElementById("quiz-subject-filter").value;
    const mode = document.getElementById("quiz-mode-filter").value;
    let pool = allQuestions();

    if (subj !== "all") {
      pool = pool.filter(q => q.subject === subj);
    }

    if (mode === "wrong") {
      pool = pool.filter(q => state.quizStats[q.id] && state.quizStats[q.id].wrong > 0);
    } else if (mode === "due") {
      const today = todayStr();
      pool = pool.filter(q => {
        const st = state.quizStats[q.id];
        return st && st.wrong > 0 && st.nextReview && st.nextReview <= today;
      });
    } else if (mode === "random") {
      pool = [...pool].sort(() => Math.random() - 0.5).slice(0, 20);
    } else if (mode === "mock100") {
      pool = [...pool].sort(() => Math.random() - 0.5);
    }

    currentQuizList = pool;
    currentQuizIndex = 0;
    currentAnswered = false;
    renderQuizStage();
  }

  function renderQuizStage() {
    const stage = document.getElementById("quiz-stage");
    if (currentQuizList.length === 0) {
      stage.innerHTML = `
        <div class="quiz-card" style="text-align:center; padding:36px;">
          <p style="color:var(--text-muted); margin-bottom:12px;">선택한 조건에 해당하는 문제가 없습니다.</p>
          <button class="btn btn-primary" id="btn-reset-quiz-filter">전체 문제 보기</button>
        </div>
      `;
      document.getElementById("btn-reset-quiz-filter").addEventListener("click", () => {
        document.getElementById("quiz-subject-filter").value = "all";
        document.getElementById("quiz-mode-filter").value = "practice";
        loadQuizSet();
      });
      return;
    }

    const q = currentQuizList[currentQuizIndex];
    const subj = subjectById(q.subject);
    const st = state.quizStats[q.id];
    const nums = ["①", "②", "③", "④"];

    stage.innerHTML = `
      <div class="quiz-card">
        <div class="quiz-meta">
          <div>
            <span class="pill" style="background:${subj.color}22; color:${subj.color};">${subj.code} · ${escapeHtml(q.topic)}</span>
            ${st && st.wrong > 0 ? `<span class="pill pill-red" style="margin-left:6px;">오답 ${st.wrong}회<button type="button" class="pill-clear-btn" id="btn-clear-this-wrong" title="이 문제 오답 기록 지우기">✕</button></span>` : ""}
          </div>
          <span class="sub">문제 ${currentQuizIndex + 1} / ${currentQuizList.length}</span>
        </div>
        <div class="quiz-question">${escapeHtml(q.question)}</div>
        <div class="choices">
          ${q.choices.map((c, idx) => `
            <button class="choice-btn" data-idx="${idx}">${nums[idx]} ${escapeHtml(c)}</button>
          `).join("")}
        </div>
        <div id="quiz-explanation"></div>
        <div class="quiz-nav">
          <button class="btn btn-outline" id="btn-prev-q" ${currentQuizIndex === 0 ? "disabled" : ""}>← 이전 문제</button>
          <button class="btn btn-primary" id="btn-next-q">${currentQuizIndex < currentQuizList.length - 1 ? "다음 문제 →" : "처음으로"}</button>
        </div>
      </div>
    `;

    currentAnswered = false;
    const clearWrongBtn = document.getElementById("btn-clear-this-wrong");
    if (clearWrongBtn) {
      clearWrongBtn.addEventListener("click", () => {
        delete state.quizStats[q.id];
        saveState();
        renderQuizStage();
        renderHome();
      });
    }
    stage.querySelectorAll(".choice-btn").forEach(btn => {
      btn.addEventListener("click", () => handleChoice(Number(btn.dataset.idx), q));
    });

    document.getElementById("btn-prev-q").addEventListener("click", () => {
      if (currentQuizIndex > 0) {
        currentQuizIndex--;
        renderQuizStage();
      }
    });
    document.getElementById("btn-next-q").addEventListener("click", () => {
      currentQuizIndex = (currentQuizIndex + 1) % currentQuizList.length;
      renderQuizStage();
    });
  }

  function handleChoice(selectedIdx, q) {
    if (currentAnswered) return;
    currentAnswered = true;
    const isCorrect = selectedIdx === q.answer;

    // 버튼 스타일 반영
    document.querySelectorAll(".choice-btn").forEach(btn => {
      const idx = Number(btn.dataset.idx);
      btn.disabled = true;
      if (idx === q.answer) btn.classList.add("correct");
      else if (idx === selectedIdx && !isCorrect) btn.classList.add("wrong");
    });

    // 통계 및 망각곡선(1일 -> 3일 -> 7일) 업데이트
    const prev = state.quizStats[q.id] || { attempts: 0, correct: 0, wrong: 0, stage: 0, nextReview: null };
    const wasWrong = prev.wrong > 0;
    prev.attempts++;
    if (isCorrect) {
      prev.correct++;
      if (wasWrong) {
        // 복습 성공 시 다음 주기(3일 -> 7일 -> 완료)
        const intervals = [1, 3, 7];
        prev.stage = (prev.stage || 0) + 1;
        if (prev.stage >= intervals.length) {
          prev.nextReview = null; // 오답 졸업
        } else {
          prev.nextReview = todayStr(intervals[prev.stage]);
        }
      }
    } else {
      prev.wrong++;
      prev.stage = 0;
      prev.nextReview = todayStr(1); // 내일 복습 예약
    }
    state.quizStats[q.id] = prev;

    // 오늘의 자동 루틴 카운트 반영
    const act = getTodayActivity();
    act.quizSolved++;
    if (wasWrong && isCorrect) act.wrongReviewed++;

    // 문제를 풀면 최소 2분 학습 자동 반영
    const key = todayStr();
    state.studyLog[key] = (state.studyLog[key] || 0) + 2;
    saveState();
    renderRoadmap();
    renderSubjects();

    const expEl = document.getElementById("quiz-explanation");
    const reviewNote = isCorrect
      ? (prev.nextReview ? ` · 다음 망각곡선 복습일: ${prev.nextReview}` : " · 정답!")
      : ` · 오답노트에 자동 등록되었습니다 (내일 ${prev.nextReview} 복습 알림)`;

    expEl.innerHTML = `
      <div class="explanation-box">
        <h4>${isCorrect ? "✅ 정답입니다!" : "❌ 오답입니다 — 원리를 이해하고 넘어가세요"}<span style="font-weight:400; color:var(--text-muted); font-size:0.8rem;">${reviewNote}</span></h4>
        <p>${escapeHtml(q.explanation)}</p>
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-top:8px;">
          <span class="source-tag" style="margin-top:0;">📌 검수 출처: ${escapeHtml(q.source)}</span>
          ${prev.wrong > 0 ? `<button type="button" class="btn btn-ghost" id="btn-graduate-wrong" style="padding:4px 10px; font-size:0.78rem;">오답 기록 지우기</button>` : ""}
        </div>
      </div>
    `;
    const gradBtn = document.getElementById("btn-graduate-wrong");
    if (gradBtn) {
      gradBtn.addEventListener("click", () => {
        delete state.quizStats[q.id];
        saveState();
        renderQuizStage();
        renderHome();
      });
    }
  }

  document.getElementById("btn-start-quiz").addEventListener("click", loadQuizSet);
  document.getElementById("btn-reset-quiz-stats").addEventListener("click", () => {
    if (!confirm("모든 문제 풀이 및 오답 기록을 깨끗하게 초기화할까요?\n(직접 추가한 문제와 학습 시간·로드맵 체크는 유지됩니다)")) return;
    state.quizStats = {};
    saveState();
    loadQuizSet();
    renderHome();
    renderAnalytics();
  });

  // 사용자 오답 직접 추가
  const cqForm = document.getElementById("custom-q-form");
  document.getElementById("btn-toggle-add-q").addEventListener("click", () => {
    cqForm.classList.toggle("hidden");
  });
  document.getElementById("btn-cancel-cq").addEventListener("click", () => {
    cqForm.classList.add("hidden");
  });
  cqForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const newQ = {
      id: `cq-${Date.now()}`,
      subject: document.getElementById("cq-subject").value,
      topic: document.getElementById("cq-topic").value.trim(),
      question: document.getElementById("cq-question").value.trim(),
      choices: [
        document.getElementById("cq-c0").value.trim(),
        document.getElementById("cq-c1").value.trim(),
        document.getElementById("cq-c2").value.trim(),
        document.getElementById("cq-c3").value.trim()
      ],
      answer: Number(document.getElementById("cq-answer").value),
      explanation: document.getElementById("cq-explanation").value.trim(),
      source: document.getElementById("cq-source").value.trim() || "사용자 등록 CBT 오답"
    };
    state.customQuestions.push(newQ);
    state.quizStats[newQ.id] = { attempts: 1, correct: 0, wrong: 1, stage: 0, nextReview: todayStr(1) };
    saveState();
    cqForm.reset();
    cqForm.classList.add("hidden");
    alert("나만의 오답노트에 저장되었습니다! 내일 망각곡선 복습 큐에 자동으로 올라갑니다.");
    loadQuizSet();
  });

  // ==================== TAB 4: 최근 5년 기출 · 오답 정밀 분석 ====================
  let past5YearFilter = "all";

  function renderPast5AndErrorAnalysis() {
    if (!window.PAST_5_YEARS) return;
    if (!state.past5Reads) state.past5Reads = {};

    const rounds = window.PAST_5_YEARS.rounds;
    const completedRounds = rounds.filter(r => (state.past5Reads[r.id] || 0) > 0).length;
    const totalReads = rounds.reduce((acc, r) => acc + (state.past5Reads[r.id] || 0), 0);
    document.getElementById("past5-summary-badge").textContent = `${completedRounds} / ${rounds.length}회차 완료 (총 ${totalReads}회독)`;

    const filtered = past5YearFilter === "all"
      ? rounds
      : rounds.filter(r => String(r.year) === String(past5YearFilter));

    const grid = document.getElementById("past5-grid");
    grid.innerHTML = filtered.map(r => {
      const cnt = state.past5Reads[r.id] || 0;
      return `
        <div class="past-card ${cnt > 0 ? "done" : ""}">
          <div class="past-head">
            <span class="past-title">${r.year}년 ${r.round} 기출</span>
            <span class="pill ${cnt > 0 ? "pill-amber" : "pill-blue"}">${cnt > 0 ? `${cnt}회독 완료` : "미완료"}</span>
          </div>
          <div class="past-trend"><strong>핵심 출제 경향:</strong> ${escapeHtml(r.trend)}</div>
          <div class="past-actions">
            <div class="round-counter">
              <span>회독:</span>
              <button type="button" data-dec="${r.id}">-</button>
              <span>${cnt}회</span>
              <button type="button" data-inc="${r.id}">+</button>
            </div>
            <div style="display:flex; gap:6px;">
              <button type="button" class="btn btn-primary" data-solve-round="${r.id}" style="padding:5px 10px; font-size:0.78rem;">대표기출 풀기</button>
              <a class="btn btn-outline" href="https://www.comcbt.com" target="_blank" rel="noopener noreferrer" style="padding:5px 9px; font-size:0.78rem; text-decoration:none;">CBT ↗</a>
            </div>
          </div>
        </div>
      `;
    }).join("");

    grid.querySelectorAll("[data-inc]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.inc;
        state.past5Reads[id] = (state.past5Reads[id] || 0) + 1;
        saveState();
        renderPast5AndErrorAnalysis();
      });
    });
    grid.querySelectorAll("[data-dec]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.dec;
        state.past5Reads[id] = Math.max(0, (state.past5Reads[id] || 0) - 1);
        saveState();
        renderPast5AndErrorAnalysis();
      });
    });
    grid.querySelectorAll("[data-solve-round]").forEach(btn => {
      btn.addEventListener("click", () => {
        const r = rounds.find(x => x.id === btn.dataset.solveRound);
        if (!r) return;
        const idSet = new Set(r.questionIds);
        currentQuizList = allQuestions().filter(q => idSet.has(q.id));
        currentQuizIndex = 0;
        currentAnswered = false;
        switchTab("quiz");
        renderQuizStage();
      });
    });

    // ---- 내가 틀리는 문제 정밀 분석 ----
    const wrongEntries = allQuestions()
      .map(q => ({ q, st: state.quizStats[q.id] }))
      .filter(x => x.st && x.st.wrong > 0)
      .sort((a, b) => b.st.wrong - a.st.wrong);

    const totalWrongCount = wrongEntries.reduce((acc, x) => acc + x.st.wrong, 0);

    // 1) 3대 오답 유형 진단 (계산형 / 법령수치형 / 개념원리형)
    const typeCounts = { calc: 0, law: 0, concept: 0 };
    wrongEntries.forEach(({ q, st }) => {
      const t = window.PAST_5_YEARS.classifyQuestionType(q);
      typeCounts[t] += st.wrong;
    });

    const typeGrid = document.getElementById("error-type-grid");
    typeGrid.innerHTML = ["calc", "law", "concept"].map(tKey => {
      const meta = window.PAST_5_YEARS.typeMeta[tKey];
      const cnt = typeCounts[tKey];
      const pct = totalWrongCount ? Math.round((cnt / totalWrongCount) * 100) : 0;
      return `
        <div class="error-type-card">
          <div class="error-type-head">
            <span class="error-type-name" style="color:${meta.color};">${meta.name}</span>
            <span class="error-type-num" style="color:${meta.color};">${cnt}회 <span class="sub">(${pct}%)</span></span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${pct}%; background:${meta.color};"></div></div>
          <div class="error-type-tip">${meta.tip}</div>
        </div>
      `;
    }).join("");

    // 2) 과목별 오답 집중도
    const subjWrong = { s1: 0, s2: 0, s3: 0, s4: 0, s5: 0 };
    wrongEntries.forEach(({ q, st }) => {
      if (subjWrong[q.subject] !== undefined) subjWrong[q.subject] += st.wrong;
    });
    const maxSubjWrong = Math.max(1, ...Object.values(subjWrong));
    document.getElementById("weak-subject-bars").innerHTML = window.EXAM_DATA.subjects.map(subj => {
      const cnt = subjWrong[subj.id];
      const pct = Math.round((cnt / maxSubjWrong) * 100);
      return `
        <div class="bar-row">
          <div class="bar-label">
            <span>${subj.code} ${subj.shortName}</span>
            <span style="color:${cnt > 0 ? "#EA002C" : "var(--text-muted)"};">${cnt}회 오답</span>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width:${pct}%; background:${cnt > 0 ? "var(--sk-gradient)" : "#E5E9F0"};"></div>
          </div>
        </div>
      `;
    }).join("");

    // 3) 취약 단원 TOP 5
    const topicMap = {};
    wrongEntries.forEach(({ q, st }) => {
      const key = `${subjectById(q.subject).code} · ${q.topic}`;
      topicMap[key] = (topicMap[key] || 0) + st.wrong;
    });
    const topTopics = Object.entries(topicMap).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const topicRankEl = document.getElementById("weak-topic-ranking");
    if (topTopics.length === 0) {
      topicRankEl.innerHTML = `<p class="sub">아직 오답 데이터가 없습니다. 문제를 풀면 취약 단원 TOP 5가 자동 분석됩니다!</p>`;
    } else {
      topicRankEl.innerHTML = topTopics.map(([name, cnt], idx) => `
        <div class="mock-item">
          <span><strong>${idx + 1}위.</strong> ${escapeHtml(name)}</span>
          <span class="pill pill-red">누적 ${cnt}회 오답</span>
        </div>
      `).join("");
    }

    // 4) 자주 틀리는 문제 리스트
    const weakListEl = document.getElementById("weak-questions-list");
    const nums = ["①", "②", "③", "④"];
    if (wrongEntries.length === 0) {
      weakListEl.innerHTML = `<p class="sub">틀린 문제가 없습니다! 아주 훌륭합니다 👏</p>`;
    } else {
      weakListEl.innerHTML = wrongEntries.map(({ q, st }) => {
        const subj = subjectById(q.subject);
        const tMeta = window.PAST_5_YEARS.typeMeta[window.PAST_5_YEARS.classifyQuestionType(q)];
        return `
          <div class="weak-item">
            <div class="weak-item-top">
              <div>
                <span class="pill pill-red">오답 ${st.wrong}회</span>
                <span class="pill pill-amber" style="margin-left:5px;">${tMeta.name}</span>
                <span class="pill pill-blue" style="margin-left:5px;">${subj.code} · ${escapeHtml(q.topic)}</span>
              </div>
              <button type="button" class="btn btn-ghost" data-clear-weak="${q.id}" style="padding:4px 9px; font-size:0.76rem;">오답 해제</button>
            </div>
            <div class="weak-q">Q. ${escapeHtml(q.question)}</div>
            <div class="weak-exp">
              <strong>정답: ${nums[q.answer]} ${escapeHtml(q.choices[q.answer])}</strong><br />
              ${escapeHtml(q.explanation)}
            </div>
          </div>
        `;
      }).join("");

      weakListEl.querySelectorAll("[data-clear-weak]").forEach(btn => {
        btn.addEventListener("click", () => {
          delete state.quizStats[btn.dataset.clearWeak];
          saveState();
          renderPast5AndErrorAnalysis();
          renderHome();
        });
      });
    }
  }

  document.querySelectorAll("#past5-year-chips .chip").forEach(chip => {
    chip.addEventListener("click", () => {
      document.querySelectorAll("#past5-year-chips .chip").forEach(c => c.classList.remove("active"));
      chip.classList.add("active");
      past5YearFilter = chip.dataset.year;
      renderPast5AndErrorAnalysis();
    });
  });

  document.getElementById("btn-retry-weak-all").addEventListener("click", () => {
    document.getElementById("quiz-subject-filter").value = "all";
    document.getElementById("quiz-mode-filter").value = "wrong";
    switchTab("quiz");
    loadQuizSet();
  });

  // ==================== TAB 5: 이해 암기장 ====================
  let fcSubjectFilter = "all";

  function renderFlashcards() {
    const onlyUnmastered = document.getElementById("fc-only-unmastered").checked;
    const total = window.FLASHCARDS.length;
    const masteredCount = window.FLASHCARDS.filter(c => state.masteredCards[c.id]).length;
    document.getElementById("fc-mastered-badge").textContent = `${masteredCount} / ${total} 완료`;

    let cards = window.FLASHCARDS;
    if (fcSubjectFilter !== "all") cards = cards.filter(c => c.subject === fcSubjectFilter);
    if (onlyUnmastered) cards = cards.filter(c => !state.masteredCards[c.id]);

    const grid = document.getElementById("flashcard-grid");
    if (cards.length === 0) {
      grid.innerHTML = `<p class="sub" style="padding:20px;">표시할 카드가 없습니다. 필터를 변경해 보세요!</p>`;
      return;
    }

    grid.innerHTML = cards.map(c => {
      const subj = subjectById(c.subject);
      const isMastered = !!state.masteredCards[c.id];
      return `
        <div class="fc-card ${isMastered ? "mastered" : ""}" data-fc="${c.id}">
          <div class="fc-top">
            <span class="pill" style="background:${subj.color}22; color:${subj.color};">${subj.code}</span>
            <span class="fc-tag">${escapeHtml(c.tag)}</span>
          </div>
          <div class="fc-front">Q. ${escapeHtml(c.front)}</div>
          <div class="fc-answer">
            <div class="fc-back">${escapeHtml(c.back)}</div>
            <div class="fc-why"><strong>💡 왜 그럴까? (이해 포인트):</strong> ${escapeHtml(c.why)}</div>
            <span class="source-tag">📌 ${escapeHtml(c.source)}</span>
          </div>
          <div class="fc-actions">
            <button class="btn btn-ghost btn-flip" style="padding:5px 10px; font-size:0.8rem;">정답 · 원리 보기</button>
            <button class="btn ${isMastered ? "btn-primary" : "btn-outline"} btn-master" style="padding:5px 10px; font-size:0.8rem;">
              ${isMastered ? "✅ 이해 완료" : "아직 헷갈림"}
            </button>
          </div>
        </div>
      `;
    }).join("");

    grid.querySelectorAll(".fc-card").forEach(cardEl => {
      const id = cardEl.dataset.fc;
      const flip = () => {
        cardEl.classList.toggle("open");
        const btn = cardEl.querySelector(".btn-flip");
        btn.textContent = cardEl.classList.contains("open") ? "접기" : "정답 · 원리 보기";
      };
      cardEl.querySelector(".fc-front").addEventListener("click", flip);
      cardEl.querySelector(".btn-flip").addEventListener("click", flip);
      cardEl.querySelector(".btn-master").addEventListener("click", () => {
        const nextVal = !state.masteredCards[id];
        state.masteredCards[id] = nextVal;
        if (nextVal) {
          getTodayActivity().cardsMastered++;
        }
        saveState();
        renderFlashcards();
        renderRoadmap();
        renderSubjects();
      });
    });
  }

  document.querySelectorAll("#fc-subject-chips .chip").forEach(chip => {
    chip.addEventListener("click", () => {
      document.querySelectorAll("#fc-subject-chips .chip").forEach(c => c.classList.remove("active"));
      chip.classList.add("active");
      fcSubjectFilter = chip.dataset.subj;
      renderFlashcards();
    });
  });
  document.getElementById("fc-only-unmastered").addEventListener("change", renderFlashcards);

  // ==================== TAB 5: 성적 분석 & 무료 자료 ====================
  function renderAnalytics() {
    const barsEl = document.getElementById("subject-bars");
    const qs = allQuestions();
    let totalScoreSum = 0;
    let scoredSubjects = 0;

    barsEl.innerHTML = window.EXAM_DATA.subjects.map(subj => {
      // 자체 퀴즈 정답률 + 최근 모의고사 점수 평균 결합
      const subQs = qs.filter(q => q.subject === subj.id);
      let attempts = 0, correct = 0;
      subQs.forEach(q => {
        const st = state.quizStats[q.id];
        if (st) { attempts += st.attempts; correct += st.correct; }
      });

      let mockSum = 0, mockCnt = 0;
      state.mockScores.forEach(m => {
        if (typeof m.scores[subj.id] === "number") {
          mockSum += m.scores[subj.id];
          mockCnt++;
        }
      });

      let score = null;
      if (attempts > 0 && mockCnt > 0) {
        score = Math.round(((correct / attempts) * 100 + (mockSum / mockCnt)) / 2);
      } else if (attempts > 0) {
        score = Math.round((correct / attempts) * 100);
      } else if (mockCnt > 0) {
        score = Math.round(mockSum / mockCnt);
      }

      if (score !== null) {
        totalScoreSum += score;
        scoredSubjects++;
      }

      const barColor = score === null ? "#334155" : score < 40 ? "#ef4444" : score < 60 ? "#f59e0b" : "#10b981";
      const warnText = score !== null && score < 40 ? "⚠️ 과락 위험! 집중 보완 필요" : score !== null && score < 60 ? "조금 더 올리면 안전권" : score !== null ? "✅ 안정권" : "기록 없음";

      return `
        <div class="bar-row">
          <div class="bar-label">
            <span>${subj.code} ${subj.shortName}</span>
            <span>${score !== null ? `${score}점` : "-"} <span class="bar-warn" style="color:${barColor}; margin-left:6px;">${warnText}</span></span>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width:${score || 0}%; background:${barColor};"></div>
          </div>
        </div>
      `;
    }).join("");

    const overall = scoredSubjects ? Math.round(totalScoreSum / scoredSubjects) : null;
    const avgBadge = document.getElementById("overall-avg-badge");
    avgBadge.textContent = overall !== null ? `예상 평균 ${overall}점 ${overall >= 60 ? "(합격권)" : "(목표 60점)"}` : "데이터 없음";

    // 모의고사 이력
    const histEl = document.getElementById("mock-history");
    if (state.mockScores.length === 0) {
      histEl.innerHTML = `<p class="sub">아직 기록된 외부 CBT 모의고사 점수가 없습니다.</p>`;
    } else {
      histEl.innerHTML = state.mockScores.slice().reverse().map(m => `
        <div class="mock-item">
          <div>
            <strong>${escapeHtml(m.title)}</strong> <span class="sub">(${m.date})</span>
            <div class="sub">1과목 ${m.scores.s1} · 2과목 ${m.scores.s2} · 3과목 ${m.scores.s3} · 4과목 ${m.scores.s4} · 5과목 ${m.scores.s5}</div>
          </div>
          <span class="pill ${m.pass ? "pill-emerald" : "pill-red"}">평균 ${m.avg}점 · ${m.pass ? "합격" : "불합격"}</span>
        </div>
      `).join("");
    }

    // 무료 자료 허브
    document.getElementById("resources-grid").innerHTML = window.EXAM_DATA.freeResources.map(r => `
      <a class="res-card" href="${r.url}" target="_blank" rel="noopener noreferrer">
        <div class="res-cat">${escapeHtml(r.category)}</div>
        <div class="res-title">${escapeHtml(r.title)} ↗</div>
        <div class="res-desc">${escapeHtml(r.desc)}</div>
      </a>
    `).join("");
  }

  document.getElementById("mock-score-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const scores = {
      s1: Number(document.getElementById("ms-s1").value),
      s2: Number(document.getElementById("ms-s2").value),
      s3: Number(document.getElementById("ms-s3").value),
      s4: Number(document.getElementById("ms-s4").value),
      s5: Number(document.getElementById("ms-s5").value)
    };
    const vals = Object.values(scores);
    const avg = Math.round(vals.reduce((a, b) => a + b, 0) / 5);
    const hasFail = vals.some(v => v < 40);
    const pass = !hasFail && avg >= 60;

    state.mockScores.push({
      id: Date.now(),
      date: todayStr(),
      title: document.getElementById("mock-title").value.trim(),
      scores,
      avg,
      pass
    });
    saveState();
    document.getElementById("mock-title").value = "";
    renderAnalytics();
  });

  // ==================== 캘린더(.ics) & JSON 백업/복원 ====================
  document.getElementById("btn-export-ics").addEventListener("click", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//ISE2027Dashboard//KO",
      "BEGIN:VEVENT",
      "DTSTART;VALUE=DATE:20270118",
      "DTEND;VALUE=DATE:20270122",
      "SUMMARY:[필수] 2027 산업안전기사 1회차 필기 원서접수 (큐넷)",
      "DESCRIPTION:오전 10시 접수 시작! 늦으면 원하는 고사장이 마감됩니다.",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "DTSTART;VALUE=DATE:20270212",
      "DTEND;VALUE=DATE:20270303",
      "SUMMARY:[시험] 2027 산업안전기사 1회차 필기 CBT 기간",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "DTSTART;VALUE=DATE:20270418",
      "DTEND;VALUE=DATE:20270419",
      "SUMMARY:[시험] 2027 산업안전기사 1회차 실기시험 (예정)",
      "END:VEVENT",
      "END:VCALENDAR"
    ].join("\r\n");
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "2027_산업안전기사_1회차_일정.ics";
    a.click();
  });

  document.getElementById("btn-export-json").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `산업안전기사_학습백업_${todayStr()}.json`;
    a.click();
  });

  document.getElementById("input-import-json").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        state = Object.assign(structuredClone(defaultState), parsed);
        saveState();
        initAll();
        alert("학습 기록이 성공적으로 복원되었습니다!");
      } catch {
        alert("올바른 JSON 백업 파일이 아닙니다.");
      }
    };
    reader.readAsText(file);
  });

  // ==================== TAB: 핵심 교재 본문 (30단원 전자책 리더) ====================
  let tbSubjectFilter = "all";
  let tbSearchQuery = "";
  let tbActiveKey = "s1-0";
  let tbFontScale = 1; // 0: sm, 1: md, 2: lg
  const TB_FONT_CLASSES = ["tb-font-sm", "tb-font-md", "tb-font-lg"];

  function getAllTextbookChapters() {
    return Array.isArray(window.TEXTBOOK_CHAPTERS) ? window.TEXTBOOK_CHAPTERS : [];
  }

  function chapterMatchesQuery(ch, q) {
    if (!q) return true;
    const hay = [
      ch.chapterNo,
      ch.title,
      ch.summary,
      ch.examTip,
      ch.lawRef,
      ...(ch.sections || []).flatMap(sec => [
        sec.heading,
        sec.body,
        ...(sec.points || []),
        sec.formula ? `${sec.formula.expr} ${sec.formula.note}` : "",
        sec.table ? [...(sec.table.headers || []), ...(sec.table.rows || []).flat()].join(" ") : ""
      ])
    ].join(" ").toLowerCase();
    return hay.includes(q);
  }

  function getFilteredTextbookChapters() {
    const q = tbSearchQuery.trim().toLowerCase();
    return getAllTextbookChapters().filter(ch => {
      if (tbSubjectFilter !== "all" && ch.subject !== tbSubjectFilter) return false;
      return chapterMatchesQuery(ch, q);
    });
  }

  function openTextbookChapter(topicKey) {
    tbSubjectFilter = "all";
    tbSearchQuery = "";
    tbActiveKey = topicKey;
    const searchEl = document.getElementById("tb-search");
    if (searchEl) searchEl.value = "";
    document.querySelectorAll("#tb-subject-chips .chip").forEach(c => {
      c.classList.toggle("active", c.dataset.subj === "all");
    });
    switchTab("textbook");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderTextbook() {
    const tocEl = document.getElementById("tb-toc");
    const readerEl = document.getElementById("tb-reader");
    const badgeEl = document.getElementById("tb-progress-badge");
    if (!tocEl || !readerEl) return;

    if (!state.textbookRead) state.textbookRead = {};
    const allChapters = getAllTextbookChapters();
    const readCount = allChapters.filter(c => state.textbookRead[c.topicKey]).length;
    if (badgeEl) badgeEl.textContent = `${readCount} / ${allChapters.length}단원 정독`;

    const filtered = getFilteredTextbookChapters();
    if (filtered.length === 0) {
      tocEl.innerHTML = `<p class="sub" style="padding:12px;">검색 조건에 맞는 단원이 없습니다.</p>`;
      readerEl.innerHTML = `
        <div style="text-align:center; padding:42px 16px;">
          <p style="color:var(--text-muted); margin-bottom:12px;">"${escapeHtml(tbSearchQuery)}"에 해당하는 교재 내용을 찾지 못했습니다.</p>
          <button type="button" class="btn btn-primary" id="btn-tb-reset-search">전체 30단원 보기</button>
        </div>
      `;
      const resetBtn = document.getElementById("btn-tb-reset-search");
      if (resetBtn) {
        resetBtn.addEventListener("click", () => {
          tbSubjectFilter = "all";
          tbSearchQuery = "";
          const sEl = document.getElementById("tb-search");
          if (sEl) sEl.value = "";
          document.querySelectorAll("#tb-subject-chips .chip").forEach(c => {
            c.classList.toggle("active", c.dataset.subj === "all");
          });
          renderTextbook();
        });
      }
      return;
    }

    if (!filtered.some(c => c.topicKey === tbActiveKey)) {
      tbActiveKey = filtered[0].topicKey;
    }

    // 좌측 목차 렌더링 (과목별 그룹)
    let tocHtml = "";
    let lastSubj = "";
    filtered.forEach(ch => {
      if (ch.subject !== lastSubj) {
        lastSubj = ch.subject;
        const sObj = subjectById(ch.subject);
        if (sObj) {
          tocHtml += `<div class="tb-toc-group-title" style="color:${sObj.color};">${sObj.code} · ${escapeHtml(sObj.shortName)}</div>`;
        }
      }
      const isActive = ch.topicKey === tbActiveKey;
      const isRead = !!state.textbookRead[ch.topicKey];
      tocHtml += `
        <button type="button" class="tb-toc-item ${isActive ? "active" : ""}" data-tb-key="${ch.topicKey}">
          <span class="tb-toc-no">${escapeHtml(ch.chapterNo)}</span>
          <span class="tb-toc-title">${escapeHtml(ch.title)}</span>
          ${isRead ? `<span class="tb-toc-check" title="정독 완료">✓</span>` : ""}
        </button>
      `;
    });
    tocEl.innerHTML = tocHtml;
    tocEl.querySelectorAll(".tb-toc-item").forEach(btn => {
      btn.addEventListener("click", () => {
        tbActiveKey = btn.dataset.tbKey;
        renderTextbook();
        if (window.innerWidth <= 920) {
          readerEl.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    });

    // 우측 교재 본문 렌더링
    const activeIdx = filtered.findIndex(c => c.topicKey === tbActiveKey);
    const ch = filtered[activeIdx];
    const subj = subjectById(ch.subject);
    const isRead = !!state.textbookRead[ch.topicKey];
    const link = TOPIC_LINK_MAP[ch.topicKey] || { q: [], fc: [] };

    readerEl.className = `tb-reader-panel ${TB_FONT_CLASSES[tbFontScale]}`;

    const sectionsHtml = (ch.sections || []).map(sec => {
      let block = `<div class="tb-section">`;
      block += `<h3 class="tb-section-heading">${escapeHtml(sec.heading)}</h3>`;
      if (sec.body) {
        block += `<p class="tb-body">${escapeHtml(sec.body)}</p>`;
      }
      if (sec.formula) {
        block += `
          <div class="tb-formula">
            <div class="tb-formula-expr">${escapeHtml(sec.formula.expr)}</div>
            ${sec.formula.note ? `<div class="tb-formula-note">${escapeHtml(sec.formula.note)}</div>` : ""}
          </div>
        `;
      }
      if (sec.table && sec.table.headers && sec.table.rows) {
        block += `
          <div class="tb-table-wrap">
            <table class="tb-table">
              <thead><tr>${sec.table.headers.map(h => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>
              <tbody>
                ${sec.table.rows.map(row => `<tr>${row.map(cell => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}
              </tbody>
            </table>
          </div>
        `;
      }
      if (sec.points && sec.points.length > 0) {
        block += `<ul class="tb-points">${sec.points.map(pt => `<li>${escapeHtml(pt)}</li>`).join("")}</ul>`;
      }
      block += `</div>`;
      return block;
    }).join("");

    readerEl.innerHTML = `
      <div class="tb-chapter-top">
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span class="pill" style="background:${subj.color}22; color:${subj.color};">${subj.code} · ${escapeHtml(ch.chapterNo)}단원</span>
          <span class="pill pill-blue">⏱️ 약 ${ch.readMin || 5}분 정독</span>
          ${isRead ? `<span class="pill pill-emerald">✅ 정독 완료</span>` : ""}
        </div>
        <div class="tb-font-controls">
          <button type="button" class="tb-font-btn" id="btn-tb-font-down" title="글자 작게">가-</button>
          <button type="button" class="tb-font-btn" id="btn-tb-font-up" title="글자 크게">가+</button>
        </div>
      </div>

      <h2 class="tb-chapter-title">${escapeHtml(ch.title)}</h2>

      <div class="tb-summary-box">
        <span class="tb-summary-label">📌 이 단원의 핵심 한눈에 보기</span>
        ${escapeHtml(ch.summary)}
      </div>

      ${sectionsHtml}

      ${ch.examTip ? `
        <div class="tb-tip-box">
          <div class="tb-tip-title">🎯 시험장 함정 & 암기 팁</div>
          <div>${escapeHtml(ch.examTip)}</div>
        </div>
      ` : ""}

      ${ch.lawRef ? `<div class="tb-law-ref">📜 근거 법령 · 출처: ${escapeHtml(ch.lawRef)}</div>` : ""}

      <div class="tb-reader-footer">
        <button type="button" class="btn btn-outline" id="btn-tb-prev" ${activeIdx <= 0 ? "disabled" : ""}>← 이전 단원</button>
        <div class="tb-footer-center">
          ${link.q.length > 0 ? `<button type="button" class="btn btn-outline" id="btn-tb-solve-q">📝 이 단원 문제 풀기 (${link.q.length}문항)</button>` : ""}
          <button type="button" class="btn ${isRead ? "btn-outline" : "btn-primary"}" id="btn-tb-toggle-read">
            ${isRead ? "✅ 정독 완료됨 (해제)" : "✅ 이 단원 정독 완료"}
          </button>
        </div>
        <button type="button" class="btn btn-outline" id="btn-tb-next" ${activeIdx >= filtered.length - 1 ? "disabled" : ""}>다음 단원 →</button>
      </div>
    `;

    document.getElementById("btn-tb-font-down").addEventListener("click", () => {
      tbFontScale = Math.max(0, tbFontScale - 1);
      renderTextbook();
    });
    document.getElementById("btn-tb-font-up").addEventListener("click", () => {
      tbFontScale = Math.min(TB_FONT_CLASSES.length - 1, tbFontScale + 1);
      renderTextbook();
    });

    document.getElementById("btn-tb-toggle-read").addEventListener("click", () => {
      const nextVal = !state.textbookRead[ch.topicKey];
      state.textbookRead[ch.topicKey] = nextVal;
      if (nextVal) {
        addStudyMinutes(ch.readMin || 5);
      } else {
        saveState();
      }
      renderTextbook();
    });

    const solveBtn = document.getElementById("btn-tb-solve-q");
    if (solveBtn) {
      solveBtn.addEventListener("click", () => {
        const qSet = new Set(link.q);
        const targetQs = allQuestions().filter(q => qSet.has(q.id));
        if (targetQs.length > 0) {
          currentQuizList = targetQs;
          currentQuizIndex = 0;
          currentAnswered = false;
          switchTab("quiz");
          renderQuizStage();
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      });
    }

    const prevBtn = document.getElementById("btn-tb-prev");
    if (prevBtn && activeIdx > 0) {
      prevBtn.addEventListener("click", () => {
        tbActiveKey = filtered[activeIdx - 1].topicKey;
        renderTextbook();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }
    const nextBtn = document.getElementById("btn-tb-next");
    if (nextBtn && activeIdx < filtered.length - 1) {
      nextBtn.addEventListener("click", () => {
        tbActiveKey = filtered[activeIdx + 1].topicKey;
        renderTextbook();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }
  }

  document.querySelectorAll("#tb-subject-chips .chip").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#tb-subject-chips .chip").forEach(c => c.classList.remove("active"));
      btn.classList.add("active");
      tbSubjectFilter = btn.dataset.subj;
      renderTextbook();
    });
  });

  const tbSearchInput = document.getElementById("tb-search");
  if (tbSearchInput) {
    tbSearchInput.addEventListener("input", () => {
      tbSearchQuery = tbSearchInput.value;
      renderTextbook();
    });
  }

  function initAll() {
    renderHome();
    renderTextbook();
    renderRoadmap();
    renderSubjects();
    loadQuizSet();
    renderPast5AndErrorAnalysis();
    renderFlashcards();
    renderAnalytics();
  }

  initAll();
})();
