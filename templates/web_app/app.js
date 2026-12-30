/* ==========================================================================
   通用跨科目刷题与复习网站模板 — app.js
   配置驱动（site.config.js）、零第三方硬依赖（KaTeX 可选渐进增强 + 离线公式兜底）、
   双重本地持久化（IndexedDB + localStorage 轻量镜像）、全端响应式与无限手写画板
   ========================================================================== */
(function () {
  "use strict";

  const CFG = window.SITE_CONFIG || {};
  const SUBJ = CFG.subject || {};
  const THEME_CFG = CFG.theme || {};
  const FX = Object.assign(
    {
      ambient: "none",
      ambientToggleLabel: "轻动效",
      ambientToggleIcon: "✨",
      sparkles: false,
      sparkleIcons: ["✨", "⭐", "🎯"],
      celebrationModal: true,
      encouragements: [],
      streakMilestone: 5,
    },
    CFG.effects || {}
  );
  const TOOLS_CFG = Object.assign(
    {
      sop: { enabled: true, icon: "📖", label: "速查", tabLabel: "📖 公式&SOP" },
      reference: { enabled: true, icon: "📋", label: "速查表", tabLabel: "📋 常用表" },
      calc: { enabled: true, icon: "🧮", label: "计算", tabLabel: "🧮 计算器", quickKeys: [] },
      scratch: { enabled: true, icon: "✏️", label: "草稿" },
    },
    CFG.tools || {}
  );

  const BANK = Array.isArray(window.QUESTION_BANK) ? window.QUESTION_BANK : [];
  const KB = window.SITE_KNOWLEDGE || { docs: {}, sopCards: [], referenceGroups: [] };
  const SUBJECT_NAME = SUBJ.name || "课程复习";
  const FORMULA_MODE = CFG.formulaMode || "katex";

  // 强制随科目隔离的独立存储前缀（防止同域名下多科目 localStorage / IndexedDB 串台）
  const STORAGE_PREFIX = String(CFG.storagePrefix || "exam_quiz_default_v1").replace(/[^a-zA-Z0-9_-]/g, "_");
  const STORAGE_KEY = `${STORAGE_PREFIX}_state`;
  const CORE_STORAGE_KEY = `${STORAGE_PREFIX}_core`;
  const IDB_NAME = `${STORAGE_PREFIX}_db`;
  const IDB_STORE = "kv";
  const IDB_STATE_KEY = "state_v2";

  const QUESTION_TYPES = (() => {
    const base = Array.isArray(CFG.questionTypes) && CFG.questionTypes.length ? CFG.questionTypes.slice() : [];
    BANK.forEach((q) => {
      if (q.type && !base.includes(q.type)) base.push(q.type);
    });
    return base.length ? base : ["选择题", "判断题", "填空题", "计算题"];
  })();
  const SUBJECTIVE_TYPES = new Set(
    Array.isArray(CFG.subjectiveTypes) && CFG.subjectiveTypes.length
      ? CFG.subjectiveTypes
      : ["填空题", "计算题", "简答题", "论述题"]
  );
  const TYPE_SHORT_LABELS = Object.assign(
    { 选择题: "选择", 判断题: "判断", 填空题: "填空", 计算题: "计算", 简答题: "简答", 论述题: "论述" },
    CFG.typeShortLabels || {}
  );

  const CHAPTER_ORDER = (() => {
    const order = Array.isArray(CFG.chapterOrder) ? CFG.chapterOrder.slice() : [];
    BANK.forEach((q) => {
      if (q.chapter && !order.includes(q.chapter)) order.push(q.chapter);
    });
    return order;
  })();

  const CHAPTER_WEIGHT = CFG.chapterWeights || {};
  const EXAM_PRESETS =
    Array.isArray(CFG.examPresets) && CFG.examPresets.length
      ? CFG.examPresets
      : [
          {
            key: "standard",
            name: "📝 标准全真模拟卷",
            desc: "按题型与章节权重自动组卷，限时 90 分钟。",
            durationMin: 90,
            rules: [
              { type: "选择题", count: 15, points: 2 },
              { type: "判断题", count: 10, points: 1 },
              { type: "填空题", count: 10, points: 2 },
              { type: "计算题", count: 4, points: 10 },
            ],
          },
          {
            key: "sprint",
            name: "⚡ 考前速测冲刺卷",
            desc: "精选高频题型快速摸底，限时 30 分钟。",
            durationMin: 30,
            rules: [
              { type: "选择题", count: 8, points: 2 },
              { type: "判断题", count: 4, points: 1 },
              { type: "填空题", count: 4, points: 3 },
              { type: "计算题", count: 1, points: 10 },
            ],
          },
        ];

  const KB_DOCS_CFG = (() => {
    if (Array.isArray(CFG.knowledgeDocs) && CFG.knowledgeDocs.length) return CFG.knowledgeDocs;
    const keys = Object.keys(KB.docs || {});
    return keys.map((k, idx) => ({
      id: k,
      label: (idx === 0 ? "📘 " : "📗 ") + (KB.docs[k]?.title || k),
      mobileLabel: (KB.docs[k]?.title || k).slice(0, 6),
    }));
  })();

  const ERROR_REASONS =
    Array.isArray(CFG.errorReasons) && CFG.errorReasons.length
      ? CFG.errorReasons
      : [
          { key: "concept", label: "概念记混" },
          { key: "formula", label: "公式/方法用错" },
          { key: "reading", label: "审题漏条件" },
          { key: "careless", label: "计算/细节粗心" },
        ];
  const SR_MIN = Object.assign(
    { wrong: 20, review: 120, clearing: 720, mastered: 4320 },
    CFG.spacedRepetitionMin || {}
  );

  function isMultiChoiceType(type) {
    return type === "多选题" || type === "多项选择题";
  }

  function normalizeMultiAnswer(raw) {
    return Array.from(new Set(String(raw || "").toUpperCase().match(/[A-F]/g) || [])).sort().join(",");
  }

  function isSubjectiveType(type) {
    if (type === "选择题" || type === "判断题" || isMultiChoiceType(type)) return false;
    return SUBJECTIVE_TYPES.has(type) || true;
  }

  function isQuestionDueForReview(qid) {
    const r = state.progress[qid];
    if (!r) return false;
    if (r.status !== "wrong" && r.status !== "review") return false;
    if (!r.nextReviewAt) return true;
    return Date.now() >= Number(r.nextReviewAt);
  }

  function getDueReviewCount() {
    let n = 0;
    for (const q of BANK) {
      if (isQuestionDueForReview(q.id)) n++;
    }
    return n;
  }

  function findVariantIds(q) {
    if (!q) return [];
    const byGroup = q.variantGroup
      ? BANK.filter((x) => x.id !== q.id && x.variantGroup === q.variantGroup).map((x) => x.id)
      : [];
    if (byGroup.length) return byGroup;
    const tags = Array.isArray(q.tags) ? q.tags : [];
    if (!tags.length) return [];
    const tagSet = new Set(tags);
    return BANK.filter((x) => x.id !== q.id && Array.isArray(x.tags) && x.tags.some((t) => tagSet.has(t)))
      .slice(0, 8)
      .map((x) => x.id);
  }

  function applyStaticConfigToDom() {
    if (SUBJ.pageTitle) document.title = SUBJ.pageTitle;
    else if (SUBJECT_NAME) document.title = `${SUBJECT_NAME} · 刷题与自测系统`;
    const brandTitle = document.getElementById("brandTitle");
    if (brandTitle) brandTitle.textContent = SUBJECT_NAME;
    const metaAppTitle = document.getElementById("metaAppTitle");
    if (metaAppTitle && SUBJ.shortTitle) metaAppTitle.setAttribute("content", SUBJ.shortTitle);
    const badgeEl = document.getElementById("headerBadge");
    if (badgeEl) {
      if (SUBJ.headerBadge) {
        badgeEl.textContent = SUBJ.headerBadge;
        badgeEl.classList.remove("hidden");
      } else {
        badgeEl.classList.add("hidden");
      }
    }
    const searchInpEl = document.getElementById("studySearchInput");
    if (searchInpEl && SUBJ.searchPlaceholder) searchInpEl.placeholder = SUBJ.searchPlaceholder;
    const themeSub = document.getElementById("settingThemeSub");
    if (themeSub) {
      themeSub.textContent = `${THEME_CFG.lightLabel || "浅色护眼"} / ${THEME_CFG.darkLabel || "深色专注"}`;
    }
    if (FX.ambient && FX.ambient !== "none") {
      const btnAmb = document.getElementById("btnAmbientToggle");
      const rowAmb = document.getElementById("settingAmbientRow");
      const icoAmb = document.getElementById("ambientToggleIcon");
      const txtAmb = document.getElementById("ambientToggleText");
      const titleAmb = document.getElementById("settingAmbientTitle");
      if (btnAmb) btnAmb.classList.remove("hidden");
      if (rowAmb) rowAmb.classList.remove("hidden");
      if (icoAmb) icoAmb.textContent = FX.ambientToggleIcon || "✨";
      if (txtAmb) txtAmb.textContent = FX.ambientToggleLabel || "轻动效";
      if (titleAmb) titleAmb.textContent = FX.ambientToggleLabel || "轻量背景动效";
    }
    const typeGroup = document.getElementById("typeChipGroup");
    if (typeGroup) {
      typeGroup.innerHTML =
        `<button class="chip active" data-type="all">全部</button>` +
        QUESTION_TYPES.map((t) => `<button class="chip" data-type="${t}">${TYPE_SHORT_LABELS[t] || t}</button>`).join("");
    }
    const kbSwitch = document.getElementById("kbDocSwitch");
    const kbMobileBar = document.getElementById("kbMobileBar");
    if (kbSwitch && KB_DOCS_CFG.length) {
      kbSwitch.innerHTML = KB_DOCS_CFG.map(
        (d, i) => `<button class="kb-doc-btn ${i === 0 ? "active" : ""}" data-doc="${d.id}">${d.label}</button>`
      ).join("");
    }
    if (kbMobileBar && KB_DOCS_CFG.length) {
      kbMobileBar.innerHTML =
        `<button id="btnKbToggleToc" class="pill-btn sm">📑 目录与搜索</button>` +
        KB_DOCS_CFG.map(
          (d, i) => `<button class="pill-btn sm kb-doc-btn-m ${i === 0 ? "active" : ""}" data-doc="${d.id}">${d.mobileLabel || d.label}</button>`
        ).join("") +
        `<button id="btnKbClozeToggleM" class="pill-btn sm" type="button">👁️ 挖空</button>`;
    }
    ["sop", "reference", "calc", "scratch"].forEach((key) => {
      const tcfg = TOOLS_CFG[key] || { enabled: true };
      const dockBtn = document.querySelector(`#toolDock .dock-btn[data-tool="${key}"]`);
      if (dockBtn) {
        dockBtn.classList.toggle("hidden", tcfg.enabled === false);
        const ico = dockBtn.querySelector(".dock-ico");
        const lbl = dockBtn.querySelector(".dock-lbl");
        if (ico && tcfg.icon) ico.textContent = tcfg.icon;
        if (lbl && tcfg.label) lbl.textContent = tcfg.label;
      }
      const tabBtn = document.querySelector(`#toolDrawerTabs .tool-tab[data-tool="${key}"]`);
      if (tabBtn) {
        tabBtn.classList.toggle("hidden", tcfg.enabled === false);
        if (tcfg.tabLabel) tabBtn.textContent = tcfg.tabLabel;
      }
    });
    const quickScratch = document.getElementById("btnQuickScratch");
    if (quickScratch && TOOLS_CFG.scratch && TOOLS_CFG.scratch.enabled === false) {
      quickScratch.classList.add("hidden");
    }
    const visibleDockCount = document.querySelectorAll("#toolDock .dock-btn:not(.hidden)").length;
    const dockEl = document.getElementById("toolDock");
    if (dockEl && visibleDockCount === 0) dockEl.classList.add("hidden");
  }
  applyStaticConfigToDom();

  // ------------------------------------------------------------------------
  // 1. 状态管理与双重本地持久化（IndexedDB 大容量主存 + localStorage 轻量秒开镜像）
  // ------------------------------------------------------------------------
  function defaultState() {
    return {
      theme: "light",
      ambient: FX.ambient !== "none",
      progress: {},        // { [qid]: { status:'mastered'|'review'|'wrong', wrongCount, clearStreak, attempts, lastChoice } }
      favorites: {},       // { [qid]: true }
      notes: {},           // { [qid]: "..." }
      handNotes: {},       // { [qid]: [ { m:'pen'|'eraser', c:'#1E2923', s:2.4, p:[[x,y],...] } ] }
      handNotePrefs: { tab: "hand", color: "#1E2923", sizeIdx: 0, bg: "lined", heightIdx: 0 },
      stemMarks: {},       // { [qid]: [ { m:'pen'|'hl'|'eraser', c:'#D63B47', s:2.8, p:[[nx,ny],...] } ] } (归一化 0..1000 坐标)
      stemDrawPrefs: { mode: "pen", color: "#D63B47", sizeIdx: 0, visible: true },
      expMarks: {},        // { [qid]: [ { m:'pen'|'hl'|'eraser', c:'#D63B47', s:2.8, p:[[nx,ny],...] } ] } (答案与解析圈画，归一化 0..1000 坐标)
      expDrawPrefs: { mode: "pen", color: "#D63B47", sizeIdx: 0, visible: true },
      streak: 0,
      bestStreak: 0,
      celebratedChapters: {},
      examHistory: [],
      sessionState: null,  // 上次刷题位置、筛选条件、学习模式与视图
      activeExam: null,    // 进行中或刚交卷的模拟考快照
      updatedAt: 0,
    };
  }

  function hasAnyNote(qid) {
    const hasTxt = !!(state.notes[qid] && state.notes[qid].trim());
    const hasHand = !!(state.handNotes && state.handNotes[qid] && state.handNotes[qid].length > 0);
    const hasStem = !!(state.stemMarks && state.stemMarks[qid] && state.stemMarks[qid].length > 0);
    const hasExp = !!(state.expMarks && state.expMarks[qid] && state.expMarks[qid].length > 0);
    return hasTxt || hasHand || hasStem || hasExp;
  }

  const storageHealth = {
    lsAvailable: false,
    idbAvailable: null,       // null=检测中, true=可用, false=不可用
    lsQuotaExceeded: false,
    persistentGranted: null,
    lastSavedAt: 0,
    lastError: "",
    warnedRestricted: false,
  };

  function testLocalStorage() {
    try {
      const k = `__${STORAGE_PREFIX}_ls_probe__`;
      localStorage.setItem(k, "1");
      const ok = localStorage.getItem(k) === "1";
      localStorage.removeItem(k);
      return ok;
    } catch {
      return false;
    }
  }
  storageHealth.lsAvailable = testLocalStorage();

  let idbPromise = null;
  function openIDB() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise((resolve) => {
      if (typeof indexedDB === "undefined") {
        storageHealth.idbAvailable = false;
        resolve(null);
        return;
      }
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => {
          storageHealth.idbAvailable = true;
          resolve(req.result);
        };
        req.onerror = () => {
          storageHealth.idbAvailable = false;
          resolve(null);
        };
        req.onblocked = () => {
          storageHealth.idbAvailable = false;
          resolve(null);
        };
      } catch {
        storageHealth.idbAvailable = false;
        resolve(null);
      }
    });
    return idbPromise;
  }

  function idbGet(key) {
    return openIDB().then((db) => {
      if (!db) return null;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE, "readonly");
          const req = tx.objectStore(IDB_STORE).get(key);
          req.onsuccess = () => resolve(req.result ?? null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    });
  }

  function idbSet(key, value) {
    return openIDB().then((db) => {
      if (!db) return false;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE, "readwrite");
          tx.objectStore(IDB_STORE).put(value, key);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch {
          resolve(false);
        }
      });
    });
  }

  function idbDelete(key) {
    return openIDB().then((db) => {
      if (!db) return false;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE, "readwrite");
          tx.objectStore(IDB_STORE).delete(key);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch {
          resolve(false);
        }
      });
    });
  }

  function buildCoreSnapshot(st) {
    let keepStem = st.stemMarks || {};
    try {
      if (JSON.stringify(keepStem).length > 600_000) keepStem = {};
    } catch {
      keepStem = {};
    }
    let keepExp = st.expMarks || {};
    try {
      if (JSON.stringify(keepExp).length > 600_000) keepExp = {};
    } catch {
      keepExp = {};
    }
    let keepExam = st.activeExam || null;
    if (keepExam && keepExam.handAnswers) {
      try {
        if (JSON.stringify(keepExam.handAnswers).length > 400_000) {
          keepExam = Object.assign({}, keepExam, { handAnswers: {} });
        }
      } catch {
        keepExam = Object.assign({}, keepExam, { handAnswers: {} });
      }
    }
    const core = Object.assign({}, st, { handNotes: {}, stemMarks: keepStem, expMarks: keepExp, activeExam: keepExam });
    return core;
  }

  function loadStateSync() {
    if (!storageHealth.lsAvailable) return defaultState();
    let coreObj = null;
    let legacyObj = null;
    try {
      const rawCore = localStorage.getItem(CORE_STORAGE_KEY);
      if (rawCore) coreObj = JSON.parse(rawCore);
    } catch {}
    try {
      const rawLegacy = localStorage.getItem(STORAGE_KEY);
      if (rawLegacy) legacyObj = JSON.parse(rawLegacy);
    } catch {}

    if (!coreObj && !legacyObj) return defaultState();
    if (coreObj && !legacyObj) return Object.assign(defaultState(), coreObj);
    if (!coreObj && legacyObj) return Object.assign(defaultState(), legacyObj);

    const coreTs = Number(coreObj.updatedAt || 0);
    const legacyTs = Number(legacyObj.updatedAt || 0);
    const base = coreTs >= legacyTs ? Object.assign(defaultState(), coreObj) : Object.assign(defaultState(), legacyObj);
    if ((!base.handNotes || !Object.keys(base.handNotes).length) && legacyObj.handNotes && Object.keys(legacyObj.handNotes).length) {
      base.handNotes = legacyObj.handNotes;
    }
    if ((!base.stemMarks || !Object.keys(base.stemMarks).length) && legacyObj.stemMarks && Object.keys(legacyObj.stemMarks).length) {
      base.stemMarks = legacyObj.stemMarks;
    }
    if ((!base.expMarks || !Object.keys(base.expMarks).length) && legacyObj.expMarks && Object.keys(legacyObj.expMarks).length) {
      base.expMarks = legacyObj.expMarks;
    }
    return base;
  }

  let state = loadStateSync();
  let localMutationCount = 0;
  let idbWriteChain = Promise.resolve();
  let saveBadgeResetTimer = null;

  function updateSaveBadge(mode = "ok") {
    const el = document.getElementById("saveStatusBadge");
    if (!el) return;
    clearTimeout(saveBadgeResetTimer);
    const restricted = !storageHealth.lsAvailable && storageHealth.idbAvailable === false;
    if (restricted || mode === "warn") {
      el.className = "save-pill warn";
      el.textContent = "⚠️ 存储受限·点此备份";
      return;
    }
    if (mode === "saving") {
      el.className = "save-pill saving";
      el.textContent = "💾 保存中…";
      return;
    }
    el.className = "save-pill ok";
    el.textContent = mode === "just_saved" ? "✓ 已自动保存" : "💾 已保存";
    if (mode === "just_saved") {
      saveBadgeResetTimer = setTimeout(() => {
        if (el.classList.contains("ok")) el.textContent = "💾 已保存";
      }, 1500);
    }
  }

  function saveState(opts = {}) {
    if (!opts.skipMutationMark) localMutationCount++;
    state.updatedAt = Date.now();
    let lsCoreOk = false;

    if (storageHealth.lsAvailable) {
      // 1) 始终优先保存轻量核心快照（不含大体积手写笔画），确保刷题记录/错题本/文字笔记绝不被 5MB 上限阻塞
      try {
        const coreJson = JSON.stringify(buildCoreSnapshot(state));
        localStorage.setItem(CORE_STORAGE_KEY, coreJson);
        lsCoreOk = true;
      } catch (e) {
        storageHealth.lastError = e?.message || "localStorage 核心写入失败";
      }

      // 2) 若包含手写笔记的完整状态在安全体积（<=3.2MB）内，同步写入兼容键；超出时自动释放兼容键并交由 IndexedDB 承载手写笔记
      try {
        const fullJson = JSON.stringify(state);
        if (fullJson.length <= 3_200_000) {
          localStorage.setItem(STORAGE_KEY, fullJson);
          storageHealth.lsQuotaExceeded = false;
        } else {
          storageHealth.lsQuotaExceeded = true;
          try { localStorage.removeItem(STORAGE_KEY); } catch {}
        }
      } catch (e) {
        storageHealth.lsQuotaExceeded = true;
        try { localStorage.removeItem(STORAGE_KEY); } catch {}
        // 清理旧大键后重试一次轻量核心写入
        if (!lsCoreOk) {
          try {
            localStorage.setItem(CORE_STORAGE_KEY, JSON.stringify(buildCoreSnapshot(state)));
            lsCoreOk = true;
          } catch {}
        }
      }
    }

    if (lsCoreOk) {
      storageHealth.lastSavedAt = state.updatedAt;
      storageHealth.lastError = "";
      updateSaveBadge(opts.silent ? "ok" : "just_saved");
    } else {
      updateSaveBadge("saving");
    }

    // 3) 完整状态（含大容量手写笔记与题干圈画）串行写入 IndexedDB
    let snapshot = null;
    try {
      snapshot = JSON.parse(JSON.stringify(state));
    } catch {
      snapshot = state;
    }
    idbWriteChain = idbWriteChain.then(() =>
      idbSet(IDB_STATE_KEY, snapshot).then((idbOk) => {
        if (idbOk) {
          storageHealth.lastSavedAt = Math.max(storageHealth.lastSavedAt, snapshot.updatedAt || Date.now());
          storageHealth.lastError = "";
          updateSaveBadge(opts.silent ? "ok" : "just_saved");
        } else if (!lsCoreOk) {
          storageHealth.lastError = "当前浏览器环境禁止本地存储（可能是无痕模式或文件预览沙盒）";
          updateSaveBadge("warn");
          if (!storageHealth.warnedRestricted && typeof showToast === "function") {
            storageHealth.warnedRestricted = true;
            showToast("⚠️ 当前浏览环境限制本地保存，退出后记录可能丢失，请点右上角 ⚙️ 导出备份！", "warn");
          }
        }
      })
    );
  }

  let activeNoteFlush = null;
  let activeExamInputFlush = null;
  let activeExamHandFlush = null;
  let activeHandStrokeFlush = null;
  let activeStemStrokeFlush = null;
  let activeExpStrokeFlush = null;
  let activeExamHandRedraw = null;
  function flushPendingInputs() {
    if (typeof activeNoteFlush === "function") activeNoteFlush();
    if (typeof activeExamInputFlush === "function") activeExamInputFlush();
    if (typeof activeExamHandFlush === "function") activeExamHandFlush();
    if (typeof activeHandStrokeFlush === "function") activeHandStrokeFlush();
    if (typeof activeStemStrokeFlush === "function") activeStemStrokeFlush();
    if (typeof activeExpStrokeFlush === "function") activeExpStrokeFlush();
  }

  // 运行时 UI 状态
  const ui = {
    view: "study",
    mode: "practice",          // practice | recite | wrong_clear
    typeFilter: "all",
    statusFilter: "all",
    searchQuery: "",
    selectedSections: new Set(), // key = `${chapter}|||${section}`
    expandedChapters: new Set(CHAPTER_ORDER.slice(0, CFG.defaultExpandedChapters ?? 1)),
    filteredIds: [],
    isShuffled: false,
    currentIndex: 0,
    revealedAnswer: false,
    revealedSop: false,
    sessionAnswered: {},       // 本轮选择/判断作答记录 { [qid]: chosenKey }
    multiPending: {},          // 多选题未提交前的临时勾选 { [qid]: ["A","C"] }
    redoOverride: {},          // 用户点击「重做本题」后的临时覆盖 { [qid]: true }
    reasonFilter: null,        // 按错因筛选 key（如 "concept"）
    variantFilterIds: null,    // 同类变式临时题单 [qid, ...]
    stemDrawActive: false,     // 是否开启题干圈画模式（跨题保持，普通电容笔直接写）
    expDrawActive: false,      // 是否开启解析圈画模式（跨题保持，普通电容笔直接写）
    activeTool: null,          // null | 'sop' | 'reference' | 'calc'
    scratchOpen: false,
    handNoteFullscreen: false,
    examAnsTab: "hand",        // 模拟考主观题作答方式：hand | text
    examHandFullscreen: false,
    kbDocId: KB_DOCS_CFG[0]?.id || "summary",
    kbQuery: "",
    kbMatchIdx: 0,
    kbClozeMode: false,        // 知识库挖空背诵模式
    kbClozeAllRevealed: false,
    exam: null,                // 当前模拟考试对象
  };

  function getAllSectionKeys() {
    const keys = [];
    chapterTreeData.forEach((n) => n.sections.forEach((s) => keys.push(s.key)));
    return keys;
  }

  function saveSessionState(silent = true) {
    const allKeys = getAllSectionKeys();
    const isAllSelected = allKeys.length > 0 && ui.selectedSections.size === allKeys.length;
    state.sessionState = {
      view: ui.view,
      mode: ui.mode,
      typeFilter: ui.typeFilter,
      statusFilter: ui.statusFilter,
      searchQuery: ui.searchQuery,
      selectedSections: isAllSelected ? null : Array.from(ui.selectedSections),
      lastQuestionId: ui.filteredIds[ui.currentIndex] ?? null,
      shuffledIds: ui.isShuffled ? ui.filteredIds.slice() : null,
      kbDocId: ui.kbDocId,
    };
    saveState({ silent });
  }

  function restoreSessionFromState() {
    const ss = state.sessionState;
    if (!ss || typeof ss !== "object") return { restored: false, lastQuestionId: null };
    if (["study", "exam", "knowledge", "dashboard"].includes(ss.view)) ui.view = ss.view;
    if (["practice", "recite", "wrong_clear"].includes(ss.mode)) ui.mode = ss.mode;
    if (typeof ss.typeFilter === "string") ui.typeFilter = ss.typeFilter;
    if (typeof ss.statusFilter === "string") ui.statusFilter = ss.statusFilter;
    if (typeof ss.searchQuery === "string") {
      ui.searchQuery = ss.searchQuery;
      const inp = document.getElementById("studySearchInput");
      const clr = document.getElementById("btnClearSearch");
      if (inp) inp.value = ui.searchQuery;
      if (clr) clr.classList.toggle("hidden", !ui.searchQuery);
    }
    if (Array.isArray(ss.selectedSections)) {
      const validKeys = new Set(getAllSectionKeys());
      ui.selectedSections.clear();
      ss.selectedSections.forEach((k) => {
        if (validKeys.has(k)) ui.selectedSections.add(k);
      });
    } else {
      getAllSectionKeys().forEach((k) => ui.selectedSections.add(k));
    }
    if (typeof ss.kbDocId === "string" && KB.docs && KB.docs[ss.kbDocId]) {
      ui.kbDocId = ss.kbDocId;
    }
    ui.isShuffled = Array.isArray(ss.shuffledIds) && ss.shuffledIds.length > 0;
    return {
      restored: true,
      lastQuestionId: ss.lastQuestionId ?? null,
      shuffledIds: ui.isShuffled ? ss.shuffledIds : null,
    };
  }

  // 构建章节 -> 小节索引
  const chapterTreeData = [];
  (function buildTreeIndex() {
    const map = new Map();
    CHAPTER_ORDER.forEach((ch) => map.set(ch, new Map()));
    BANK.forEach((q) => {
      if (!map.has(q.chapter)) map.set(q.chapter, new Map());
      const sm = map.get(q.chapter);
      if (!sm.has(q.section)) sm.set(q.section, []);
      sm.get(q.section).push(q.id);
    });
    map.forEach((secMap, ch) => {
      const sections = [];
      let total = 0;
      secMap.forEach((ids, sec) => {
        const key = `${ch}|||${sec}`;
        ui.selectedSections.add(key);
        sections.push({ name: sec, key, count: ids.length });
        total += ids.length;
      });
      if (total > 0) chapterTreeData.push({ chapter: ch, total, sections });
    });
  })();

  const Q_BY_ID = new Map(BANK.map((q) => [q.id, q]));

  // ------------------------------------------------------------------------
  // 2. 安全富文本、公式与富文本渲染引擎（KaTeX + 离线纯 HTML 双重保障）
  // ------------------------------------------------------------------------
  const SAFE_HTML_TAG_RE = /<\/?(?:sub|sup|table(?:\s+class="[^"]*")?|tr|td|th|br\s*\/?|mark(?:\s+class="[^"]*")?|span(?:\s+class="[^"]*")?|strong|em|code|img(?:\s+(?:src="\.\/[^"]+"|alt="[^"]*"|class="[^"]*"|style="[^"]*"))+\s*\/?)>/gi;

  function escapeUnsafeLt(str) {
    // 保护合法白名单 HTML 标签，将裸露的 `<`（如 `Q<K`、`ΔH<0`）转义为 `&lt;`，防止浏览器吞字
    const stash = [];
    const safe = str.replace(SAFE_HTML_TAG_RE, (m) => {
      stash.push(m);
      return `\x01TAG${stash.length - 1}\x01`;
    });
    const escaped = safe.replace(/</g, "&lt;");
    return escaped.replace(/\x01TAG(\d+)\x01/g, (_, i) => stash[Number(i)]);
  }

  function extractBraced(str, startIdx) {
    if (str[startIdx] !== "{") return null;
    let depth = 0;
    for (let i = startIdx; i < str.length; i++) {
      if (str[i] === "{") depth++;
      else if (str[i] === "}") {
        depth--;
        if (depth === 0) return { content: str.slice(startIdx + 1, i), end: i + 1 };
      }
    }
    return null;
  }

  function fallbackLatexToHtml(expr) {
    let s = expr.trim();
    s = s.replace(/\\begin\{gathered\}|\\end\{gathered\}|\\begin\{aligned\}|\\end\{aligned\}/g, "");
    s = s.replace(/\\\\/g, "<br>");
    // 递归处理 \frac{num}{den}
    let guard = 0;
    while (s.includes("\\frac") && guard++ < 20) {
      const idx = s.indexOf("\\frac");
      let p = idx + 5;
      while (s[p] === " ") p++;
      const num = extractBraced(s, p);
      if (!num) break;
      let p2 = num.end;
      while (s[p2] === " ") p2++;
      const den = extractBraced(s, p2);
      if (!den) break;
      const html = `<span class="m-frac"><span class="m-num">${fallbackLatexToHtml(num.content)}</span><span class="m-den">${fallbackLatexToHtml(den.content)}</span></span>`;
      s = s.slice(0, idx) + html + s.slice(den.end);
    }
    // 递归处理 \sqrt[n]{body} 或 \sqrt{body}
    guard = 0;
    while (s.includes("\\sqrt") && guard++ < 20) {
      const idx = s.indexOf("\\sqrt");
      let p = idx + 5;
      let deg = "";
      if (s[p] === "[") {
        const close = s.indexOf("]", p);
        if (close !== -1) {
          deg = s.slice(p + 1, close);
          p = close + 1;
        }
      }
      while (s[p] === " ") p++;
      const body = extractBraced(s, p);
      if (!body) break;
      const degHtml = deg ? `<sup>${deg}</sup>` : "";
      const html = `<span class="m-sqrt">${degHtml}<span class="m-sqrt-rad">√</span><span class="m-sqrt-body">${fallbackLatexToHtml(body.content)}</span></span>`;
      s = s.slice(0, idx) + html + s.slice(body.end);
    }
    // \overline{x}, \text{...}, \mathrm{...}, \mathbf{...}
    s = s.replace(/\\overline\{([^{}]+)\}/g, '<span class="m-over">$1</span>');
    s = s.replace(/\\(?:text|mathrm|mathbf)\{([^{}]+)\}/g, "$1");
    // 常用符号替换
    const symMap = [
      [/\\rightleftharpoons\s*/g, " ⇌ "],
      [/\\leftrightharpoons\s*/g, " ⇌ "],
      [/\\Longleftrightarrow\s*/g, " ⇔ "],
      [/\\Leftrightarrow\s*/g, " ⇔ "],
      [/\\Rightarrow\s*|\\implies\s*/g, " ⇒ "],
      [/\\rightarrow\s*|\\longrightarrow\s*|\\to\s*/g, " → "],
      [/\\leftarrow\s*/g, " ← "],
      [/\\leftrightarrow\s*/g, " ↔ "],
      [/\\times\s*/g, "×"],
      [/\\cdot\s*/g, "·"],
      [/\\div\s*/g, "÷"],
      [/\\pm\s*/g, "±"],
      [/\\ominus\s*/g, "⊖"],
      [/\\theta\s*/g, "θ"],
      [/\\Theta\s*/g, "Θ"],
      [/\\Delta\s*/g, "Δ"],
      [/\\alpha\s*/g, "α"],
      [/\\beta\s*/g, "β"],
      [/\\gamma\s*/g, "γ"],
      [/\\mu\s*/g, "μ"],
      [/\\nu\s*/g, "ν"],
      [/\\xi\s*/g, "ξ"],
      [/\\omega\s*/g, "ω"],
      [/\\sum\s*/g, "∑"],
      [/\\prod\s*/g, "∏"],
      [/\\le\s*/g, "≤"],
      [/\\ge\s*/g, "≥"],
      [/\\ne\s*/g, "≠"],
      [/\\approx\s*/g, "≈"],
      [/\\ll\s*/g, "≪"],
      [/\\sim\s*/g, "～"],
      [/\\therefore\s*/g, "∴"],
      [/\\uparrow\s*/g, "↑"],
      [/\\downarrow\s*/g, "↓"],
      [/\\quad\s*/g, " &nbsp; "],
      [/\\left|\\right/g, ""],
      [/\\%/g, "%"],
      [/\\lg\b/g, "lg"],
      [/\\ln\b/g, "ln"],
      [/\\min\b/g, "min"],
      [/\\max\b/g, "max"],
    ];
    symMap.forEach(([re, rep]) => { s = s.replace(re, rep); });
    // 上下标
    s = s.replace(/_\{([^{}]+)\}/g, "<sub>$1</sub>");
    s = s.replace(/\^\{([^{}]+)\}/g, "<sup>$1</sup>");
    s = s.replace(/_([A-Za-z0-9])/g, "<sub>$1</sub>");
    s = s.replace(/\^([A-Za-z0-9+-])/g, "<sup>$1</sup>");
    s = s.replace(/[{}]/g, "");
    return s;
  }

  function renderMathExpr(expr, displayMode) {
    if (FORMULA_MODE !== "html" && window.katex && typeof window.katex.renderToString === "function") {
      try {
        return window.katex.renderToString(expr.trim(), {
          displayMode: !!displayMode,
          throwOnError: false,
          strict: false,
        }).replace(/\r?\n/g, " ");
      } catch {
        // fall through to built-in renderer
      }
    }
    const html = fallbackLatexToHtml(expr);
    return displayMode ? `<div class="m-block">${html}</div>` : html;
  }

  function renderRichText(raw) {
    if (!raw) return "";
    const mathStash = [];
    let s = String(raw);
    // 1) 提取 $$...$$ 块级公式
    s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr) => {
      mathStash.push(renderMathExpr(expr, true));
      return `\x02MATH${mathStash.length - 1}\x02`;
    });
    // 2) 提取 $...$ 行内公式
    s = s.replace(/\$([^$\n]+?)\$/g, (_, expr) => {
      mathStash.push(renderMathExpr(expr, false));
      return `\x02MATH${mathStash.length - 1}\x02`;
    });
    // 3) 转义裸露 `<` 保护白名单 HTML 标签
    s = escapeUnsafeLt(s);
    // 4) 还原公式
    s = s.replace(/\x02MATH(\d+)\x02/g, (_, i) => mathStash[Number(i)]);
    return s;
  }

  // KaTeX 异步加载完成后自动重渲染当前视图
  window.onKatexLoaded = function () {
    if (ui.view === "study") renderCurrentQuestion();
    else if (ui.view === "exam") renderExamView();
    else if (ui.view === "knowledge") renderKnowledgeDoc();
  };

  // ------------------------------------------------------------------------
  // 3. 智能 SOP 匹配（为每道填空/计算题自动推荐最对口的解题模板）
  // ------------------------------------------------------------------------
  function matchSopForQuestion(q) {
    if (!q || !KB.sopCards) return null;
    const hay = `${q.chapter} ${q.section} ${q.question}`;
    let best = null;
    let bestScore = 0;
    for (const card of KB.sopCards) {
      let score = 0;
      if (card.chapters.some((c) => q.chapter.startsWith(c))) score += 2;
      for (const kw of card.keywords) {
        if (hay.includes(kw)) score += 3;
      }
      if (score > bestScore) {
        bestScore = score;
        best = card;
      }
    }
    return bestScore >= 2 ? best : null;
  }

  // ------------------------------------------------------------------------
  // 4. 轻提示、可选轻粒子动效与里程碑庆祝弹窗（默认纯净无节日特效）
  // ------------------------------------------------------------------------
  function showToast(msg, variant = "normal") {
    const wrap = document.getElementById("toastWrap");
    const el = document.createElement("div");
    el.className = `toast ${variant === "accent" ? "accent" : variant === "warn" ? "warn" : ""}`;
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s";
      setTimeout(() => el.remove(), 260);
    }, 2400);
  }

  function spawnSparkles(x, y) {
    if (!FX.sparkles) return;
    const layer = document.getElementById("sparkleLayer");
    if (!layer) return;
    const icons = Array.isArray(FX.sparkleIcons) && FX.sparkleIcons.length ? FX.sparkleIcons : ["✨", "⭐", "🎯"];
    const cx = x || window.innerWidth * 0.5;
    const cy = y || window.innerHeight * 0.4;
    for (let i = 0; i < 8; i++) {
      const sp = document.createElement("span");
      sp.className = "sparkle-pt";
      sp.textContent = icons[i % icons.length];
      const angle = (Math.PI * 2 * i) / 8 + (Math.random() - 0.5) * 0.4;
      const dist = 46 + Math.random() * 52;
      sp.style.left = `${cx}px`;
      sp.style.top = `${cy}px`;
      sp.style.setProperty("--dx", `${Math.cos(angle) * dist}px`);
      sp.style.setProperty("--dy", `${Math.sin(angle) * dist - 20}px`);
      layer.appendChild(sp);
      setTimeout(() => sp.remove(), 950);
    }
  }

  function showCelebrateModal(icon, title, msg, sub = "") {
    if (FX.celebrationModal === false) return;
    document.getElementById("celebrateIcon").textContent = icon || "🎉";
    document.getElementById("celebrateTitle").textContent = title;
    document.getElementById("celebrateMsg").textContent = msg;
    document.getElementById("celebrateSub").textContent = sub;
    document.getElementById("celebrateModal").classList.remove("hidden");
    spawnSparkles(window.innerWidth * 0.5, window.innerHeight * 0.35);
  }

  let ambientRaf = null;
  const ambientCanvas = document.getElementById("ambientCanvas");
  const ambientCtx = ambientCanvas ? ambientCanvas.getContext("2d") : null;
  let particles = [];

  function resizeAmbient() {
    if (!ambientCanvas) return;
    ambientCanvas.width = window.innerWidth;
    ambientCanvas.height = window.innerHeight;
  }

  function initParticles() {
    if (!ambientCanvas) return;
    particles = [];
    const count = Math.min(36, Math.max(18, Math.floor(window.innerWidth / 36)));
    for (let i = 0; i < count; i++) {
      particles.push({
        x: Math.random() * ambientCanvas.width,
        y: Math.random() * ambientCanvas.height,
        r: 1.8 + Math.random() * 3.0,
        vy: 0.35 + Math.random() * 0.65,
        vx: (Math.random() - 0.5) * 0.35,
        alpha: 0.18 + Math.random() * 0.32,
      });
    }
  }

  function tickAmbient() {
    if (!ambientCtx || FX.ambient === "none" || !state.ambient) {
      ambientRaf = null;
      return;
    }
    ambientCtx.clearRect(0, 0, ambientCanvas.width, ambientCanvas.height);
    const isDark = state.theme === "dark";
    const fill = isDark ? "rgba(180, 200, 224, 0.55)" : "rgba(47, 93, 138, 0.24)";
    for (const p of particles) {
      p.y += p.vy;
      p.x += p.vx + Math.sin(p.y * 0.012) * 0.22;
      if (p.y > ambientCanvas.height + 10) {
        p.y = -10;
        p.x = Math.random() * ambientCanvas.width;
      }
      if (p.x > ambientCanvas.width + 10) p.x = -10;
      if (p.x < -10) p.x = ambientCanvas.width + 10;
      ambientCtx.globalAlpha = p.alpha;
      ambientCtx.fillStyle = fill;
      ambientCtx.beginPath();
      ambientCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ambientCtx.fill();
    }
    ambientCtx.globalAlpha = 1;
    ambientRaf = requestAnimationFrame(tickAmbient);
  }

  function applyAmbientUI() {
    const enabled = FX.ambient !== "none" && !!state.ambient;
    const btn = document.getElementById("btnAmbientToggle");
    const sBtn = document.getElementById("btnSettingAmbient");
    if (btn) btn.classList.toggle("active", enabled);
    if (sBtn) sBtn.textContent = enabled ? "已开启" : "已关闭";
    if (ambientCanvas) ambientCanvas.classList.toggle("ambient-off", !enabled);
    if (enabled && ambientCtx) {
      resizeAmbient();
      if (!particles.length) initParticles();
      if (!ambientRaf) tickAmbient();
    } else if (ambientRaf) {
      cancelAnimationFrame(ambientRaf);
      ambientRaf = null;
      if (ambientCtx) ambientCtx.clearRect(0, 0, ambientCanvas.width, ambientCanvas.height);
    }
  }

  function applyThemeUI() {
    document.documentElement.setAttribute("data-theme", state.theme);
    const isDark = state.theme === "dark";
    document.getElementById("themeIcon").textContent = isDark ? "☀️" : "🌙";
    document.getElementById("btnSettingTheme").textContent = isDark ? "切换浅色" : "切换深色";
    const meta = document.getElementById("metaThemeColor");
    if (meta) {
      meta.setAttribute(
        "content",
        isDark ? (THEME_CFG.darkThemeColor || "#11161D") : (THEME_CFG.lightThemeColor || "#F6F7F9")
      );
    }
  }

  // ------------------------------------------------------------------------
  // 5. 视图一：刷题中心（筛选、树、三模式、作答、笔记、滑动切题）
  // ------------------------------------------------------------------------
  function renderChapterTree() {
    const container = document.getElementById("chapterTree");
    let html = "";
    chapterTreeData.forEach((node, idx) => {
      const ch = node.chapter;
      const expanded = ui.expandedChapters.has(ch);
      const checkedCount = node.sections.filter((s) => ui.selectedSections.has(s.key)).length;
      const allChecked = checkedCount === node.sections.length;
      const someChecked = checkedCount > 0 && !allChecked;
      const shortCh = ch.replace(/^第/, "第");
      html += `
        <div class="ch-node">
          <div class="ch-head">
            <button class="ch-exp-btn" data-toggle-ch="${idx}" aria-label="展开小节">${expanded ? "▾" : "▸"}</button>
            <label class="ch-label">
              <input type="checkbox" data-ch-check="${idx}" ${allChecked ? "checked" : ""} data-indet="${someChecked ? "1" : "0"}">
              <span>${shortCh}</span>
            </label>
            <span class="ch-cnt">${node.total}</span>
          </div>
          <div class="sec-list ${expanded ? "" : "hidden"}">
            ${node.sections
              .map(
                (sec) => `
              <label class="sec-label">
                <span class="sec-label-left">
                  <input type="checkbox" data-sec-key="${sec.key.replace(/"/g, "&quot;")}" ${ui.selectedSections.has(sec.key) ? "checked" : ""}>
                  <span>${sec.name}</span>
                </span>
                <span class="ch-cnt">${sec.count}</span>
              </label>`
              )
              .join("")}
          </div>
        </div>`;
    });
    container.innerHTML = html;

    // 设置半选态
    container.querySelectorAll('input[data-indet="1"]').forEach((el) => {
      el.indeterminate = true;
    });
  }

  function updateDueChipLabel() {
    const dueBtn = document.getElementById("chipStatusDue");
    if (!dueBtn) return;
    const dueCnt = getDueReviewCount();
    dueBtn.textContent = dueCnt > 0 ? `⏰ 待复习 (${dueCnt})` : "⏰ 待复习";
  }

  function applyStudyFilters(preserveCurrentId = true, opts = {}) {
    flushPendingInputs();
    updateDueChipLabel();
    const prevId = opts.preferredQuestionId ?? ui.filteredIds[ui.currentIndex];
    const qText = ui.searchQuery.trim().toLowerCase();

    const list = BANK.filter((q) => {
      // 0) 同类变式专练模式优先
      if (Array.isArray(ui.variantFilterIds) && ui.variantFilterIds.length) {
        if (!ui.variantFilterIds.includes(q.id)) return false;
      } else if (ui.reasonFilter) {
        const recR = state.progress[q.id];
        if (!recR || recR.errorReason !== ui.reasonFilter) return false;
      } else {
        // 1) 章节/小节筛选
        if (!ui.selectedSections.has(`${q.chapter}|||${q.section}`)) return false;
        // 2) 题型筛选
        if (ui.typeFilter !== "all" && q.type !== ui.typeFilter) return false;
        // 3) 错题消灭模式强制只看错题本
        const rec = state.progress[q.id];
        if (ui.mode === "wrong_clear") {
          if (!rec || rec.status !== "wrong") return false;
        } else {
          if (ui.statusFilter === "unseen" && rec) return false;
          if (ui.statusFilter === "wrong" && (!rec || rec.status !== "wrong")) return false;
          if (ui.statusFilter === "due" && !isQuestionDueForReview(q.id)) return false;
          if (ui.statusFilter === "favorite" && !state.favorites[q.id]) return false;
          if (ui.statusFilter === "noted" && !hasAnyNote(q.id)) return false;
        }
      }
      // 4) 关键词搜索（同时匹配考点标签 tags）
      if (qText) {
        const tagsStr = Array.isArray(q.tags) ? q.tags.join(" ") : "";
        const hay = `${q.chapter} ${q.section} ${tagsStr} ${q.question} ${q.options.join(" ")} ${q.answer} ${q.explanation} ${state.notes[q.id] || ""}`
          .replace(/<[^>]+>/g, "")
          .toLowerCase();
        if (!hay.includes(qText)) return false;
      }
      return true;
    });

    const filteredSet = new Set(list.map((q) => q.id));
    if (Array.isArray(opts.restoredShuffledIds) && opts.restoredShuffledIds.length) {
      const kept = opts.restoredShuffledIds.filter((id) => filteredSet.has(id));
      const keptSet = new Set(kept);
      const extras = list.map((q) => q.id).filter((id) => !keptSet.has(id));
      ui.filteredIds = kept.concat(extras);
      ui.isShuffled = true;
    } else {
      ui.filteredIds = list.map((q) => q.id);
      ui.isShuffled = false;
    }

    if ((preserveCurrentId || opts.preferredQuestionId != null) && prevId != null && ui.filteredIds.includes(prevId)) {
      ui.currentIndex = ui.filteredIds.indexOf(prevId);
    } else {
      ui.currentIndex = 0;
    }
    ui.revealedAnswer = ui.mode === "recite";
    ui.revealedSop = false;
    if (!opts.skipSaveSession) saveSessionState(true);
    renderCurrentQuestion();
  }

  function checkChapterCompletion(chapterName) {
    if (state.celebratedChapters[chapterName]) return;
    const chQs = BANK.filter((q) => q.chapter === chapterName);
    const done = chQs.filter((q) => state.progress[q.id] && state.progress[q.id].status === "mastered").length;
    if (chQs.length > 0 && done === chQs.length) {
      state.celebratedChapters[chapterName] = true;
      saveState();
      showCelebrateModal(
        "🏆",
        `恭喜完成「${chapterName}」！`,
        `本章全部 ${chQs.length} 道题均已掌握，复习进度稳步推进！`,
        "继续保持当前节奏"
      );
    }
  }

  function recordOutcome(qid, outcome, chosenKey = null, clickEvent = null) {
    const q = Q_BY_ID.get(qid);
    if (!q) return;
    const prev = state.progress[qid] || { status: "unseen", wrongCount: 0, clearStreak: 0, attempts: 0 };
    const now = Date.now();
    prev.attempts = (prev.attempts || 0) + 1;
    prev.lastReviewedAt = now;
    if (chosenKey !== null) prev.lastChoice = chosenKey;

    if (outcome === "mastered") {
      state.streak = (state.streak || 0) + 1;
      if (state.streak > (state.bestStreak || 0)) state.bestStreak = state.streak;

      // 错题消灭模式：同一错题连续答对 2 次自动移出
      if (prev.status === "wrong") {
        prev.clearStreak = (prev.clearStreak || 0) + 1;
        if (prev.clearStreak >= 2) {
          prev.status = "mastered";
          prev.clearStreak = 0;
          prev.nextReviewAt = now + Number(SR_MIN.mastered || 4320) * 60000;
          showToast("🎉 连续答对 2 次！已将该错题自动移出错题本！", "accent");
          spawnSparkles(clickEvent?.clientX, clickEvent?.clientY);
        } else {
          prev.nextReviewAt = now + Number(SR_MIN.wrongClear1 || 60) * 60000;
          showToast("🔥 错题消灭进度 1/2！再答对 1 次就彻底移出！", "accent");
        }
      } else {
        prev.status = "mastered";
        prev.nextReviewAt = now + Number(SR_MIN.mastered || 4320) * 60000;
        spawnSparkles(clickEvent?.clientX, clickEvent?.clientY);
        if (Array.isArray(FX.encouragements) && FX.encouragements.length && Math.random() < 0.6) {
          showToast(FX.encouragements[Math.floor(Math.random() * FX.encouragements.length)], "accent");
        }
      }

      const milestone = Number(FX.streakMilestone || 5);
      if (milestone > 0 && state.streak > 0 && state.streak % milestone === 0) {
        showCelebrateModal(
          "🎯",
          `连续答对 ${state.streak} 题！`,
          "思路清晰，保持当前做题节奏！",
          `当前最高连对纪录：${state.bestStreak} 题`
        );
      }
    } else if (outcome === "review") {
      prev.status = "review";
      prev.nextReviewAt = now + Number(SR_MIN.review || 720) * 60000;
      showToast("🟡 已标记为「需巩固」，已加入间隔复习队列");
    } else if (outcome === "wrong") {
      state.streak = 0;
      prev.status = "wrong";
      prev.wrongCount = (prev.wrongCount || 0) + 1;
      prev.clearStreak = 0;
      prev.nextReviewAt = now + Number(SR_MIN.wrong || 10) * 60000;
      showToast("❌ 已加入错题本与待复习队列，可在下方一键标错因！", "warn");
    }

    state.progress[qid] = prev;
    updateDueChipLabel();
    saveState();
    checkChapterCompletion(q.chapter);
  }

  function renderCurrentQuestion() {
    const card = document.getElementById("questionCard");
    const counter = document.getElementById("studyCounter");
    const modeBadge = document.getElementById("studyModeBadge");
    const streakBadge = document.getElementById("streakBadge");
    const btnPrev = document.getElementById("btnPrevQ");
    const btnNext = document.getElementById("btnNextQ");
    const btnFav = document.getElementById("btnFavQ");
    const favIcon = document.getElementById("favIcon");
    const toggleAnsLabel = document.getElementById("toggleAnsLabel");

    const modeLabels = {
      practice: "✍️ 刷题模式",
      recite: "👀 背题模式",
      wrong_clear: "🔥 错题消灭（连对2次移出）",
    };
    if (Array.isArray(ui.variantFilterIds) && ui.variantFilterIds.length) {
      modeBadge.textContent = `🔁 同类变式专练（${ui.variantFilterIds.length} 题）`;
    } else if (ui.reasonFilter) {
      modeBadge.textContent = `🏷️ 错因专练：${ui.reasonFilter}`;
    } else if (ui.statusFilter === "due") {
      modeBadge.textContent = "⏰ 间隔复习队列";
    } else {
      modeBadge.textContent = modeLabels[ui.mode];
    }
    modeBadge.classList.toggle("wrong-mode", ui.mode === "wrong_clear" || !!ui.reasonFilter);

    if (state.streak >= 2) {
      streakBadge.textContent = `🔥 连对 ${state.streak}`;
      streakBadge.classList.remove("hidden");
    } else {
      streakBadge.classList.add("hidden");
    }

    if (!ui.filteredIds.length) {
      counter.textContent = "0 / 0";
      btnPrev.disabled = true;
      btnNext.disabled = true;
      btnFav.classList.remove("fav-active");
      favIcon.textContent = "☆";
      const emptyMsg =
        ui.mode === "wrong_clear"
          ? "太棒了！当前筛选范围内已经没有待消灭的错题啦"
          : ui.statusFilter === "due"
          ? "太棒了！当前暂无到期的间隔复习题，可以继续刷未做新题。"
          : "当前筛选条件下暂无题目，请尝试调整左侧章节、题型或搜索关键词。";
      card.innerHTML = `
        <div class="empty-state">
          <div class="empty-ico">${ui.mode === "wrong_clear" || ui.statusFilter === "due" ? "🎉" : "📭"}</div>
          <h3>${ui.mode === "wrong_clear" ? "错题已清空！" : ui.statusFilter === "due" ? "今日待复习已清空！" : "没有匹配的题目"}</h3>
          <p>${emptyMsg}</p>
          <button id="btnResetFilters" class="action-btn primary" style="margin-top:10px;">重置全部筛选</button>
        </div>`;
      const rf = document.getElementById("btnResetFilters");
      if (rf) {
        rf.onclick = () => {
          ui.mode = "practice";
          ui.typeFilter = "all";
          ui.statusFilter = "all";
          ui.reasonFilter = null;
          ui.variantFilterIds = null;
          ui.searchQuery = "";
          document.getElementById("studySearchInput").value = "";
          chapterTreeData.forEach((n) => n.sections.forEach((s) => ui.selectedSections.add(s.key)));
          syncFilterControls();
          renderChapterTree();
          applyStudyFilters(false);
        };
      }
      return;
    }

    if (ui.currentIndex >= ui.filteredIds.length) ui.currentIndex = ui.filteredIds.length - 1;
    if (ui.currentIndex < 0) ui.currentIndex = 0;

    const qid = ui.filteredIds[ui.currentIndex];
    const q = Q_BY_ID.get(qid);
    const rec = state.progress[qid];
    const isFav = !!state.favorites[qid];
    const noteText = state.notes[qid] || "";
    const handStrokes = (state.handNotes && state.handNotes[qid]) || [];
    const hnPrefs = Object.assign(
      { tab: "hand", color: "#1E2923", sizeIdx: 0, bg: "lined", heightIdx: 0 },
      state.handNotePrefs || {}
    );
    state.handNotePrefs = hnPrefs;
    const isMulti = isMultiChoiceType(q.type);
    const isChoiceOrJudge = q.type === "选择题" || q.type === "判断题" || isMulti;
    const restoredChoice =
      ui.mode === "practice" && isChoiceOrJudge && !ui.redoOverride[qid] && rec && rec.lastChoice !== undefined && rec.lastChoice !== null
        ? rec.lastChoice
        : undefined;
    const chosen = ui.sessionAnswered[qid] !== undefined ? ui.sessionAnswered[qid] : restoredChoice;
    const showAns = ui.mode === "recite" || ui.revealedAnswer || chosen !== undefined;
    const sop = matchSopForQuestion(q);

    counter.textContent = `${ui.currentIndex + 1} / ${ui.filteredIds.length}`;
    btnPrev.disabled = ui.currentIndex === 0;
    btnNext.disabled = ui.currentIndex === ui.filteredIds.length - 1;
    btnFav.classList.toggle("fav-active", isFav);
    favIcon.textContent = isFav ? "★" : "☆";
    toggleAnsLabel.textContent = showAns ? "收起答案" : "展开答案";

    const typeCls = q.type === "计算题" ? "calc" : q.type === "判断题" ? "judge" : "";
    let statusBadgeHtml = "";
    if (rec?.status === "wrong") {
      statusBadgeHtml = `<span class="badge badge-clear">❌ 错题本 · 连对 ${rec.clearStreak || 0}/2</span>`;
    } else if (rec?.status === "mastered") {
      statusBadgeHtml = `<span class="badge badge-mastered">✅ 已掌握</span>`;
    } else if (rec?.status === "review") {
      statusBadgeHtml = `<span class="badge" style="background:var(--accent-soft);color:var(--accent);border:1px solid var(--accent-border);">🟡 需巩固</span>`;
    }

    // 选项渲染（单选 / 多选 / 判断 / 主观题）
    let interactionHtml = "";
    if (isMulti) {
      const ansSet = new Set(normalizeMultiAnswer(q.answer).split(",").filter(Boolean));
      const pickedArr = chosen !== undefined
        ? normalizeMultiAnswer(chosen).split(",").filter(Boolean)
        : (ui.multiPending[qid] || []);
      const pickedSet = new Set(pickedArr);
      interactionHtml = `<div class="options-list">`;
      (q.options || []).forEach((opt) => {
        const key = opt.charAt(0).toUpperCase();
        let cls = "";
        if (showAns) {
          if (ansSet.has(key)) cls = "correct";
          else if (pickedSet.has(key)) cls = "wrong";
        } else if (pickedSet.has(key)) {
          cls = "selected";
        }
        interactionHtml += `<button class="option-btn ${cls}" data-multi-key="${key}"><span class="multi-check-mark">${pickedSet.has(key) || (showAns && ansSet.has(key)) ? "✓" : ""}</span><span>${renderRichText(opt)}</span></button>`;
      });
      interactionHtml += `</div>`;
      if (ui.mode !== "recite" && chosen === undefined) {
        interactionHtml += `
          <div class="multi-submit-bar">
            <span style="font-size:13px;color:var(--text-secondary);">多选题已选：<strong>${pickedArr.length ? pickedArr.join("、") : "未选择"}</strong></span>
            <button id="btnSubmitMulti" class="action-btn primary" type="button" ${pickedArr.length ? "" : "disabled"}>✅ 提交多选答案</button>
          </div>`;
      }
    } else if (q.type === "选择题" || q.type === "判断题") {
      const isJudge = q.type === "判断题";
      const opts = isJudge ? ["√", "×"] : q.options;
      interactionHtml = `<div class="options-list ${isJudge ? "judge-grid" : ""}">`;
      opts.forEach((opt) => {
        const key = isJudge ? opt : opt.charAt(0);
        let cls = "";
        if (showAns) {
          if (key === q.answer) cls = "correct";
          else if (chosen === key && key !== q.answer) cls = "wrong";
        } else if (chosen === key) {
          cls = "selected";
        }
        const label = isJudge ? (opt === "√" ? "✓ 正确（√）" : "✕ 错误（×）") : renderRichText(opt);
        interactionHtml += `<button class="option-btn ${cls}" data-opt-key="${key}"><span>${label}</span></button>`;
      });
      interactionHtml += `</div>`;
    } else {
      // 填空题 & 计算题：支持先看 SOP 提示再看答案 + 手动自评
      interactionHtml = `
        <div class="subjective-actions">
          ${sop ? `<button id="btnShowSopHint" class="action-btn accent">💡 ${ui.revealedSop ? "收起" : "先看"} SOP 解题提示</button>` : ""}
          <button id="btnRevealSubjAns" class="action-btn primary">${showAns ? "🙈 收起参考答案" : "👀 查看参考答案"}</button>
          <button id="btnOpenScratchFromQ" class="action-btn secondary">✏️ 打开草稿纸演算</button>
        </div>`;
      if (ui.revealedSop && sop) {
        interactionHtml += `
          <div class="sop-hint-box">
            <div class="sop-hint-title">🧭 推荐解题模板：${sop.title}</div>
            <ul>${sop.steps.map((st) => `<li>${renderRichText(st)}</li>`).join("")}</ul>
          </div>`;
      }
    }

    const hnSizes = [2.2, 4.0, 7.2];
    const hnSizeLabels = ["细", "中", "粗"];
    const hnHeights = [340, 480, 660];
    const hnBgLabels = { lined: "📃 横线", dot: "⠿ 点阵", plain: "⬜ 白纸" };

    const stemStrokes = (state.stemMarks && state.stemMarks[qid]) || [];
    const sdPrefs = Object.assign(
      { mode: "pen", color: "#D63B47", sizeIdx: 0, visible: true },
      state.stemDrawPrefs || {}
    );
    state.stemDrawPrefs = sdPrefs;

    const expStrokes = (state.expMarks && state.expMarks[qid]) || [];
    const edPrefs = Object.assign(
      { mode: "pen", color: "#D63B47", sizeIdx: 0, visible: true },
      state.expDrawPrefs || {}
    );
    state.expDrawPrefs = edPrefs;

    const overlaySizeLabels = ["细", "粗"];

    function buildOverlayToolsHtml(isActive, prefs, strokeCount, ids, colorAttr, idleHint) {
      if (isActive) {
        return `<div class="stem-draw-tools">
             <button class="stem-swatch ${prefs.color === "#1E2923" ? "active" : ""}" data-${colorAttr}="#1E2923" style="--sw:#1E2923" title="黑笔（深色自动转白）"></button>
             <button class="stem-swatch ${prefs.color === "#D63B47" ? "active" : ""}" data-${colorAttr}="#D63B47" style="--sw:#D63B47" title="批注红"></button>
             <button class="stem-swatch ${prefs.color === "#F5B700" ? "active" : ""}" data-${colorAttr}="#F5B700" style="--sw:#F5B700" title="荧光黄"></button>
             <button class="stem-swatch ${prefs.color === "#2563EB" ? "active" : ""}" data-${colorAttr}="#2563EB" style="--sw:#2563EB" title="墨蓝"></button>
             <button class="stem-swatch ${prefs.color === "#2D6A4F" ? "active" : ""}" data-${colorAttr}="#2D6A4F" style="--sw:#2D6A4F" title="深绿"></button>
             <button id="${ids.pen}" class="stem-tool-btn ${prefs.mode === "pen" ? "active" : ""}" type="button">✒️ 笔</button>
             <button id="${ids.hl}" class="stem-tool-btn ${prefs.mode === "hl" ? "active" : ""}" type="button">🖍️ 荧光</button>
             <button id="${ids.eraser}" class="stem-tool-btn ${prefs.mode === "eraser" ? "active" : ""}" type="button">🧽 擦</button>
             <button id="${ids.size}" class="stem-tool-btn" type="button">${overlaySizeLabels[prefs.sizeIdx] || "细"}</button>
             <button id="${ids.undo}" class="stem-tool-btn" type="button">↩️ 撤销</button>
             <button id="${ids.clear}" class="stem-tool-btn danger" type="button">🗑️ 清空</button>
             <button id="${ids.visible}" class="stem-tool-btn" type="button">${prefs.visible === false ? "👁️ 显示" : "🙈 隐藏"}</button>
           </div>`;
      }
      if (strokeCount) {
        return `<div class="stem-draw-tools">
             <button id="${ids.visible}" class="stem-tool-btn" type="button">${prefs.visible === false ? "👁️ 显示批注" : "🙈 暂隐批注"}</button>
             <button id="${ids.clear}" class="stem-tool-btn danger" type="button">🗑️ 清空</button>
           </div>`;
      }
      return `<span class="stem-mark-hint">${idleHint}</span>`;
    }

    // 答案解析（支持直接绘画/写字/荧光标记并持久化）+ 填空/计算自评三按钮
    let ansHtml = "";
    if (showAns) {
      const canRedo = ui.mode === "practice" && isChoiceOrJudge && chosen !== undefined;
      const expToolsHtml = buildOverlayToolsHtml(
        ui.expDrawActive,
        edPrefs,
        expStrokes.length,
        {
          pen: "btnEdPen",
          hl: "btnEdHl",
          eraser: "btnEdEraser",
          size: "btnEdSize",
          undo: "btnEdUndo",
          clear: "btnEdClear",
          visible: "btnEdVisible",
        },
        "ed-color",
        "点左侧开关可在答案与解析上圈画写字并自动保存"
      );
      const kbAnchorBtn =
        q.kbAnchor && q.kbAnchor.heading
          ? `<button id="btnJumpKbAnchor" class="ans-link-btn" type="button">📘 对应考点：${escapeUnsafeLt(q.kbAnchor.heading)}</button>`
          : "";
      const variantIds = findVariantIds(q);
      const variantBtn = variantIds.length
        ? `<button id="btnPracticeVariants" class="ans-link-btn variant-btn" type="button">🔁 练同类变式 (${variantIds.length}题)</button>`
        : "";
      const exitSpecialBtn =
        ui.variantFilterIds || ui.reasonFilter
          ? `<button id="btnClearSpecialFilter" class="ans-link-btn" type="button">↩ 返回完整题单</button>`
          : "";
      const linksBarHtml =
        kbAnchorBtn || variantBtn || exitSpecialBtn
          ? `<div class="ans-links-bar">${kbAnchorBtn}${variantBtn}${exitSpecialBtn}</div>`
          : "";

      const showErrorReasons = rec && (rec.status === "wrong" || rec.status === "review");
      const errorReasonHtml = showErrorReasons
        ? `<div class="error-reason-bar">
             <span class="error-reason-label">🏷️ 错因归类：</span>
             ${ERROR_REASONS.map(
               (er) => `<button class="reason-pill ${rec.errorReason === er.key ? "active" : ""}" data-err-reason="${er.key}" type="button">${er.label}</button>`
             ).join("")}
           </div>`
        : "";

      ansHtml = `
        <div class="answer-box">
          <div class="answer-head-row">
            <div class="answer-title">✅ 参考答案${chosen !== undefined ? ` <span style="font-weight:600;font-size:12.5px;color:var(--text-muted);">（你的选择：${chosen}）</span>` : ""}</div>
            ${canRedo ? `<button id="btnRedoQuestion" class="btn-redo-q" type="button">🔄 重做本题</button>` : ""}
          </div>
          <div class="stem-draw-bar exp-draw-bar">
            <div class="stem-draw-left">
              <button id="btnExpDrawToggle" class="stem-toggle-btn ${ui.expDrawActive ? "active" : ""}" type="button">
                ${ui.expDrawActive ? "🖍️ 圈画中 · 点此关闭" : "🖍️ 解析圈画"}<span id="expCountTag">${expStrokes.length ? ` (${expStrokes.length}笔)` : ""}</span>
              </button>
            </div>
            ${expToolsHtml}
          </div>
          <div id="expStage" class="q-stem-stage exp-mark-stage ${ui.expDrawActive ? "drawing-active" : ""} ${edPrefs.visible === false ? "marks-hidden" : ""}">
            <div class="answer-content">${renderRichText(q.answer)}</div>
            ${
              q.explanation
                ? `<div class="explanation-box">
                    <div class="explanation-title">💡 详细解析</div>
                    <div class="explanation-content">${renderRichText(q.explanation)}</div>
                  </div>`
                : ""
            }
            <canvas id="expDrawCanvas" class="stem-draw-canvas"></canvas>
          </div>
          ${linksBarHtml}
          ${errorReasonHtml}
        </div>`;

      if (isSubjectiveType(q.type) && ui.mode !== "recite") {
        ansHtml += `
          <div class="self-rate-row">
            <button class="rate-btn mastered ${rec?.status === "mastered" ? "active" : ""}" data-rate="mastered">✅ 已掌握</button>
            <button class="rate-btn review ${rec?.status === "review" ? "active" : ""}" data-rate="review">🟡 需巩固</button>
            <button class="rate-btn wrong ${rec?.status === "wrong" ? "active" : ""}" data-rate="wrong">❌ 做错了</button>
          </div>`;
      }
    }

    activeNoteFlush = null;
    activeHandStrokeFlush = null;
    activeStemStrokeFlush = null;
    activeExpStrokeFlush = null;
    activeStemRedraw = null;
    activeExpRedraw = null;
    if (activeStemResizeObserver) {
      activeStemResizeObserver.disconnect();
      activeStemResizeObserver = null;
    }
    if (activeExpResizeObserver) {
      activeExpResizeObserver.disconnect();
      activeExpResizeObserver = null;
    }

    const stemToolsHtml = buildOverlayToolsHtml(
      ui.stemDrawActive,
      sdPrefs,
      stemStrokes.length,
      {
        pen: "btnSdPen",
        hl: "btnSdHl",
        eraser: "btnSdEraser",
        size: "btnSdSize",
        undo: "btnSdUndo",
        clear: "btnSdClear",
        visible: "btnSdVisible",
      },
      "sd-color",
      "点左侧开关可用普通电容笔直接在题干圈画并自动保存"
    );

    const tagsHtml =
      Array.isArray(q.tags) && q.tags.length
        ? `<div class="q-tags-row">${q.tags
            .map((t) => `<button class="q-tag-chip" data-filter-tag="${escapeUnsafeLt(t)}" type="button"># ${escapeUnsafeLt(t)}</button>`)
            .join("")}</div>`
        : "";

    card.innerHTML = `
      <div class="q-meta">
        <div class="q-badges">
          <span class="badge badge-type ${typeCls}">${q.type}</span>
          <span class="badge badge-ch">${q.chapter}</span>
          <span class="badge badge-ch">${q.section}</span>
          ${statusBadgeHtml}
        </div>
        <span style="font-size:12.5px;color:var(--text-muted);font-weight:700;">#${q.id}</span>
      </div>
      ${tagsHtml}
      <div class="stem-draw-bar">
        <div class="stem-draw-left">
          <button id="btnStemDrawToggle" class="stem-toggle-btn ${ui.stemDrawActive ? "active" : ""}" type="button">
            ${ui.stemDrawActive ? "🖍️ 圈画中 · 点此关闭" : "🖍️ 题干圈画"}<span id="stemCountTag">${stemStrokes.length ? ` (${stemStrokes.length}笔)` : ""}</span>
          </button>
        </div>
        ${stemToolsHtml}
      </div>
      <div id="stemStage" class="q-stem-stage ${ui.stemDrawActive ? "drawing-active" : ""} ${sdPrefs.visible === false ? "marks-hidden" : ""}">
        <div class="q-stem">${renderRichText(q.question).replace(/\n/g, "<br>")}</div>
        <canvas id="stemDrawCanvas" class="stem-draw-canvas"></canvas>
      </div>
      ${interactionHtml}
      ${ansHtml}
      <div class="note-section">
        <div class="note-header">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <span>📝 单题笔记 / 手写作答</span>
            <div class="note-mode-tabs">
              <button class="note-tab-btn ${hnPrefs.tab === "hand" ? "active" : ""}" data-note-tab="hand">
                ✍️ 手写笔记${handStrokes.length ? ` (${handStrokes.length}笔)` : ""}
              </button>
              <button class="note-tab-btn ${hnPrefs.tab === "text" ? "active" : ""}" data-note-tab="text">
                ⌨️ 文字笔记${noteText.trim() ? " ●" : ""}
              </button>
            </div>
          </div>
          <span id="noteSavedTag" class="note-saved"></span>
        </div>

        <div id="handNoteBox" class="hand-note-box ${hnPrefs.tab === "hand" ? "" : "hidden"} ${ui.handNoteFullscreen ? "fullscreen" : ""}">
          <div class="hand-note-toolbar">
            <div class="hn-colors">
              <button class="hn-swatch ${hnPrefs.color === "#1E2923" ? "active" : ""}" data-hn-color="#1E2923" style="--sw:#1E2923" title="黑笔（深色自动转白）"></button>
              <button class="hn-swatch ${hnPrefs.color === "#C83E47" ? "active" : ""}" data-hn-color="#C83E47" style="--sw:#C83E47" title="批注红"></button>
              <button class="hn-swatch ${hnPrefs.color === "#2563EB" ? "active" : ""}" data-hn-color="#2563EB" style="--sw:#2563EB" title="墨蓝"></button>
              <button class="hn-swatch ${hnPrefs.color === "#2D6A4F" ? "active" : ""}" data-hn-color="#2D6A4F" style="--sw:#2D6A4F" title="深绿"></button>
            </div>
            <button id="btnHnPen" class="hn-btn active" type="button">✒️ 笔</button>
            <button id="btnHnSize" class="hn-btn" type="button">${hnSizeLabels[hnPrefs.sizeIdx]}</button>
            <button id="btnHnEraser" class="hn-btn" type="button">🧽 擦</button>
            <button id="btnHnPan" class="hn-btn" type="button" title="拖动画布（也支持随时双指拖动缩放）">✋ 拖动</button>
            <button id="btnHnUndo" class="hn-btn" type="button">↩️ 撤销</button>
            <button id="btnHnClear" class="hn-btn danger" type="button">🗑️ 清空</button>
            <button id="btnHnBg" class="hn-btn" type="button">${hnBgLabels[hnPrefs.bg] || "📃 横线"}</button>
            <button id="btnHnHeight" class="hn-btn" type="button" title="切换画板高度">↕ 加高</button>
            <button id="btnHnFullscreen" class="hn-btn" type="button">${ui.handNoteFullscreen ? "⤡ 退出全屏" : "⤢ 全屏写"}</button>
          </div>
          <div id="hnCanvasWrap" class="hn-canvas-wrap bg-${hnPrefs.bg}" style="height:${hnHeights[hnPrefs.heightIdx] || 340}px;">
            <canvas id="hnCanvas" class="hn-canvas"></canvas>
            <div id="hnPlaceholder" class="hn-placeholder ${handStrokes.length ? "hidden" : ""}">
              ✏️ 无限可拖动画板：普通电容笔直接写答案与笔记，双指或点「✋ 拖动」可自由拖移缩放（每题自动保存）
            </div>
            <div class="hn-hud" aria-label="笔记画布导航">
              <button id="btnHnZoomOut" class="hn-hud-btn" type="button" title="缩小">－</button>
              <button id="btnHnZoomReset" class="hn-hud-btn hn-hud-zoom" type="button" title="重置缩放">100%</button>
              <button id="btnHnZoomIn" class="hn-hud-btn" type="button" title="放大">＋</button>
              <button id="btnHnMoreSpace" class="hn-hud-btn" type="button" title="向下移出新空白空间">⬇️ 向下新空间</button>
              <button id="btnHnCenter" class="hn-hud-btn" type="button" title="回到初始位置">📍 回原点</button>
            </div>
          </div>
        </div>

        <div id="textNoteWrap" class="${hnPrefs.tab === "text" ? "" : "hidden"}">
          <textarea id="qNoteInput" class="note-textarea" placeholder="记录本题公式坑、个人理解或易错点…">${noteText.replace(/</g, "&lt;")}</textarea>
        </div>
      </div>`;

    // 初始化题干与解析直接圈画批注层
    initStemAnnotation(qid);
    if (showAns) initExpAnnotation(qid);

    // 绑定考点标签点击筛选
    card.querySelectorAll("[data-filter-tag]").forEach((btn) => {
      btn.onclick = () => {
        const kw = btn.dataset.filterTag;
        ui.variantFilterIds = null;
        ui.reasonFilter = null;
        ui.searchQuery = kw;
        const inp = document.getElementById("studySearchInput");
        const clr = document.getElementById("btnClearSearch");
        if (inp) inp.value = kw;
        if (clr) clr.classList.remove("hidden");
        applyStudyFilters(false);
        showToast(`🔍 已按考点「${kw}」筛选`, "accent");
      };
    });

    // 绑定「知识库对应考点」一键跳转（同时兼容 docId 与 doc 字段）
    const kbJumpBtn = document.getElementById("btnJumpKbAnchor");
    if (kbJumpBtn && q.kbAnchor) {
      kbJumpBtn.onclick = () => jumpToKnowledgeAnchor(q.kbAnchor.docId || q.kbAnchor.doc, q.kbAnchor.heading);
    }

    // 绑定「练同类变式」
    const varBtn = document.getElementById("btnPracticeVariants");
    if (varBtn) {
      varBtn.onclick = () => {
        const vIds = findVariantIds(q);
        if (!vIds.length) return;
        ui.reasonFilter = null;
        ui.variantFilterIds = vIds.concat([qid]);
        applyStudyFilters(false, { preferredQuestionId: vIds[0] });
        showToast(`🔁 已切入同类变式专练（共 ${vIds.length + 1} 题）`, "accent");
      };
    }

    const clearSpBtn = document.getElementById("btnClearSpecialFilter");
    if (clearSpBtn) {
      clearSpBtn.onclick = () => {
        ui.variantFilterIds = null;
        ui.reasonFilter = null;
        applyStudyFilters(true);
      };
    }

    // 绑定「错因一键归类」
    card.querySelectorAll("[data-err-reason]").forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.errReason;
        const r = state.progress[qid];
        if (!r) return;
        r.errorReason = r.errorReason === key ? "" : key;
        saveState();
        renderCurrentQuestion();
      };
    });

    // 绑定「重做本题」按钮
    const redoBtn = document.getElementById("btnRedoQuestion");
    if (redoBtn) {
      redoBtn.onclick = () => {
        delete ui.sessionAnswered[qid];
        delete ui.multiPending[qid];
        ui.redoOverride[qid] = true;
        ui.revealedAnswer = false;
        renderCurrentQuestion();
      };
    }

    // 绑定多选题勾选与提交
    card.querySelectorAll("[data-multi-key]").forEach((btn) => {
      btn.onclick = () => {
        if (ui.mode === "recite" || chosen !== undefined) return;
        const k = btn.dataset.multiKey;
        const set = new Set(ui.multiPending[qid] || []);
        if (set.has(k)) set.delete(k);
        else set.add(k);
        ui.multiPending[qid] = Array.from(set).sort();
        renderCurrentQuestion();
      };
    });
    const btnSubMulti = document.getElementById("btnSubmitMulti");
    if (btnSubMulti) {
      btnSubMulti.onclick = (e) => {
        const picked = (ui.multiPending[qid] || []).slice().sort().join(",");
        if (!picked) return;
        ui.sessionAnswered[qid] = picked;
        delete ui.multiPending[qid];
        delete ui.redoOverride[qid];
        ui.revealedAnswer = true;
        const isCorrect = normalizeMultiAnswer(picked) === normalizeMultiAnswer(q.answer);
        recordOutcome(qid, isCorrect ? "mastered" : "wrong", picked, e);
        renderCurrentQuestion();
      };
    }

    // 绑定单选/判断点击（即时判分）
    card.querySelectorAll("[data-opt-key]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        if (ui.mode === "recite") return;
        const key = btn.getAttribute("data-opt-key");
        if (chosen !== undefined) return;
        ui.sessionAnswered[qid] = key;
        delete ui.redoOverride[qid];
        ui.revealedAnswer = true;
        const isCorrect = key === q.answer;
        recordOutcome(qid, isCorrect ? "mastered" : "wrong", key, e);
        renderCurrentQuestion();
      });
    });

    // 绑定填空/计算操作
    const sopBtn = document.getElementById("btnShowSopHint");
    if (sopBtn) {
      sopBtn.onclick = () => {
        ui.revealedSop = !ui.revealedSop;
        renderCurrentQuestion();
      };
    }
    const revBtn = document.getElementById("btnRevealSubjAns");
    if (revBtn) {
      revBtn.onclick = () => {
        ui.revealedAnswer = !ui.revealedAnswer;
        renderCurrentQuestion();
      };
    }
    const scrBtn = document.getElementById("btnOpenScratchFromQ");
    if (scrBtn) scrBtn.onclick = () => openScratchpad();

    // 绑定自评三按钮
    card.querySelectorAll(".rate-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        const rate = btn.getAttribute("data-rate");
        recordOutcome(qid, rate, null, e);
        if (ui.mode === "wrong_clear" && rate === "mastered" && state.progress[qid]?.status === "mastered") {
          setTimeout(() => applyStudyFilters(false), 450);
        } else {
          renderCurrentQuestion();
        }
      });
    });

    // 绑定单题笔记标签切换（手写 / 文字）
    card.querySelectorAll("[data-note-tab]").forEach((btn) => {
      btn.onclick = () => {
        flushPendingInputs();
        hnPrefs.tab = btn.dataset.noteTab;
        if (hnPrefs.tab !== "hand" && ui.handNoteFullscreen) {
          ui.handNoteFullscreen = false;
          document.body.classList.remove("scroll-locked");
        }
        saveState();
        renderCurrentQuestion();
      };
    });

    // 绑定文字笔记自动保存（含 blur / 切题 / 退出页面强制立即落盘，避免 280ms 防抖漏存）
    const noteEl = document.getElementById("qNoteInput");
    let noteTimer = null;
    let noteDirty = false;
    function commitTextNote(showIndicator = false) {
      clearTimeout(noteTimer);
      noteTimer = null;
      if (!noteDirty) return;
      noteDirty = false;
      const val = noteEl.value;
      if (val.trim()) state.notes[qid] = val;
      else delete state.notes[qid];
      saveState();
      const tabBtn = card.querySelector('[data-note-tab="text"]');
      if (tabBtn) tabBtn.textContent = `⌨️ 文字笔记${val.trim() ? " ●" : ""}`;
      if (showIndicator) {
        const tag = document.getElementById("noteSavedTag");
        if (tag) {
          tag.textContent = "✓ 文字笔记已保存";
          setTimeout(() => { if (tag) tag.textContent = ""; }, 1600);
        }
      }
    }
    activeNoteFlush = () => commitTextNote(false);
    noteEl.addEventListener("input", () => {
      noteDirty = true;
      clearTimeout(noteTimer);
      noteTimer = setTimeout(() => commitTextNote(true), 240);
    });
    noteEl.addEventListener("blur", () => commitTextNote(true));

    // 初始化本题专属手写笔记画板
    if (hnPrefs.tab === "hand") {
      initInlineHandNote(qid, hnSizes, hnSizeLabels, hnHeights, hnBgLabels);
    }

    // 若右侧速查抽屉正打开着 SOP，同步更新本题推荐 SOP
    if (ui.activeTool === "sop") renderToolDrawerBody();
  }

  // ------------------------------------------------------------------------
  // 5a. 题干 & 解析直接圈画批注层（兼容普通电容笔 / 手指 / 鼠标，归一化矢量持久化）
  // ------------------------------------------------------------------------
  let activeStemRedraw = null;
  let activeStemResizeObserver = null;
  let activeExpRedraw = null;
  let activeExpResizeObserver = null;

  function drawStemStroke(ctx, st, cw, ch) {
    const pts = st.p;
    if (!pts || !pts.length || !cw || !ch) return;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const px = (n) => (n / 1000) * cw;
    const py = (n) => (n / 1000) * ch;
    const baseW = st.s || 2.8;

    if (st.m === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      ctx.strokeStyle = "rgba(0,0,0,1)";
      ctx.lineWidth = baseW * 5.8;
    } else if (st.m === "hl") {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = state.theme === "dark" ? 0.34 : 0.36;
      ctx.strokeStyle = st.c || "#F5B700";
      ctx.lineWidth = baseW * 4.6;
    } else {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = effectiveStrokeColor(st.c || "#D63B47");
      ctx.lineWidth = baseW;
    }

    if (pts.length === 1) {
      ctx.fillStyle = st.m === "eraser" ? "rgba(0,0,0,1)" : (st.m === "hl" ? (st.c || "#F5B700") : effectiveStrokeColor(st.c || "#D63B47"));
      ctx.beginPath();
      const rad = st.m === "eraser" ? baseW * 2.9 : st.m === "hl" ? baseW * 2.3 : Math.max(baseW * 0.62, 1.8);
      ctx.arc(px(pts[0][0]), py(pts[0][1]), rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.moveTo(px(pts[0][0]), py(pts[0][1]));
    for (let i = 1; i < pts.length - 1; i++) {
      const x1 = px(pts[i][0]), y1 = py(pts[i][1]);
      const x2 = px(pts[i + 1][0]), y2 = py(pts[i + 1][1]);
      ctx.quadraticCurveTo(x1, y1, (x1 + x2) / 2, (y1 + y2) / 2);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(px(last[0]), py(last[1]));
    ctx.stroke();
    ctx.restore();
  }

  function mountOverlayAnnotation(cfg) {
    const {
      qid,
      marksKey,
      prefsKey,
      activeKey,
      stageId,
      canvasId,
      toggleBtnId,
      countTagId,
      colorAttr,
      colorDatasetKey,
      ids,
      clearConfirmText,
      setRedraw,
      setResizeObserver,
      setFlush,
    } = cfg;
    const stage = document.getElementById(stageId);
    const canvas = document.getElementById(canvasId);
    const toggleBtn = document.getElementById(toggleBtnId);
    if (!stage || !canvas || !toggleBtn) return;

    const ctx = canvas.getContext("2d");
    if (!state[marksKey]) state[marksKey] = {};
    const prefs = state[prefsKey];
    const penSizes = [2.8, 4.8];
    const sizeLabels = ["细", "粗"];
    let strokes = state[marksKey][qid] ? state[marksKey][qid].slice() : [];
    let drawing = false;
    let curStroke = null;
    let cw = 1;
    let ch = 1;

    function updateCountTag() {
      const tag = document.getElementById(countTagId);
      if (tag) tag.textContent = strokes.length ? ` (${strokes.length}笔)` : "";
    }

    function persistMarks() {
      if (strokes.length) state[marksKey][qid] = strokes;
      else delete state[marksKey][qid];
      saveState();
      updateCountTag();
    }

    function redrawAll() {
      ctx.clearRect(0, 0, cw, ch);
      for (const st of strokes) drawStemStroke(ctx, st, cw, ch);
      if (curStroke && curStroke.p.length) drawStemStroke(ctx, curStroke, cw, ch);
    }

    function resizeAndRedraw() {
      const rect = stage.getBoundingClientRect();
      cw = Math.max(80, rect.width);
      ch = Math.max(40, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      canvas.width = Math.floor(cw * dpr);
      canvas.height = Math.floor(ch * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      redrawAll();
    }

    setRedraw(resizeAndRedraw);
    requestAnimationFrame(resizeAndRedraw);
    if (typeof ResizeObserver === "function") {
      const ro = new ResizeObserver(() => resizeAndRedraw());
      ro.observe(stage);
      setResizeObserver(ro);
    }

    function toNorm(e) {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      const nx = Math.min(1000, Math.max(0, ((e.clientX - rect.left) / w) * 1000));
      const ny = Math.min(1000, Math.max(0, ((e.clientY - rect.top) / h) * 1000));
      return [Math.round(nx * 10) / 10, Math.round(ny * 10) / 10];
    }

    function endStroke() {
      if (!drawing) return;
      drawing = false;
      if (curStroke && curStroke.p.length) {
        strokes.push(curStroke);
        if (strokes.length > 150) strokes.shift();
        curStroke = null;
        persistMarks();
        redrawAll();
      } else {
        curStroke = null;
      }
    }
    setFlush(endStroke);

    canvas.addEventListener("pointerdown", (e) => {
      if (!ui[activeKey]) return;
      if (e.isPrimary === false) return;
      e.preventDefault();
      e.stopPropagation();
      if (prefs.visible === false) {
        prefs.visible = true;
        stage.classList.remove("marks-hidden");
        saveState({ silent: true });
      }
      try { canvas.setPointerCapture(e.pointerId); } catch {}
      drawing = true;
      const pt = toNorm(e);
      curStroke = {
        m: prefs.mode || "pen",
        c: prefs.color || "#D63B47",
        s: penSizes[prefs.sizeIdx] || 2.8,
        p: [pt],
      };
      redrawAll();
    });

    canvas.addEventListener("pointermove", (e) => {
      if (!drawing || !curStroke) return;
      if (e.isPrimary === false) return;
      e.preventDefault();
      e.stopPropagation();
      const pt = toNorm(e);
      const pts = curStroke.p;
      const last = pts[pts.length - 1];
      const dx = ((pt[0] - last[0]) / 1000) * cw;
      const dy = ((pt[1] - last[1]) / 1000) * ch;
      if (dx * dx + dy * dy < 2.2) return;
      pts.push(pt);
      redrawAll();
    });

    canvas.addEventListener("pointerup", endStroke);
    canvas.addEventListener("pointercancel", endStroke);
    // 兼容普通电容笔（iPad Safari 触发 touch 事件）：单指/电容笔圈画时阻止滚动、长按选字与放大镜
    canvas.addEventListener("touchstart", (e) => {
      if (ui[activeKey] && e.touches.length === 1) e.preventDefault();
    }, { passive: false });
    canvas.addEventListener("touchmove", (e) => {
      if (ui[activeKey] && e.touches.length === 1) e.preventDefault();
    }, { passive: false });
    canvas.addEventListener("touchend", (e) => {
      if (ui[activeKey]) e.preventDefault();
    }, { passive: false });
    canvas.addEventListener("contextmenu", (e) => {
      if (ui[activeKey]) e.preventDefault();
    });

    // 工具栏交互
    toggleBtn.onclick = () => {
      endStroke();
      ui[activeKey] = !ui[activeKey];
      if (ui[activeKey] && prefs.visible === false) {
        prefs.visible = true;
        saveState({ silent: true });
      }
      renderCurrentQuestion();
    };

    const cardEl = document.getElementById("questionCard");
    cardEl.querySelectorAll(`[data-${colorAttr}]`).forEach((btn) => {
      btn.onclick = () => {
        prefs.color = btn.dataset[colorDatasetKey];
        // 选荧光黄时自动切荧光笔，选其他颜色且当前是橡皮/荧光笔时切回笔
        if (prefs.color === "#F5B700") prefs.mode = "hl";
        else if (prefs.mode === "eraser" || prefs.mode === "hl") prefs.mode = "pen";
        saveState({ silent: true });
        renderCurrentQuestion();
      };
    });

    const btnPen = document.getElementById(ids.pen);
    if (btnPen) btnPen.onclick = () => {
      prefs.mode = "pen";
      if (prefs.color === "#F5B700") prefs.color = "#D63B47";
      saveState({ silent: true });
      renderCurrentQuestion();
    };
    const btnHl = document.getElementById(ids.hl);
    if (btnHl) btnHl.onclick = () => {
      prefs.mode = "hl";
      prefs.color = "#F5B700";
      saveState({ silent: true });
      renderCurrentQuestion();
    };
    const btnEraser = document.getElementById(ids.eraser);
    if (btnEraser) btnEraser.onclick = () => {
      prefs.mode = "eraser";
      saveState({ silent: true });
      renderCurrentQuestion();
    };
    const btnSize = document.getElementById(ids.size);
    if (btnSize) btnSize.onclick = (e) => {
      prefs.sizeIdx = (prefs.sizeIdx + 1) % penSizes.length;
      saveState({ silent: true });
      e.currentTarget.textContent = sizeLabels[prefs.sizeIdx];
    };
    const btnUndo = document.getElementById(ids.undo);
    if (btnUndo) btnUndo.onclick = () => {
      if (!strokes.length) return;
      strokes.pop();
      persistMarks();
      redrawAll();
    };
    const btnClear = document.getElementById(ids.clear);
    if (btnClear) btnClear.onclick = () => {
      if (!strokes.length) return;
      if (!confirm(clearConfirmText)) return;
      strokes = [];
      persistMarks();
      renderCurrentQuestion();
    };
    const btnVis = document.getElementById(ids.visible);
    if (btnVis) btnVis.onclick = () => {
      prefs.visible = prefs.visible === false ? true : false;
      saveState({ silent: true });
      renderCurrentQuestion();
    };
  }

  function initStemAnnotation(qid) {
    mountOverlayAnnotation({
      qid,
      marksKey: "stemMarks",
      prefsKey: "stemDrawPrefs",
      activeKey: "stemDrawActive",
      stageId: "stemStage",
      canvasId: "stemDrawCanvas",
      toggleBtnId: "btnStemDrawToggle",
      countTagId: "stemCountTag",
      colorAttr: "sd-color",
      colorDatasetKey: "sdColor",
      ids: {
        pen: "btnSdPen",
        hl: "btnSdHl",
        eraser: "btnSdEraser",
        size: "btnSdSize",
        undo: "btnSdUndo",
        clear: "btnSdClear",
        visible: "btnSdVisible",
      },
      clearConfirmText: "确定清空本题题干上的所有圈画吗？",
      setRedraw: (fn) => { activeStemRedraw = fn; },
      setResizeObserver: (ro) => { activeStemResizeObserver = ro; },
      setFlush: (fn) => { activeStemStrokeFlush = fn; },
    });
  }

  function initExpAnnotation(qid) {
    mountOverlayAnnotation({
      qid,
      marksKey: "expMarks",
      prefsKey: "expDrawPrefs",
      activeKey: "expDrawActive",
      stageId: "expStage",
      canvasId: "expDrawCanvas",
      toggleBtnId: "btnExpDrawToggle",
      countTagId: "expCountTag",
      colorAttr: "ed-color",
      colorDatasetKey: "edColor",
      ids: {
        pen: "btnEdPen",
        hl: "btnEdHl",
        eraser: "btnEdEraser",
        size: "btnEdSize",
        undo: "btnEdUndo",
        clear: "btnEdClear",
        visible: "btnEdVisible",
      },
      clearConfirmText: "确定清空本题答案与解析上的所有圈画吗？",
      setRedraw: (fn) => { activeExpRedraw = fn; },
      setResizeObserver: (ro) => { activeExpResizeObserver = ro; },
      setFlush: (fn) => { activeExpStrokeFlush = fn; },
    });
  }

  // ------------------------------------------------------------------------
  // 5b. 单题手写笔记画板（矢量笔画存储，横竖屏/全屏等比无损缩放）
  // ------------------------------------------------------------------------
  const HN_LOGICAL_W = 800;
  let activeHandNoteRedraw = null;

  function drawCompactStroke(ctx, st) {
    const pts = st.p;
    if (!pts || !pts.length) return;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (st.m === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      ctx.strokeStyle = "rgba(0,0,0,1)";
      ctx.lineWidth = st.s * 5.2;
    } else {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = effectiveStrokeColor(st.c);
      ctx.lineWidth = st.s;
    }
    if (pts.length === 1) {
      // 单点轻触画清晰实心圆点（写小数点与符号轻触不漏点）
      ctx.fillStyle = st.m === "eraser" ? "rgba(0,0,0,1)" : effectiveStrokeColor(st.c);
      ctx.beginPath();
      ctx.arc(pts[0][0], pts[0][1], (st.m === "eraser" ? st.s * 2.6 : Math.max(st.s * 0.65, 1.5)), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2;
      const my = (pts[i][1] + pts[i + 1][1]) / 2;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last[0], last[1]);
    ctx.stroke();
    ctx.restore();
  }

  function mountInfiniteCanvasBoard(opts) {
    const {
      canvas,
      wrap,
      box,
      placeholder,
      prefs,
      sizes,
      sizeLabels,
      heights,
      bgLabels,
      initialStrokes,
      maxStrokes = 800,
      clearConfirmText = "确定清空当前画板的全部手写内容吗？",
      getFullscreen,
      setFullscreen,
      onPersist,
      ids,
    } = opts;
    if (!canvas || !wrap || !box) return null;

    const ctx = canvas.getContext("2d");
    let strokes = Array.isArray(initialStrokes) ? initialStrokes.slice() : [];
    let toolMode = "pen"; // pen | eraser | pan
    let drawing = false;
    let panning = false;
    let curStroke = null;
    let strokeStartTime = 0;
    let baseScale = 1;
    let dpr = 1;
    let cw = 300;
    let ch = 300;
    let viewX = 0;
    let viewY = 0;
    let zoom = 1;
    const minZoom = 0.45;
    const maxZoom = 2.6;
    const pointers = new Map();
    let panStart = null;
    let pinchState = null;

    function totalScale() {
      return Math.max(0.05, baseScale * zoom);
    }

    function applyTransform() {
      const s = totalScale();
      ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * viewX, dpr * viewY);
    }

    function syncGridAndHud() {
      if (prefs.bg === "lined") {
        const lineH = Math.max(14, Math.round(32 * zoom));
        wrap.style.backgroundPosition = `0px ${Math.round(viewY)}px`;
        wrap.style.backgroundSize = `100% ${lineH}px`;
      } else if (prefs.bg === "dot") {
        const dotS = Math.max(10, Math.round(22 * zoom));
        wrap.style.backgroundPosition = `${Math.round(viewX)}px ${Math.round(viewY)}px`;
        wrap.style.backgroundSize = `${dotS}px ${dotS}px`;
      } else {
        wrap.style.backgroundPosition = "";
        wrap.style.backgroundSize = "";
      }
      const zEl = document.getElementById(ids.zoomReset);
      if (zEl) zEl.textContent = `${Math.round(zoom * 100)}%`;
    }

    function redrawAll() {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
      applyTransform();
      for (const st of strokes) drawCompactStroke(ctx, st);
      if (curStroke && curStroke.p.length) drawCompactStroke(ctx, curStroke);
      syncGridAndHud();
    }

    function resizeAndRedraw() {
      const rect = wrap.getBoundingClientRect();
      cw = Math.max(100, rect.width);
      ch = Math.max(100, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      baseScale = cw / HN_LOGICAL_W;
      canvas.width = Math.floor(cw * dpr);
      canvas.height = Math.floor(ch * dpr);
      redrawAll();
    }

    function zoomAt(targetZoom, pivotX, pivotY) {
      const nextZoom = Math.min(maxZoom, Math.max(minZoom, targetZoom));
      const wx = (pivotX - viewX) / (baseScale * zoom);
      const wy = (pivotY - viewY) / (baseScale * zoom);
      zoom = nextZoom;
      viewX = pivotX - wx * (baseScale * nextZoom);
      viewY = pivotY - wy * (baseScale * nextZoom);
      redrawAll();
    }

    function setMode(mode) {
      toolMode = mode;
      const penBtn = document.getElementById(ids.pen);
      const erBtn = document.getElementById(ids.eraser);
      const panBtn = document.getElementById(ids.pan);
      if (penBtn) penBtn.classList.toggle("active", mode === "pen");
      if (erBtn) erBtn.classList.toggle("active", mode === "eraser");
      if (panBtn) panBtn.classList.toggle("active", mode === "pan");
      canvas.classList.toggle("pan-mode", mode === "pan");
      if (mode !== "pan") canvas.classList.remove("panning");
    }

    function persistStrokes() {
      if (placeholder) placeholder.classList.toggle("hidden", strokes.length > 0);
      if (typeof onPersist === "function") onPersist(strokes.slice());
    }

    function toLogicalFromClient(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const s = totalScale();
      return [Math.round(((sx - viewX) / s) * 10) / 10, Math.round(((sy - viewY) / s) * 10) / 10];
    }

    function getTwoMetrics() {
      const arr = Array.from(pointers.values());
      if (arr.length < 2) return null;
      const a = arr[0];
      const b = arr[1];
      return {
        dist: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)),
        midX: (a.x + b.x) / 2,
        midY: (a.y + b.y) / 2,
      };
    }

    function endStroke() {
      if (!drawing) return;
      drawing = false;
      if (curStroke && curStroke.p.length) {
        strokes.push(curStroke);
        if (strokes.length > maxStrokes) strokes.shift();
        curStroke = null;
        persistStrokes();
      } else {
        curStroke = null;
      }
    }

    requestAnimationFrame(resizeAndRedraw);

    canvas.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      try { canvas.setPointerCapture(e.pointerId); } catch {}
      const rect = canvas.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      pointers.set(e.pointerId, { x: lx, y: ly });

      // 双指随时拖动 + 缩放（自动撤销刚落下的第一指误触点）
      if (pointers.size >= 2) {
        if (drawing) {
          const quickDot = Date.now() - strokeStartTime < 180 || (curStroke && curStroke.p.length <= 4);
          if (!quickDot && curStroke && curStroke.p.length) {
            strokes.push(curStroke);
            if (strokes.length > maxStrokes) strokes.shift();
            persistStrokes();
          }
          drawing = false;
          curStroke = null;
          redrawAll();
        }
        panning = false;
        const m = getTwoMetrics();
        if (m) {
          pinchState = { dist: m.dist, midX: m.midX, midY: m.midY, viewX, viewY, zoom };
        }
        return;
      }

      if (toolMode === "pan" || e.button === 1 || e.button === 2) {
        panning = true;
        canvas.classList.add("panning");
        panStart = { x: lx, y: ly, viewX, viewY };
        return;
      }

      drawing = true;
      strokeStartTime = Date.now();
      const baseSize = sizes[prefs.sizeIdx] || 2.2;
      const penFactor = e.pointerType === "pen" && e.pressure > 0 ? 0.78 + e.pressure * 0.55 : 1;
      const pt = toLogicalFromClient(e.clientX, e.clientY);
      curStroke = {
        m: toolMode,
        c: prefs.color,
        s: Math.round(((baseSize * penFactor) / zoom) * 10) / 10,
        p: [pt],
      };
      if (placeholder) placeholder.classList.add("hidden");
      applyTransform();
      drawCompactStroke(ctx, curStroke);
    });

    canvas.addEventListener("pointermove", (e) => {
      if (!pointers.has(e.pointerId)) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = canvas.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      pointers.set(e.pointerId, { x: lx, y: ly });

      if (pointers.size >= 2 && pinchState) {
        const m = getTwoMetrics();
        if (!m) return;
        const ps = pinchState;
        const nextZoom = Math.min(maxZoom, Math.max(minZoom, ps.zoom * (m.dist / ps.dist)));
        const worldPivotX = (ps.midX - ps.viewX) / (baseScale * ps.zoom);
        const worldPivotY = (ps.midY - ps.viewY) / (baseScale * ps.zoom);
        zoom = nextZoom;
        viewX = m.midX - worldPivotX * (baseScale * nextZoom);
        viewY = m.midY - worldPivotY * (baseScale * nextZoom);
        redrawAll();
        return;
      }

      if (panning && panStart) {
        viewX = panStart.viewX + (lx - panStart.x);
        viewY = panStart.viewY + (ly - panStart.y);
        redrawAll();
        return;
      }

      if (!drawing || !curStroke) return;
      const pt = toLogicalFromClient(e.clientX, e.clientY);
      const pts = curStroke.p;
      const last = pts[pts.length - 1];
      const s = totalScale();
      const sdx = (pt[0] - last[0]) * s;
      const sdy = (pt[1] - last[1]) * s;
      if (sdx * sdx + sdy * sdy < 1.8) return;
      pts.push(pt);

      applyTransform();
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (curStroke.m === "eraser") {
        ctx.globalCompositeOperation = "destination-out";
        ctx.strokeStyle = "rgba(0,0,0,1)";
        ctx.lineWidth = curStroke.s * 5.2;
      } else {
        ctx.globalCompositeOperation = "source-over";
        ctx.strokeStyle = effectiveStrokeColor(curStroke.c);
        ctx.lineWidth = curStroke.s;
      }
      ctx.beginPath();
      if (pts.length >= 3) {
        const p0 = pts[pts.length - 3];
        const p1 = pts[pts.length - 2];
        const p2 = pts[pts.length - 1];
        ctx.moveTo((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2);
        ctx.quadraticCurveTo(p1[0], p1[1], (p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2);
      } else {
        ctx.moveTo(last[0], last[1]);
        ctx.lineTo(pt[0], pt[1]);
      }
      ctx.stroke();
      ctx.restore();
    });

    function handleUp(e) {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinchState = null;
      if (panning && pointers.size === 0) {
        panning = false;
        panStart = null;
        canvas.classList.remove("panning");
      }
      if (drawing && pointers.size === 0) {
        endStroke();
      }
    }
    canvas.addEventListener("pointerup", handleUp);
    canvas.addEventListener("pointercancel", handleUp);

    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = canvas.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        zoomAt(zoom * factor, e.clientX - rect.left, e.clientY - rect.top);
      } else {
        viewX -= e.deltaX;
        viewY -= e.deltaY;
        redrawAll();
      }
    }, { passive: false });

    // 彻底阻止 iPad Safari 上普通电容笔触控触发页面滚动、长按选字与双击缩放
    canvas.addEventListener("touchstart", (e) => { e.preventDefault(); }, { passive: false });
    canvas.addEventListener("touchmove", (e) => { e.preventDefault(); }, { passive: false });
    canvas.addEventListener("touchend", (e) => { e.preventDefault(); }, { passive: false });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());

    // 工具条交互
    box.querySelectorAll(`[${ids.colorAttr}]`).forEach((btn) => {
      btn.onclick = () => {
        prefs.color = btn.getAttribute(ids.colorAttr);
        setMode("pen");
        saveState({ silent: true });
        box.querySelectorAll(`[${ids.colorAttr}]`).forEach((b) => b.classList.toggle("active", b === btn));
      };
    });
    const penBtn = document.getElementById(ids.pen);
    const erBtn = document.getElementById(ids.eraser);
    const panBtn = document.getElementById(ids.pan);
    const sizeBtn = document.getElementById(ids.size);
    const undoBtn = document.getElementById(ids.undo);
    const clearBtn = document.getElementById(ids.clear);
    const bgBtn = document.getElementById(ids.bg);
    const heightBtn = document.getElementById(ids.height);
    const fsBtn = document.getElementById(ids.fullscreen);

    if (penBtn) penBtn.onclick = () => setMode("pen");
    if (erBtn) erBtn.onclick = () => setMode("eraser");
    if (panBtn) panBtn.onclick = () => setMode(toolMode === "pan" ? "pen" : "pan");
    if (sizeBtn) {
      sizeBtn.onclick = (e) => {
        prefs.sizeIdx = (prefs.sizeIdx + 1) % sizes.length;
        saveState({ silent: true });
        e.currentTarget.textContent = sizeLabels[prefs.sizeIdx];
      };
    }
    if (undoBtn) {
      undoBtn.onclick = () => {
        if (!strokes.length) return;
        strokes.pop();
        redrawAll();
        persistStrokes();
      };
    }
    if (clearBtn) {
      clearBtn.onclick = () => {
        if (!strokes.length) return;
        if (!confirm(clearConfirmText)) return;
        strokes = [];
        viewX = 0;
        viewY = 0;
        zoom = 1;
        redrawAll();
        persistStrokes();
      };
    }
    if (bgBtn) {
      bgBtn.onclick = (e) => {
        const order = ["lined", "dot", "plain"];
        prefs.bg = order[(order.indexOf(prefs.bg) + 1) % order.length];
        saveState({ silent: true });
        wrap.className = `hn-canvas-wrap bg-${prefs.bg}`;
        e.currentTarget.textContent = bgLabels[prefs.bg];
        syncGridAndHud();
      };
    }
    if (heightBtn) {
      heightBtn.onclick = () => {
        prefs.heightIdx = ((prefs.heightIdx || 0) + 1) % heights.length;
        saveState({ silent: true });
        wrap.style.height = `${heights[prefs.heightIdx]}px`;
        setTimeout(resizeAndRedraw, 220);
      };
    }
    if (fsBtn && getFullscreen && setFullscreen) {
      fsBtn.onclick = (e) => {
        const next = !getFullscreen();
        setFullscreen(next);
        box.classList.toggle("fullscreen", next);
        document.body.classList.toggle("scroll-locked", next);
        e.currentTarget.textContent = next ? "⤡ 退出全屏" : "⤢ 全屏写";
        requestAnimationFrame(resizeAndRedraw);
      };
    }

    // 右下角缩放、向下新空间与回原点
    const zIn = document.getElementById(ids.zoomIn);
    const zOut = document.getElementById(ids.zoomOut);
    const zReset = document.getElementById(ids.zoomReset);
    const moreBtn = document.getElementById(ids.moreSpace);
    const centerBtn = document.getElementById(ids.center);
    if (zIn) zIn.onclick = () => zoomAt(zoom * 1.2, cw / 2, ch / 2);
    if (zOut) zOut.onclick = () => zoomAt(zoom / 1.2, cw / 2, ch / 2);
    if (zReset) zReset.onclick = () => zoomAt(1, cw / 2, ch / 2);
    if (moreBtn) {
      moreBtn.onclick = () => {
        viewY -= Math.round(ch * 0.68);
        redrawAll();
      };
    }
    if (centerBtn) {
      centerBtn.onclick = () => {
        viewX = 0;
        viewY = 0;
        zoom = 1;
        redrawAll();
      };
    }

    return {
      redraw: resizeAndRedraw,
      flush: endStroke,
    };
  }

  function renderCompactStrokesPreview(canvas, strokes) {
    if (!canvas || !Array.isArray(strokes) || !strokes.length) return;
    const rect = canvas.getBoundingClientRect();
    const cw = Math.max(240, rect.width || 600);
    const ch = Math.max(160, rect.height || 210);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(cw * dpr);
    canvas.height = Math.floor(ch * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const st of strokes) {
      for (const pt of st.p || []) {
        if (pt[0] < minX) minX = pt[0];
        if (pt[1] < minY) minY = pt[1];
        if (pt[0] > maxX) maxX = pt[0];
        if (pt[1] > maxY) maxY = pt[1];
      }
    }
    if (!Number.isFinite(minX)) return;
    const pad = 16;
    const spanX = Math.max(260, maxX - minX + pad * 2);
    const spanY = Math.max(140, maxY - minY + pad * 2);
    const fitScale = Math.min((cw - 16) / spanX, (ch - 16) / spanY, cw / HN_LOGICAL_W);
    const ox = 8 - (minX - pad) * fitScale;
    const oy = 8 - (minY - pad) * fitScale;
    ctx.setTransform(dpr * fitScale, 0, 0, dpr * fitScale, dpr * ox, dpr * oy);
    for (const st of strokes) drawCompactStroke(ctx, st);
  }

  function initInlineHandNote(qid, hnSizes, hnSizeLabels, hnHeights, hnBgLabels) {
    const canvas = document.getElementById("hnCanvas");
    const wrap = document.getElementById("hnCanvasWrap");
    const box = document.getElementById("handNoteBox");
    const placeholder = document.getElementById("hnPlaceholder");
    if (!canvas || !wrap || !box) return;
    if (!state.handNotes) state.handNotes = {};

    const board = mountInfiniteCanvasBoard({
      canvas,
      wrap,
      box,
      placeholder,
      prefs: state.handNotePrefs,
      sizes: hnSizes,
      sizeLabels: hnSizeLabels,
      heights: hnHeights,
      bgLabels: hnBgLabels,
      initialStrokes: state.handNotes[qid] || [],
      maxStrokes: 800,
      clearConfirmText: "确定清空本题的手写笔记吗？",
      getFullscreen: () => ui.handNoteFullscreen,
      setFullscreen: (v) => { ui.handNoteFullscreen = v; },
      onPersist: (nextStrokes) => {
        if (nextStrokes.length) state.handNotes[qid] = nextStrokes;
        else delete state.handNotes[qid];
        saveState();
        const tag = document.getElementById("noteSavedTag");
        if (tag) {
          tag.textContent = "✓ 手写笔记已自动保存";
          setTimeout(() => { if (tag) tag.textContent = ""; }, 1600);
        }
        const tabBtn = document.querySelector('[data-note-tab="hand"]');
        if (tabBtn) tabBtn.textContent = `✍️ 手写笔记${nextStrokes.length ? ` (${nextStrokes.length}笔)` : ""}`;
      },
      ids: {
        colorAttr: "data-hn-color",
        pen: "btnHnPen",
        eraser: "btnHnEraser",
        pan: "btnHnPan",
        size: "btnHnSize",
        undo: "btnHnUndo",
        clear: "btnHnClear",
        bg: "btnHnBg",
        height: "btnHnHeight",
        fullscreen: "btnHnFullscreen",
        zoomIn: "btnHnZoomIn",
        zoomOut: "btnHnZoomOut",
        zoomReset: "btnHnZoomReset",
        moreSpace: "btnHnMoreSpace",
        center: "btnHnCenter",
      },
    });
    if (board) {
      activeHandNoteRedraw = board.redraw;
      activeHandStrokeFlush = board.flush;
    }
  }

  function goQuestion(delta) {
    if (!ui.filteredIds.length) return;
    flushPendingInputs();
    const next = ui.currentIndex + delta;
    if (next < 0 || next >= ui.filteredIds.length) return;
    ui.currentIndex = next;
    ui.revealedAnswer = ui.mode === "recite";
    ui.revealedSop = false;
    saveSessionState(true);
    renderCurrentQuestion();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function syncFilterControls() {
    document.querySelectorAll("#modeGroup .mode-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.mode === ui.mode);
    });
    document.querySelectorAll("#typeChipGroup .chip").forEach((b) => {
      b.classList.toggle("active", b.dataset.type === ui.typeFilter);
    });
    document.querySelectorAll("#statusChipGroup .chip").forEach((b) => {
      b.classList.toggle("active", b.dataset.status === ui.statusFilter);
    });
  }

  // ------------------------------------------------------------------------
  // 6. 视图二：模拟考场（按期末权重组卷、倒计时、答题卡、算分报告）
  // ------------------------------------------------------------------------
  let examInterval = null;
  let selectedExamPreset = EXAM_PRESETS[0]?.key || "standard";

  function sampleWeighted(pool, count) {
    const arr = pool.slice();
    const picked = [];
    const usedChapters = {};
    while (picked.length < count && arr.length > 0) {
      const weights = arr.map((q) => {
        const base = CHAPTER_WEIGHT[q.chapter] || 5;
        const pen = 1 / (1 + (usedChapters[q.chapter] || 0) * 0.65);
        return base * pen;
      });
      const sum = weights.reduce((a, b) => a + b, 0);
      let r = Math.random() * sum;
      let idx = 0;
      for (let i = 0; i < arr.length; i++) {
        r -= weights[i];
        if (r <= 0) { idx = i; break; }
      }
      const chosen = arr.splice(idx, 1)[0];
      picked.push(chosen);
      usedChapters[chosen.chapter] = (usedChapters[chosen.chapter] || 0) + 1;
    }
    return picked;
  }

  function examItemHasAnswer(ex, idx) {
    if (!ex) return false;
    const hasTxt = ((ex.answers && ex.answers[idx]) || "").trim() !== "";
    const hasHand = !!(ex.handAnswers && Array.isArray(ex.handAnswers[idx]) && ex.handAnswers[idx].length > 0);
    return hasTxt || hasHand;
  }

  function serializeExam(ex) {
    if (!ex || !Array.isArray(ex.items) || !ex.items.length) return null;
    return {
      title: ex.title,
      itemRefs: ex.items.map((it) => ({ id: it.q.id, points: it.points })),
      totalPoints: ex.totalPoints,
      durationSec: ex.durationSec,
      remainingSec: ex.remainingSec,
      currentIndex: ex.currentIndex,
      answers: ex.answers || {},
      handAnswers: ex.handAnswers || {},
      flagged: ex.flagged || {},
      selfScores: ex.selfScores || {},
      submitted: !!ex.submitted,
      wrongAdded: !!ex.wrongAdded,
    };
  }

  function restoreExamFromState() {
    const raw = state.activeExam;
    if (!raw || !Array.isArray(raw.itemRefs) || !raw.itemRefs.length) return null;
    const items = [];
    for (const ref of raw.itemRefs) {
      const q = Q_BY_ID.get(ref.id);
      if (q) items.push({ q, points: ref.points });
    }
    if (!items.length) return null;
    return {
      title: raw.title || `${SUBJECT_NAME} 模拟卷`,
      items,
      totalPoints: raw.totalPoints || items.reduce((s, it) => s + it.points, 0),
      durationSec: raw.durationSec || 120 * 60,
      remainingSec: Math.max(0, Number(raw.remainingSec ?? raw.durationSec ?? 0)),
      currentIndex: Math.min(Math.max(0, Number(raw.currentIndex || 0)), items.length - 1),
      answers: Object.assign({}, raw.answers || {}),
      handAnswers: Object.assign({}, raw.handAnswers || {}),
      flagged: Object.assign({}, raw.flagged || {}),
      selfScores: Object.assign({}, raw.selfScores || {}),
      submitted: !!raw.submitted,
      wrongAdded: !!raw.wrongAdded,
    };
  }

  function saveActiveExam(silent = false) {
    state.activeExam = serializeExam(ui.exam);
    saveState({ silent });
  }

  function startExamTicker() {
    clearInterval(examInterval);
    if (!ui.exam || ui.exam.submitted) return;
    let tickCount = 0;
    examInterval = setInterval(() => {
      if (!ui.exam || ui.exam.submitted) {
        clearInterval(examInterval);
        return;
      }
      // 仅在处于模拟考视图时倒计时，切去刷题/退出时不白白扣时间
      if (ui.view !== "exam") return;
      ui.exam.remainingSec--;
      tickCount++;
      const timerEl = document.getElementById("examTimerText");
      if (timerEl) {
        timerEl.textContent = formatSec(ui.exam.remainingSec);
        timerEl.parentElement.classList.toggle("urgent", ui.exam.remainingSec <= 600);
      }
      if (tickCount % 5 === 0) {
        saveActiveExam(true);
      }
      if (ui.exam.remainingSec <= 0) {
        submitExam();
      }
    }, 1000);
  }

  function startNewExam(presetKey) {
    const preset = EXAM_PRESETS.find((p) => p.key === presetKey) || EXAM_PRESETS[0];
    const durationSec = Math.max(5, Number(preset.durationMin || 90)) * 60;
    const items = [];
    const rules = Array.isArray(preset.rules) ? preset.rules : [];
    for (const rule of rules) {
      const pool = BANK.filter((q) => q.type === rule.type);
      const picked = sampleWeighted(pool, rule.count || 0);
      picked.forEach((q) => items.push({ q, points: Number(rule.points || 2) }));
    }
    if (!items.length && BANK.length) {
      sampleWeighted(BANK, Math.min(20, BANK.length)).forEach((q) => items.push({ q, points: 5 }));
    }
    const totalPoints = items.reduce((s, it) => s + it.points, 0);

    ui.exam = {
      title: `${SUBJECT_NAME} · ${preset.name.replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+/, "")}`,
      items,
      totalPoints,
      durationSec,
      remainingSec: durationSec,
      currentIndex: 0,
      answers: {},
      handAnswers: {},
      flagged: {},
      selfScores: {},
      submitted: false,
      wrongAdded: false,
    };

    saveActiveExam(false);
    startExamTicker();
    renderExamView();
  }

  function formatSec(sec) {
    const s = Math.max(0, sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = (n) => String(n).padStart(2, "0");
    return h > 0 ? `${pad(h)}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
  }

  function submitExam() {
    if (!ui.exam || ui.exam.submitted) return;
    flushPendingInputs();
    if (ui.examHandFullscreen) {
      ui.examHandFullscreen = false;
      document.body.classList.remove("scroll-locked");
    }
    ui.exam.submitted = true;
    clearInterval(examInterval);

    // 自动批改单选、多选与判断题；主观题默认先记待自评（若留空记 0 分，写了文字或手写作答先给满分可一键调整）
    ui.exam.items.forEach((it, idx) => {
      const userAns = (ui.exam.answers[idx] || "").trim();
      if (isMultiChoiceType(it.q.type)) {
        ui.exam.selfScores[idx] = normalizeMultiAnswer(userAns) === normalizeMultiAnswer(it.q.answer) ? it.points : 0;
      } else if (it.q.type === "选择题" || it.q.type === "判断题") {
        ui.exam.selfScores[idx] = userAns === it.q.answer ? it.points : 0;
      } else {
        ui.exam.selfScores[idx] = examItemHasAnswer(ui.exam, idx) ? it.points : 0;
      }
    });

    const stats = computeExamReport();
    state.examHistory.unshift({
      date: new Date().toLocaleString("zh-CN"),
      title: ui.exam.title,
      score: stats.earned,
      total: ui.exam.totalPoints,
      accuracy: stats.accuracy,
    });
    if (state.examHistory.length > 20) state.examHistory.length = 20;
    state.activeExam = serializeExam(ui.exam);
    saveState();

    renderExamView();
    showCelebrateModal(
      "🎉",
      "模拟考交卷完成！",
      `当前得分 ${stats.earned} / ${ui.exam.totalPoints} 分（正确率 ${stats.accuracy}%）`,
      "主观题可在下方对照参考答案一键微调自评分数，并将错题批量加入错题本。"
    );
  }

  function computeExamReport() {
    const ex = ui.exam;
    let earned = 0;
    let correctCount = 0;
    const chMap = new Map();
    const wrongIds = [];

    ex.items.forEach((it, idx) => {
      const sc = ex.selfScores[idx] || 0;
      earned += sc;
      const isRight = sc >= it.points * 0.99;
      if (isRight) correctCount++;
      else wrongIds.push(it.q.id);

      const ch = it.q.chapter;
      if (!chMap.has(ch)) chMap.set(ch, { chapter: ch, total: 0, right: 0, earned: 0, max: 0 });
      const st = chMap.get(ch);
      st.total++;
      st.max += it.points;
      st.earned += sc;
      if (isRight) st.right++;
    });

    const accuracy = ex.items.length ? Math.round((correctCount / ex.items.length) * 100) : 0;
    return { earned, correctCount, accuracy, chapterStats: Array.from(chMap.values()), wrongIds };
  }

  function renderExamView() {
    activeExamInputFlush = null;
    activeExamHandFlush = null;
    activeExamHandRedraw = null;
    const wrap = document.getElementById("examContainer");
    if (!ui.exam) {
      const presetCardsHtml = EXAM_PRESETS.map((p) => {
        const pts = (p.rules || []).reduce((sum, r) => sum + (r.count || 0) * (r.points || 0), 0);
        const ruleSummary = (p.rules || [])
          .map((r) => `${TYPE_SHORT_LABELS[r.type] || r.type} ${r.count} 题(${(r.count || 0) * (r.points || 0)}分)`)
          .join(" + ");
        return `
          <button class="preset-card ${selectedExamPreset === p.key ? "active" : ""}" data-preset="${p.key}">
            <h4>${p.name}${pts ? `（${pts} 分）` : ""}</h4>
            <p>${ruleSummary ? `${ruleSummary}<br>` : ""}${p.desc || ""} 限时 <strong>${p.durationMin || 90} 分钟</strong>。</p>
          </button>`;
      }).join("");
      wrap.innerHTML = `
        <div class="exam-setup-card">
          <h2>⏱️ 仿真模拟考场</h2>
          <p style="color:var(--text-secondary);margin:0 0 12px;">按照《${SUBJECT_NAME}》章节权重与题型比例自动抽题组卷，自带倒计时、答题卡、无限手写作答板与章节诊断报告。</p>
          <div class="exam-presets">${presetCardsHtml}</div>
          <button id="btnStartExam" class="action-btn primary full-w" style="min-height:54px;font-size:16.5px;">🚀 开始抽题组卷</button>
          ${
            state.examHistory.length
              ? `<div style="margin-top:22px;padding-top:16px;border-top:1px solid var(--border);">
                  <div class="filter-label">📜 最近模考成绩记录</div>
                  ${state.examHistory
                    .slice(0, 5)
                    .map(
                      (h) => `<div class="const-row"><span>${h.title} <small style="color:var(--text-muted)">${h.date}</small></span><strong>${h.score}/${h.total} 分（${h.accuracy}%）</strong></div>`
                    )
                    .join("")}
                </div>`
              : ""
          }
        </div>`;

      wrap.querySelectorAll(".preset-card").forEach((c) => {
        c.onclick = () => {
          selectedExamPreset = c.dataset.preset;
          renderExamView();
        };
      });
      document.getElementById("btnStartExam").onclick = () => startNewExam(selectedExamPreset);
      return;
    }

    const ex = ui.exam;
    if (!ex.handAnswers) ex.handAnswers = {};
    if (!ex.submitted) {
      startExamTicker();
      const it = ex.items[ex.currentIndex];
      const q = it.q;
      const userAns = ex.answers[ex.currentIndex] || "";
      const examHandStrokes = ex.handAnswers[ex.currentIndex] || [];
      const isFlagged = !!ex.flagged[ex.currentIndex];
      const doneCount = ex.items.filter((_, idx) => examItemHasAnswer(ex, idx)).length;

      const exPrefs = Object.assign(
        { tab: "hand", color: "#1E2923", sizeIdx: 0, bg: "lined", heightIdx: 0 },
        state.handNotePrefs || {}
      );
      state.handNotePrefs = exPrefs;
      const exSizes = [2.2, 4.0, 7.2];
      const exSizeLabels = ["细", "中", "粗"];
      const exHeights = [340, 480, 660];
      const exBgLabels = { lined: "📃 横线", dot: "⠿ 点阵", plain: "⬜ 白纸" };

      let inputArea = "";
      if (isMultiChoiceType(q.type)) {
        const pickedSet = new Set(normalizeMultiAnswer(userAns).split(",").filter(Boolean));
        inputArea = `<div class="options-list">` +
          (q.options || [])
            .map((opt) => {
              const key = opt.charAt(0).toUpperCase();
              const sel = pickedSet.has(key);
              return `<button class="option-btn ${sel ? "selected" : ""}" data-exam-multi="${key}"><span class="multi-check-mark">${sel ? "✓" : ""}</span><span>${renderRichText(opt)}</span></button>`;
            })
            .join("") +
          `</div>`;
      } else if (q.type === "选择题" || q.type === "判断题") {
        const isJudge = q.type === "判断题";
        const opts = isJudge ? ["√", "×"] : q.options;
        inputArea = `<div class="options-list ${isJudge ? "judge-grid" : ""}">` +
          opts
            .map((opt) => {
              const key = isJudge ? opt : opt.charAt(0);
              const label = isJudge ? (opt === "√" ? "✓ 正确（√）" : "✕ 错误（×）") : renderRichText(opt);
              return `<button class="option-btn ${userAns === key ? "selected" : ""}" data-exam-opt="${key}"><span>${label}</span></button>`;
            })
            .join("") +
          `</div>`;
      } else {
        inputArea = `
          <div class="exam-ans-header">
            <div class="note-mode-tabs">
              <button class="note-tab-btn ${ui.examAnsTab === "hand" ? "active" : ""}" data-exam-ans-tab="hand" type="button">
                ✍️ 手写作答${examHandStrokes.length ? ` (${examHandStrokes.length}笔)` : ""}
              </button>
              <button class="note-tab-btn ${ui.examAnsTab === "text" ? "active" : ""}" data-exam-ans-tab="text" type="button">
                ⌨️ 文字作答${userAns.trim() ? " ●" : ""}
              </button>
            </div>
            <button id="btnExamScratch" class="pill-btn sm" type="button">✏️ 悬浮草稿纸</button>
          </div>
          <div id="examHandBox" class="hand-note-box ${ui.examAnsTab === "hand" ? "" : "hidden"} ${ui.examHandFullscreen ? "fullscreen" : ""}" style="margin-bottom:12px;">
            <div class="hand-note-toolbar">
              <div class="hn-colors">
                <button class="hn-swatch ${exPrefs.color === "#1E2923" ? "active" : ""}" data-exhn-color="#1E2923" style="--sw:#1E2923" title="黑笔（深色自动转白）"></button>
                <button class="hn-swatch ${exPrefs.color === "#C83E47" ? "active" : ""}" data-exhn-color="#C83E47" style="--sw:#C83E47" title="批注红"></button>
                <button class="hn-swatch ${exPrefs.color === "#2563EB" ? "active" : ""}" data-exhn-color="#2563EB" style="--sw:#2563EB" title="墨蓝"></button>
                <button class="hn-swatch ${exPrefs.color === "#2D6A4F" ? "active" : ""}" data-exhn-color="#2D6A4F" style="--sw:#2D6A4F" title="深绿"></button>
              </div>
              <button id="btnExHnPen" class="hn-btn active" type="button">✒️ 笔</button>
              <button id="btnExHnSize" class="hn-btn" type="button">${exSizeLabels[exPrefs.sizeIdx]}</button>
              <button id="btnExHnEraser" class="hn-btn" type="button">🧽 擦</button>
              <button id="btnExHnPan" class="hn-btn" type="button" title="拖动画布（也支持随时双指拖动缩放）">✋ 拖动</button>
              <button id="btnExHnUndo" class="hn-btn" type="button">↩️ 撤销</button>
              <button id="btnExHnClear" class="hn-btn danger" type="button">🗑️ 清空</button>
              <button id="btnExHnBg" class="hn-btn" type="button">${exBgLabels[exPrefs.bg] || "📃 横线"}</button>
              <button id="btnExHnHeight" class="hn-btn" type="button" title="切换画板高度">↕ 加高</button>
              <button id="btnExHnFullscreen" class="hn-btn" type="button">${ui.examHandFullscreen ? "⤡ 退出全屏" : "⤢ 全屏写"}</button>
            </div>
            <div id="exHnCanvasWrap" class="hn-canvas-wrap bg-${exPrefs.bg}" style="height:${exHeights[exPrefs.heightIdx] || 340}px;">
              <canvas id="exHnCanvas" class="hn-canvas"></canvas>
              <div id="exHnPlaceholder" class="hn-placeholder ${examHandStrokes.length ? "hidden" : ""}">
                ✏️ 无限可拖动作答板：普通电容笔直接写解题步骤，双指或点「✋ 拖动」可自由拖移缩放（自动保存）
              </div>
              <div class="hn-hud" aria-label="作答画布导航">
                <button id="btnExHnZoomOut" class="hn-hud-btn" type="button" title="缩小">－</button>
                <button id="btnExHnZoomReset" class="hn-hud-btn hn-hud-zoom" type="button" title="重置缩放">100%</button>
                <button id="btnExHnZoomIn" class="hn-hud-btn" type="button" title="放大">＋</button>
                <button id="btnExHnMoreSpace" class="hn-hud-btn" type="button" title="向下移出新空白空间">⬇️ 向下新空间</button>
                <button id="btnExHnCenter" class="hn-hud-btn" type="button" title="回到初始位置">📍 回原点</button>
              </div>
            </div>
          </div>
          <div id="examTextWrap" class="${ui.examAnsTab === "text" ? "" : "hidden"}">
            <textarea id="examSubjInput" class="exam-subj-input" placeholder="在此输入你的最终答案或演算关键步骤…">${userAns.replace(/</g, "&lt;")}</textarea>
          </div>`;
      }

      wrap.innerHTML = `
        <div class="exam-header-bar">
          <div>
            <strong>${ex.title}</strong>
            <span id="examDoneCountText" style="margin-left:10px;font-size:13px;color:var(--text-secondary);">已答 ${doneCount} / ${ex.items.length} 题</span>
          </div>
          <div style="display:flex;align-items:center;gap:10px;">
            <div class="exam-timer ${ex.remainingSec <= 600 ? "urgent" : ""}">⏱️ <span id="examTimerText">${formatSec(ex.remainingSec)}</span></div>
            <button id="btnSubmitExam" class="action-btn danger">交卷算分</button>
          </div>
        </div>
        <div class="exam-running-layout">
          <div class="question-card">
            <div class="q-meta">
              <div class="q-badges">
                <span class="badge badge-type ${q.type === "计算题" ? "calc" : ""}">第 ${ex.currentIndex + 1} 题 · ${q.type}（${it.points} 分）</span>
                <span class="badge badge-ch">${q.chapter}</span>
              </div>
              <button id="btnFlagExamQ" class="pill-btn sm ${isFlagged ? "active" : ""}">${isFlagged ? "🚩 已标疑" : "🏳️ 标疑"}</button>
            </div>
            <div class="q-stem">${renderRichText(q.question).replace(/\n/g, "<br>")}</div>
            ${inputArea}
            <div style="display:flex;justify-content:space-between;gap:10px;margin-top:10px;">
              <button id="btnExamPrev" class="action-btn secondary" ${ex.currentIndex === 0 ? "disabled" : ""}>◀ 上一题</button>
              <button id="btnExamNext" class="action-btn primary" ${ex.currentIndex === ex.items.length - 1 ? "disabled" : ""}>下一题 ▶</button>
            </div>
          </div>

          <aside class="sheet-card">
            <h4>📋 模拟考答题卡</h4>
            <div class="qnav-legend">
              <span><i class="dot mastered"></i>已做</span>
              <span><i class="dot review"></i>标疑</span>
              <span><i class="dot unseen"></i>未做</span>
            </div>
            <div class="sheet-grid">
              ${ex.items
                .map((_, idx) => {
                  const hasA = examItemHasAnswer(ex, idx);
                  const flg = !!ex.flagged[idx];
                  const cls = [flg ? "flagged" : hasA ? "done" : "", idx === ex.currentIndex ? "current" : ""].join(" ");
                  return `<button class="sheet-num ${cls}" data-sheet-idx="${idx}">${idx + 1}</button>`;
                })
                .join("")}
            </div>
            <button id="btnQuitExam" class="pill-btn danger" style="width:100%;">放弃本次考试</button>
          </aside>
        </div>`;

      wrap.querySelectorAll("[data-exam-opt]").forEach((btn) => {
        btn.onclick = () => {
          ex.answers[ex.currentIndex] = btn.dataset.examOpt;
          saveActiveExam(false);
          renderExamView();
        };
      });
      wrap.querySelectorAll("[data-exam-multi]").forEach((btn) => {
        btn.onclick = () => {
          const curSet = new Set(normalizeMultiAnswer(ex.answers[ex.currentIndex] || "").split(",").filter(Boolean));
          const k = btn.dataset.examMulti;
          if (curSet.has(k)) curSet.delete(k);
          else curSet.add(k);
          ex.answers[ex.currentIndex] = Array.from(curSet).sort().join(",");
          saveActiveExam(false);
          renderExamView();
        };
      });

      wrap.querySelectorAll("[data-exam-ans-tab]").forEach((btn) => {
        btn.onclick = () => {
          flushPendingInputs();
          ui.examAnsTab = btn.dataset.examAnsTab;
          if (ui.examAnsTab !== "hand" && ui.examHandFullscreen) {
            ui.examHandFullscreen = false;
            document.body.classList.remove("scroll-locked");
          }
          renderExamView();
        };
      });

      const subj = document.getElementById("examSubjInput");
      if (subj) {
        let examSubjTimer = null;
        let examSubjDirty = false;
        const examIdx = ex.currentIndex;
        const commitExamSubj = () => {
          clearTimeout(examSubjTimer);
          examSubjTimer = null;
          if (!examSubjDirty) return;
          examSubjDirty = false;
          ex.answers[examIdx] = subj.value;
          saveActiveExam(true);
        };
        activeExamInputFlush = commitExamSubj;
        subj.oninput = () => {
          ex.answers[examIdx] = subj.value;
          examSubjDirty = true;
          const cell = wrap.querySelector(`[data-sheet-idx="${examIdx}"]`);
          if (cell && !ex.flagged[examIdx]) cell.classList.toggle("done", examItemHasAnswer(ex, examIdx));
          const cntEl = document.getElementById("examDoneCountText");
          if (cntEl) cntEl.textContent = `已答 ${ex.items.filter((_, i) => examItemHasAnswer(ex, i)).length} / ${ex.items.length} 题`;
          const tabEl = wrap.querySelector('[data-exam-ans-tab="text"]');
          if (tabEl) tabEl.textContent = `⌨️ 文字作答${subj.value.trim() ? " ●" : ""}`;
          clearTimeout(examSubjTimer);
          examSubjTimer = setTimeout(commitExamSubj, 300);
        };
        subj.onblur = commitExamSubj;
      }

      if (q.type !== "选择题" && q.type !== "判断题" && ui.examAnsTab === "hand") {
        const examIdx = ex.currentIndex;
        const examBoard = mountInfiniteCanvasBoard({
          canvas: document.getElementById("exHnCanvas"),
          wrap: document.getElementById("exHnCanvasWrap"),
          box: document.getElementById("examHandBox"),
          placeholder: document.getElementById("exHnPlaceholder"),
          prefs: exPrefs,
          sizes: exSizes,
          sizeLabels: exSizeLabels,
          heights: exHeights,
          bgLabels: exBgLabels,
          initialStrokes: ex.handAnswers[examIdx] || [],
          maxStrokes: 800,
          clearConfirmText: "确定清空本题的手写作答吗？",
          getFullscreen: () => ui.examHandFullscreen,
          setFullscreen: (v) => { ui.examHandFullscreen = v; },
          onPersist: (nextStrokes) => {
            if (nextStrokes.length) ex.handAnswers[examIdx] = nextStrokes;
            else delete ex.handAnswers[examIdx];
            saveActiveExam(true);
            const cell = wrap.querySelector(`[data-sheet-idx="${examIdx}"]`);
            if (cell && !ex.flagged[examIdx]) cell.classList.toggle("done", examItemHasAnswer(ex, examIdx));
            const cntEl = document.getElementById("examDoneCountText");
            if (cntEl) cntEl.textContent = `已答 ${ex.items.filter((_, i) => examItemHasAnswer(ex, i)).length} / ${ex.items.length} 题`;
            const tabEl = wrap.querySelector('[data-exam-ans-tab="hand"]');
            if (tabEl) tabEl.textContent = `✍️ 手写作答${nextStrokes.length ? ` (${nextStrokes.length}笔)` : ""}`;
          },
          ids: {
            colorAttr: "data-exhn-color",
            pen: "btnExHnPen",
            eraser: "btnExHnEraser",
            pan: "btnExHnPan",
            size: "btnExHnSize",
            undo: "btnExHnUndo",
            clear: "btnExHnClear",
            bg: "btnExHnBg",
            height: "btnExHnHeight",
            fullscreen: "btnExHnFullscreen",
            zoomIn: "btnExHnZoomIn",
            zoomOut: "btnExHnZoomOut",
            zoomReset: "btnExHnZoomReset",
            moreSpace: "btnExHnMoreSpace",
            center: "btnExHnCenter",
          },
        });
        if (examBoard) {
          activeExamHandRedraw = examBoard.redraw;
          activeExamHandFlush = examBoard.flush;
        }
      }

      const scr = document.getElementById("btnExamScratch");
      if (scr) scr.onclick = () => openScratchpad();
      document.getElementById("btnFlagExamQ").onclick = () => {
        flushPendingInputs();
        ex.flagged[ex.currentIndex] = !ex.flagged[ex.currentIndex];
        saveActiveExam(false);
        renderExamView();
      };
      document.getElementById("btnExamPrev").onclick = () => {
        flushPendingInputs();
        if (ex.currentIndex > 0) { ex.currentIndex--; saveActiveExam(true); renderExamView(); }
      };
      document.getElementById("btnExamNext").onclick = () => {
        flushPendingInputs();
        if (ex.currentIndex < ex.items.length - 1) { ex.currentIndex++; saveActiveExam(true); renderExamView(); }
      };
      wrap.querySelectorAll("[data-sheet-idx]").forEach((btn) => {
        btn.onclick = () => { flushPendingInputs(); ex.currentIndex = Number(btn.dataset.sheetIdx); saveActiveExam(true); renderExamView(); };
      });
      document.getElementById("btnSubmitExam").onclick = () => {
        flushPendingInputs();
        const latestDone = ex.items.filter((_, idx) => examItemHasAnswer(ex, idx)).length;
        if (confirm(`确认交卷吗？当前已作答 ${latestDone}/${ex.items.length} 题。`)) submitExam();
      };
      document.getElementById("btnQuitExam").onclick = () => {
        if (confirm("确定退出本次模拟考？")) {
          clearInterval(examInterval);
          if (ui.examHandFullscreen) {
            ui.examHandFullscreen = false;
            document.body.classList.remove("scroll-locked");
          }
          ui.exam = null;
          state.activeExam = null;
          saveState();
          renderExamView();
        }
      };
      return;
    }

    // 交卷后成绩诊断报告
    const rep = computeExamReport();
    const usedSec = ex.durationSec - ex.remainingSec;

    wrap.innerHTML = `
      <div class="exam-report-hero">
        <div>
          <div style="font-size:13px;font-weight:700;color:var(--primary);">📊 模拟考试诊断报告</div>
          <div class="score-big">${rep.earned} <span style="font-size:20px;font-weight:700;color:var(--text-secondary);">/ ${ex.totalPoints} 分</span></div>
          <div style="font-size:14px;color:var(--text-secondary);margin-top:4px;">
            答对 ${rep.correctCount}/${ex.items.length} 题 · 正确率 <strong>${rep.accuracy}%</strong> · 用时 ${formatSec(usedSec)}
          </div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <button id="btnAddWrongBatch" class="action-btn danger" ${rep.wrongIds.length === 0 ? "disabled" : ""}>
            📥 ${ex.wrongAdded ? "已加入错题本 ✓" : `一键将 ${rep.wrongIds.length} 道错题加入错题本`}
          </button>
          <button id="btnRetakeExam" class="action-btn primary">🔄 再考一套新卷</button>
        </div>
      </div>

      <div class="dash-panel">
        <h3>📊 各章正确率报告</h3>
        ${rep.chapterStats
          .map((cs) => {
            const pct = Math.round((cs.right / cs.total) * 100);
            const barCls = pct < 50 ? "low" : pct < 80 ? "mid" : "";
            return `
              <div class="ch-progress-row exam-ch-row">
                <div class="ch-prog-name">${cs.chapter}</div>
                <div class="prog-track"><div class="prog-fill ${barCls}" style="width:${pct}%"></div></div>
                <div class="ch-prog-stat">${cs.right}/${cs.total} 题 (${pct}%)</div>
              </div>`;
          })
          .join("")}
      </div>

      <div class="dash-panel">
        <h3>📝 逐题解析与主观题自评（填空/计算可点按钮实时更新总分）</h3>
        ${ex.items
          .map((it, idx) => {
            const q = it.q;
            const txtAns = (ex.answers[idx] || "").trim();
            const handAns = (ex.handAnswers && ex.handAnswers[idx]) || [];
            const uAns = txtAns || (handAns.length ? "（见下方手写作答）" : "（未作答）");
            const sc = ex.selfScores[idx] || 0;
            const isRight = sc >= it.points * 0.99;
            const isSubj = isSubjectiveType(q.type);
            return `
              <div class="exam-review-item ${isRight ? "is-right" : "is-wrong"}">
                <div class="q-meta">
                  <div class="q-badges">
                    <span class="badge badge-type ${q.type === "计算题" ? "calc" : ""}">第 ${idx + 1} 题 · ${q.type}</span>
                    <span class="badge badge-ch">${q.chapter}</span>
                    <span class="badge ${isRight ? "badge-mastered" : "badge-clear"}">得分 ${sc} / ${it.points}</span>
                  </div>
                </div>
                <div class="q-stem" style="font-size:15.5px;">${renderRichText(q.question).replace(/\n/g, "<br>")}</div>
                <div style="font-size:14px;margin-bottom:8px;"><strong>你的答案：</strong>${escapeUnsafeLt(uAns).replace(/\n/g, "<br>")}</div>
                ${handAns.length ? `<div class="exam-review-hand-wrap"><canvas class="exam-review-hand-canvas" data-exam-hand-idx="${idx}"></canvas></div>` : ""}
                <div class="answer-box" style="margin-top:6px;">
                  <div class="answer-title">✅ 参考答案</div>
                  <div class="answer-content" style="font-size:14.5px;">${renderRichText(q.answer)}</div>
                  ${q.explanation ? `<div class="explanation-box"><div class="explanation-title">💡 解析</div><div class="explanation-content">${renderRichText(q.explanation)}</div></div>` : ""}
                </div>
                ${
                  isSubj
                    ? `<div class="self-grade-bar">
                        <span style="font-size:13px;font-weight:700;color:var(--text-secondary);">核对自评得分：</span>
                        <button class="pill-btn sm ${sc === it.points ? "active" : ""}" data-sg-idx="${idx}" data-sg-val="${it.points}">✅ 满分 (${it.points}分)</button>
                        <button class="pill-btn sm ${sc === Math.round(it.points / 2) ? "active" : ""}" data-sg-idx="${idx}" data-sg-val="${Math.round(it.points / 2)}">🟡 半分 (${Math.round(it.points / 2)}分)</button>
                        <button class="pill-btn sm ${sc === 0 ? "danger" : ""}" data-sg-idx="${idx}" data-sg-val="0">❌ 0 分（做错）</button>
                      </div>`
                    : ""
                }
              </div>`;
          })
          .join("")}
      </div>`;

    requestAnimationFrame(() => {
      wrap.querySelectorAll("[data-exam-hand-idx]").forEach((cv) => {
        const idx = Number(cv.dataset.examHandIdx);
        renderCompactStrokesPreview(cv, ex.handAnswers[idx]);
      });
    });

    document.getElementById("btnAddWrongBatch").onclick = () => {
      if (!rep.wrongIds.length) return;
      rep.wrongIds.forEach((qid) => {
        const prev = state.progress[qid] || { status: "wrong", wrongCount: 0, clearStreak: 0, attempts: 0 };
        prev.status = "wrong";
        prev.wrongCount = (prev.wrongCount || 0) + 1;
        prev.clearStreak = 0;
        prev.attempts = (prev.attempts || 0) + 1;
        state.progress[qid] = prev;
      });
      ex.wrongAdded = true;
      state.activeExam = serializeExam(ex);
      saveState();
      showToast(`📥 已将 ${rep.wrongIds.length} 道错题全部加入错题本！`, "accent");
      renderExamView();
    };
    document.getElementById("btnRetakeExam").onclick = () => {
      ui.exam = null;
      state.activeExam = null;
      saveState();
      renderExamView();
    };
    wrap.querySelectorAll("[data-sg-idx]").forEach((btn) => {
      btn.onclick = () => {
        ex.selfScores[Number(btn.dataset.sgIdx)] = Number(btn.dataset.sgVal);
        if (state.examHistory[0]) {
          const st = computeExamReport();
          state.examHistory[0].score = st.earned;
          state.examHistory[0].accuracy = st.accuracy;
        }
        state.activeExam = serializeExam(ex);
        saveState();
        renderExamView();
      };
    });
  }

  // ------------------------------------------------------------------------
  // 7. 视图三：知识库（完整 Markdown 解析、目录导航、关键词高亮搜索）
  // ------------------------------------------------------------------------
  function markdownToHtmlWithToc(md) {
    const lines = md.split("\n");
    const toc = [];
    const out = [];
    let i = 0;
    let headingId = 0;

    function fmtInline(txt) {
      let s = renderRichText(txt);
      s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
      s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
      return s;
    }

    while (i < lines.length) {
      const ln = lines[i];
      const s = ln.trim();
      if (!s) { i++; continue; }

      // 块级公式 $$ ... $$
      if (s.startsWith("$$")) {
        if (s.endsWith("$$") && s.length > 4) {
          out.push(renderMathExpr(s.slice(2, -2), true));
          i++;
          continue;
        }
        const buf = [s.slice(2)];
        i++;
        while (i < lines.length && !lines[i].trim().endsWith("$$")) {
          buf.push(lines[i]);
          i++;
        }
        if (i < lines.length) {
          buf.push(lines[i].trim().slice(0, -2));
          i++;
        }
        out.push(renderMathExpr(buf.join("\n"), true));
        continue;
      }

      // 分隔线
      if (/^---+$/.test(s)) { out.push("<hr>"); i++; continue; }

      // 标题
      const hm = s.match(/^(#{1,4})\s+(.+)$/);
      if (hm) {
        const lvl = hm[1].length;
        const id = `kb-h-${headingId++}`;
        const rawTitle = hm[2].trim();
        const tocHtml = fmtInline(rawTitle);
        if (lvl === 2 || lvl === 3) toc.push({ id, lvl, title: tocHtml });
        out.push(`<h${lvl} id="${id}">${tocHtml}</h${lvl}>`);
        i++;
        continue;
      }

      // 表格
      if (s.startsWith("|") && i + 1 < lines.length && /^\|[\s:|-]+\|$/.test(lines[i + 1].trim())) {
        const ths = s.slice(1, -1).split("|").map((c) => `<th>${fmtInline(c.trim())}</th>`).join("");
        i += 2;
        const trs = [`<tr>${ths}</tr>`];
        while (i < lines.length && lines[i].trim().startsWith("|")) {
          const row = lines[i].trim().slice(1, -1).split("|").map((c) => `<td>${fmtInline(c.trim())}</td>`).join("");
          trs.push(`<tr>${row}</tr>`);
          i++;
        }
        out.push(`<table>${trs.join("")}</table>`);
        continue;
      }

      // 引用块
      if (s.startsWith(">")) {
        const bq = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          bq.push(fmtInline(lines[i].trim().replace(/^>\s?/, "")));
          i++;
        }
        out.push(`<blockquote>${bq.join("<br>")}</blockquote>`);
        continue;
      }

      // 无序列表 / 勾选清单
      if (/^[-*]\s+/.test(s)) {
        const items = [];
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
          let body = lines[i].trim().replace(/^[-*]\s+/, "");
          body = body.replace(/^\[ \]\s*/, "☐ ").replace(/^\[x\]\s*/i, "☑ ");
          items.push(`<li>${fmtInline(body)}</li>`);
          i++;
        }
        out.push(`<ul>${items.join("")}</ul>`);
        continue;
      }

      // 有序列表
      if (/^\d+\.\s+/.test(s)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          const body = lines[i].trim().replace(/^\d+\.\s+/, "");
          items.push(`<li>${fmtInline(body)}</li>`);
          i++;
        }
        out.push(`<ol>${items.join("")}</ol>`);
        continue;
      }

      // 普通段落
      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,4}\s|---+$|>|\||[-*]\s|\d+\.\s|\$\$)/.test(lines[i].trim())
      ) {
        pLines.push(fmtInline(lines[i].trim()));
        i++;
      }
      out.push(`<p>${pLines.join("<br>")}</p>`);
    }

    return { html: out.join("\n"), toc };
  }

  function highlightArticleMatches(articleEl, query) {
    // 清除旧高亮
    articleEl.querySelectorAll("mark.kb-hl").forEach((m) => {
      m.replaceWith(document.createTextNode(m.textContent));
    });
    articleEl.normalize();

    const nav = document.getElementById("kbSearchNav");
    const cntEl = document.getElementById("kbMatchCount");
    const q = query.trim();
    if (!q) {
      nav.classList.add("hidden");
      return [];
    }

    const walker = document.createTreeWalker(articleEl, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        if (node.parentElement && node.parentElement.closest(".katex")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);

    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(escaped, "gi");
    const marks = [];

    nodes.forEach((txtNode) => {
      const val = txtNode.nodeValue;
      if (!re.test(val)) return;
      re.lastIndex = 0;
      const frag = document.createDocumentFragment();
      let last = 0;
      let m;
      while ((m = re.exec(val)) !== null) {
        if (m.index > last) frag.appendChild(document.createTextNode(val.slice(last, m.index)));
        const mk = document.createElement("mark");
        mk.className = "kb-hl";
        mk.textContent = m[0];
        frag.appendChild(mk);
        marks.push(mk);
        last = m.index + m[0].length;
      }
      if (last < val.length) frag.appendChild(document.createTextNode(val.slice(last)));
      txtNode.parentNode.replaceChild(frag, txtNode);
    });

    nav.classList.remove("hidden");
    ui.kbMatchIdx = 0;
    if (marks.length) {
      marks[0].classList.add("current");
      marks[0].scrollIntoView({ behavior: "smooth", block: "center" });
      cntEl.textContent = `1 / ${marks.length}`;
    } else {
      cntEl.textContent = "0 / 0";
    }
    return marks;
  }

  let kbCurrentMarks = [];
  function applyKbClozeUI() {
    const article = document.getElementById("kbArticle");
    const banner = document.getElementById("kbClozeBanner");
    const btnMain = document.getElementById("btnKbClozeToggle");
    const btnMob = document.getElementById("btnKbClozeToggleM");
    const btnRev = document.getElementById("btnKbClozeRevealAll");
    const btnBannerRev = document.getElementById("btnKbClozeBannerToggle");
    if (article) {
      article.classList.toggle("cloze-mode", ui.kbClozeMode);
      if (ui.kbClozeMode) {
        article.querySelectorAll("p strong, li strong, td strong, blockquote strong, p code, li code, td code, p .katex, li .katex, td .katex, p .m-frac, li .m-frac, p .m-sqrt, li .m-sqrt").forEach((el) => {
          if (el.closest(".cloze-target") && !el.classList.contains("cloze-target")) return;
          el.classList.add("cloze-target");
          el.classList.toggle("cloze-revealed", ui.kbClozeAllRevealed);
        });
      }
    }
    if (banner) banner.classList.toggle("hidden", !ui.kbClozeMode);
    if (btnMain) {
      btnMain.classList.toggle("active", ui.kbClozeMode);
      btnMain.textContent = ui.kbClozeMode ? "👁️ 退出挖空" : "👁️ 挖空背诵";
    }
    if (btnMob) {
      btnMob.classList.toggle("active", ui.kbClozeMode);
      btnMob.textContent = ui.kbClozeMode ? "退出挖空" : "👁️ 挖空";
    }
    if (btnRev) {
      btnRev.classList.toggle("hidden", !ui.kbClozeMode);
      btnRev.textContent = ui.kbClozeAllRevealed ? "全部遮盖" : "全部揭晓";
    }
    if (btnBannerRev) {
      btnBannerRev.textContent = ui.kbClozeAllRevealed ? "全部遮盖" : "全部揭晓";
    }
  }

  function jumpToKnowledgeAnchor(docId, headingHint = "") {
    if (docId && KB.docs?.[docId]) ui.kbDocId = docId;
    else ui.kbDocId = KB_DOCS_CFG[0]?.id || Object.keys(KB.docs || {})[0] || "summary";
    switchView("knowledge");
    requestAnimationFrame(() => {
      const article = document.getElementById("kbArticle");
      if (!article || !headingHint) return;
      const needle = headingHint.trim().toLowerCase();
      const headings = Array.from(article.querySelectorAll("h1, h2, h3, h4"));
      const hit =
        headings.find((h) => (h.textContent || "").toLowerCase().includes(needle)) ||
        headings.find((h) => needle.split(/\s+/).some((tok) => tok.length >= 2 && (h.textContent || "").toLowerCase().includes(tok)));
      if (hit) {
        hit.scrollIntoView({ behavior: "smooth", block: "start" });
        hit.classList.remove("kb-jump-pulse");
        void hit.offsetWidth;
        hit.classList.add("kb-jump-pulse");
        showToast(`📘 已定位到考点：${hit.textContent.trim()}`, "accent");
      }
    });
  }

  function renderKnowledgeDoc() {
    const doc = KB.docs?.[ui.kbDocId];
    if (!doc) return;
    document.querySelectorAll(".kb-doc-btn, .kb-doc-btn-m").forEach((b) => {
      b.classList.toggle("active", b.dataset.doc === ui.kbDocId);
    });
    const { html, toc } = markdownToHtmlWithToc(doc.content);
    const article = document.getElementById("kbArticle");
    article.innerHTML = html;

    // 挖空模式点击任意遮罩块独立切换显示/隐藏
    article.onclick = (e) => {
      if (!ui.kbClozeMode) return;
      const target = e.target.closest(".cloze-target");
      if (target) target.classList.toggle("cloze-revealed");
    };

    const tocEl = document.getElementById("kbTocList");
    tocEl.innerHTML = toc
      .map((t) => `<button class="toc-link lvl-${t.lvl}" data-toc-id="${t.id}">${t.title}</button>`)
      .join("");
    tocEl.querySelectorAll(".toc-link").forEach((btn) => {
      btn.onclick = () => {
        const target = document.getElementById(btn.dataset.tocId);
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
        closeMobileOverlays();
      };
    });

    if (ui.kbQuery.trim()) {
      kbCurrentMarks = highlightArticleMatches(article, ui.kbQuery);
    } else {
      kbCurrentMarks = [];
      document.getElementById("kbSearchNav").classList.add("hidden");
    }
    applyKbClozeUI();
  }

  // ------------------------------------------------------------------------
  // 8. 视图四：复习看板（总进度、待复习队列、错因诊断、各章掌握度、一键专攻）
  // ------------------------------------------------------------------------
  function renderDashboard() {
    const wrap = document.getElementById("dashboardContainer");
    const total = BANK.length;
    let attempted = 0;
    let mastered = 0;
    let wrongTotal = 0;
    let reviewTotal = 0;
    const dueTotal = getDueReviewCount();
    const favCount = Object.keys(state.favorites).length;
    const noteCount = BANK.filter((q) => hasAnyNote(q.id)).length;
    const reasonCounts = Object.fromEntries(ERROR_REASONS.map((r) => [r.key, 0]));

    const chStats = CHAPTER_ORDER.map((ch) => {
      const qs = BANK.filter((q) => q.chapter === ch);
      let cAtt = 0, cMas = 0, cWrg = 0;
      qs.forEach((q) => {
        const r = state.progress[q.id];
        if (!r) return;
        cAtt++;
        if (r.status === "mastered") cMas++;
        else if (r.status === "wrong") cWrg++;
      });
      return {
        chapter: ch,
        total: qs.length,
        attempted: cAtt,
        mastered: cMas,
        wrong: cWrg,
        pct: qs.length ? Math.round((cMas / qs.length) * 100) : 0,
      };
    });

    BANK.forEach((q) => {
      const r = state.progress[q.id];
      if (!r) return;
      attempted++;
      if (r.status === "mastered") mastered++;
      else if (r.status === "wrong") wrongTotal++;
      else if (r.status === "review") reviewTotal++;
      if (r.errorReason && reasonCounts[r.errorReason] !== undefined) {
        reasonCounts[r.errorReason]++;
      }
    });

    const overallPct = total ? Math.round((attempted / total) * 100) : 0;
    const masteryAcc = attempted ? Math.round((mastered / attempted) * 100) : 0;
    const totalTaggedReasons = Object.values(reasonCounts).reduce((a, b) => a + b, 0);
    const maxReason = Math.max(1, ...Object.values(reasonCounts));

    // 自动找出最薄弱章节（错题最多优先；否则掌握率最低且考试权重最高）
    const weakest = chStats.slice().sort((a, b) => {
      if (b.wrong !== a.wrong) return b.wrong - a.wrong;
      if (a.pct !== b.pct) return a.pct - b.pct;
      return (CHAPTER_WEIGHT[b.chapter] || 0) - (CHAPTER_WEIGHT[a.chapter] || 0);
    })[0];

    const maxWrong = Math.max(1, ...chStats.map((s) => s.wrong));

    wrap.innerHTML = `
      <div class="dash-hero">
        <div>
          <h2>📊 《${SUBJECT_NAME}》复习进度看板</h2>
          <p>当前最需加强：<strong>${weakest ? weakest.chapter : "暂无章节"}</strong>（掌握率 ${weakest ? weakest.pct : 0}%，待消灭错题 ${weakest ? weakest.wrong : 0} 道 · 今日待复习 ${dueTotal} 道）</p>
        </div>
        <div class="dash-hero-actions">
          ${dueTotal > 0 ? `<button id="btnDashDueReview" class="due-cta-btn" type="button">⏰ 刷今日待复习 (${dueTotal})</button>` : ""}
          <button id="btnDashCheatSheet" class="due-cta-btn" type="button">🖨️ 考前急救册</button>
          <button id="btnAttackWeakest" class="weak-cta-btn" type="button">🔥 一键专攻最薄弱章节</button>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">总刷题进度</div>
          <div class="kpi-val">${overallPct}%</div>
          <div class="kpi-sub">已做 ${attempted} / ${total} 题（已掌握 ${mastered}）</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">已做掌握率</div>
          <div class="kpi-val">${masteryAcc}%</div>
          <div class="kpi-sub">最高连对纪录：${state.bestStreak || 0} 题 🔥</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">错题 / 待复习</div>
          <div class="kpi-val danger">${wrongTotal} <span style="font-size:15px;font-weight:700;color:var(--accent);">/ ${dueTotal} 到期</span></div>
          <div class="kpi-sub">另有需巩固 ${reviewTotal} 题</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">收藏 & 单题笔记</div>
          <div class="kpi-val accent">${favCount} / ${noteCount}</div>
          <div class="kpi-sub">已完成模考 ${state.examHistory.length} 场</div>
        </div>
      </div>

      <div class="dash-panel">
        <h3>📈 各章掌握度进度条</h3>
        ${chStats
          .map((cs) => {
            const cls = cs.pct < 40 ? "low" : cs.pct < 75 ? "mid" : "";
            return `
              <div class="ch-progress-row">
                <div class="ch-prog-name">${cs.chapter}</div>
                <div class="prog-track"><div class="prog-fill ${cls}" style="width:${cs.pct}%"></div></div>
                <div class="ch-prog-stat">掌握 ${cs.mastered}/${cs.total} (${cs.pct}%)</div>
                <button class="pill-btn sm" data-jump-ch="${cs.chapter}">刷本章 ▶</button>
              </div>`;
          })
          .join("")}
      </div>

      <div class="dash-panel">
        <h3>🏷️ 错因分布诊断（点击可按错因精准刷题）</h3>
        ${
          totalTaggedReasons === 0
            ? `<p style="color:var(--text-secondary);margin:0;">做错题或标记「需巩固」时，在答案下方顺手点一下错因标签（如“概念记混 / 公式用错 / 审题漏条件”），这里会自动分析你的主要失分根源。</p>`
            : `<div class="wrong-bars">
                ${ERROR_REASONS.map((er) => ({ ...er, cnt: reasonCounts[er.key] || 0 }))
                  .filter((er) => er.cnt > 0)
                  .sort((a, b) => b.cnt - a.cnt)
                  .map(
                    (er) => `
                  <div class="wrong-bar-row" style="cursor:pointer;" data-jump-reason="${er.key}">
                    <span><strong>${er.label}</strong></span>
                    <div class="prog-track"><div class="prog-fill mid" style="width:${Math.round((er.cnt / maxReason) * 100)}%"></div></div>
                    <strong style="color:var(--accent);text-align:right;">${er.cnt} 题 ▶</strong>
                  </div>`
                  )
                  .join("")}
              </div>`
        }
      </div>

      <div class="dash-panel">
        <h3>🎯 错题分布情况</h3>
        ${
          wrongTotal === 0
            ? `<p style="color:var(--text-secondary);margin:0;">目前错题本为空 🎉 去「刷题中心」或「模拟考场」实战演练，系统会自动帮你收集薄弱错题！</p>`
            : `<div class="wrong-bars">
                ${chStats
                  .filter((cs) => cs.wrong > 0)
                  .sort((a, b) => b.wrong - a.wrong)
                  .map(
                    (cs) => `
                  <div class="wrong-bar-row">
                    <span>${cs.chapter.split(" ")[0]} ${cs.chapter.split(" ")[1] || ""}</span>
                    <div class="prog-track"><div class="prog-fill low" style="width:${Math.round((cs.wrong / maxWrong) * 100)}%"></div></div>
                    <strong style="color:var(--danger);text-align:right;">${cs.wrong} 题</strong>
                  </div>`
                  )
                  .join("")}
              </div>`
        }
      </div>`;

    function jumpToChapter(targetCh, preferWrong = false) {
      ui.reasonFilter = null;
      ui.variantFilterIds = null;
      ui.selectedSections.clear();
      const node = chapterTreeData.find((n) => n.chapter === targetCh);
      if (node) {
        node.sections.forEach((s) => ui.selectedSections.add(s.key));
        ui.expandedChapters.add(targetCh);
      }
      ui.typeFilter = "all";
      ui.searchQuery = "";
      document.getElementById("studySearchInput").value = "";
      if (preferWrong && weakest && weakest.wrong > 0) {
        ui.mode = "wrong_clear";
        ui.statusFilter = "all";
      } else {
        ui.mode = "practice";
        ui.statusFilter = "all";
      }
      syncFilterControls();
      renderChapterTree();
      applyStudyFilters(false);
      switchView("study");
      showToast(`🔥 已锁定专攻：${targetCh}`, "accent");
    }

    document.getElementById("btnAttackWeakest").onclick = () => { if (weakest) jumpToChapter(weakest.chapter, true); };
    const btnDashDue = document.getElementById("btnDashDueReview");
    if (btnDashDue) {
      btnDashDue.onclick = () => {
        ui.reasonFilter = null;
        ui.variantFilterIds = null;
        getAllSectionKeys().forEach((k) => ui.selectedSections.add(k));
        ui.mode = "practice";
        ui.typeFilter = "all";
        ui.statusFilter = "due";
        ui.searchQuery = "";
        document.getElementById("studySearchInput").value = "";
        syncFilterControls();
        renderChapterTree();
        applyStudyFilters(false);
        switchView("study");
        showToast("⏰ 已进入今日待复习队列！", "accent");
      };
    }
    const btnDashCheat = document.getElementById("btnDashCheatSheet");
    if (btnDashCheat) btnDashCheat.onclick = exportCheatSheet;

    wrap.querySelectorAll("[data-jump-ch]").forEach((btn) => {
      btn.onclick = () => jumpToChapter(btn.dataset.jumpCh, false);
    });
    wrap.querySelectorAll("[data-jump-reason]").forEach((row) => {
      row.onclick = () => {
        const key = row.dataset.jumpReason;
        const lbl = ERROR_REASONS.find((r) => r.key === key)?.label || key;
        ui.variantFilterIds = null;
        ui.reasonFilter = key;
        getAllSectionKeys().forEach((k) => ui.selectedSections.add(k));
        ui.mode = "practice";
        ui.typeFilter = "all";
        ui.statusFilter = "all";
        ui.searchQuery = "";
        document.getElementById("studySearchInput").value = "";
        syncFilterControls();
        renderChapterTree();
        applyStudyFilters(false);
        switchView("study");
        showToast(`🏷️ 已筛选错因「${lbl}」题目`, "accent");
      };
    });
  }

  // ------------------------------------------------------------------------
  // 9. 右侧悬浮学科工具栏（公式&SOP速查 / 常用速查表 / 迷你科学计算器）
  // ------------------------------------------------------------------------
  const calcState = {
    expr: "",
    display: "0",
    lastAns: 0,
    history: [],
  };

  function calcEvalExpr(raw) {
    if (!raw.trim()) return 0;
    let js = raw
      .replace(/×/g, "*")
      .replace(/÷/g, "/")
      .replace(/−/g, "-")
      .replace(/\^/g, "**")
      .replace(/π/g, "Math.PI");
    // 安全字符校验：只允许数字、小数点、科学计数法 e/E、运算符与括号
    if (!/^[0-9eE.+\-*/()\s]+$/.test(js)) throw new Error("表达式含非法字符");
    // eslint-disable-next-line no-new-func
    const val = Function(`"use strict"; return (${js});`)();
    if (typeof val !== "number" || !Number.isFinite(val)) throw new Error("数值溢出或无定义");
    return val;
  }

  function formatCalcNum(num) {
    if (num === 0) return "0";
    const abs = Math.abs(num);
    if (abs >= 1e6 || abs < 1e-4) return num.toExponential(4).replace(/\.?0+e/, "e");
    return Number(num.toPrecision(7)).toString();
  }

  function calcApplyUnary(fnName) {
    try {
      const val = calcState.expr ? calcEvalExpr(calcState.expr) : calcState.lastAns;
      let res;
      let label;
      if (fnName === "lg") { res = Math.log10(val); label = `lg(${formatCalcNum(val)})`; }
      else if (fnName === "ln") { res = Math.log(val); label = `ln(${formatCalcNum(val)})`; }
      else if (fnName === "tenx") { res = Math.pow(10, val); label = `10^(${formatCalcNum(val)})`; }
      else if (fnName === "sqrt") { res = Math.sqrt(val); label = `√(${formatCalcNum(val)})`; }
      else if (fnName === "cbrt") { res = Math.cbrt(val); label = `∛(${formatCalcNum(val)})`; }
      else if (fnName === "sq") { res = val * val; label = `(${formatCalcNum(val)})²`; }
      else if (fnName === "inv") { res = 1 / val; label = `1/(${formatCalcNum(val)})`; }
      else if (fnName === "neg_lg") { res = -Math.log10(val); label = `-lg(${formatCalcNum(val)})`; }
      else if (fnName === "sub14") { res = 14 - val; label = `14 - ${formatCalcNum(val)}`; }
      else if (fnName === "neg") { res = -val; label = `-(${formatCalcNum(val)})`; }
      if (!Number.isFinite(res)) throw new Error("无定义");
      const out = formatCalcNum(res);
      calcState.lastAns = res;
      calcState.display = out;
      calcState.expr = out;
      calcState.history.unshift(`${label} = ${out}`);
      if (calcState.history.length > 6) calcState.history.length = 6;
    } catch {
      calcState.display = "Error";
    }
    renderToolDrawerBody();
  }

  function renderToolDrawerBody() {
    const body = document.getElementById("toolDrawerBody");
    document.querySelectorAll(".tool-tab").forEach((t) => t.classList.toggle("active", t.dataset.tool === ui.activeTool));
    document.querySelectorAll(".dock-btn").forEach((b) => {
      const isAct = b.dataset.tool === ui.activeTool || (b.dataset.tool === "scratch" && ui.scratchOpen);
      b.classList.toggle("active", isAct);
    });

    if (ui.activeTool === "sop") {
      const curQ = ui.filteredIds.length ? Q_BY_ID.get(ui.filteredIds[ui.currentIndex]) : null;
      const recSop = matchSopForQuestion(curQ);
      const cards = KB.sopCards || [];
      body.innerHTML = `
        <div style="margin-bottom:10px;display:flex;gap:8px;">
          <input id="sopQuickFilter" type="search" placeholder="过滤公式或 SOP 模板…" style="flex:1;min-height:42px;padding:6px 10px;border-radius:10px;border:1px solid var(--border);background:var(--bg-page);">
          <button id="btnGoFullKb" class="pill-btn sm">完整知识库</button>
        </div>
        ${
          recSop
            ? `<div class="drawer-card recommended">
                <h4>⭐ 当前题目推荐：${recSop.title}</h4>
                <ul>${recSop.steps.map((s) => `<li>${renderRichText(s)}</li>`).join("")}</ul>
              </div>`
            : ""
        }
        <div id="sopCardsContainer">
          ${cards
            .filter((c) => !recSop || c.id !== recSop.id)
            .map(
              (c) => `
            <div class="drawer-card" data-sop-text="${(c.title + " " + c.steps.join(" ")).toLowerCase()}">
              <h4>${c.title}</h4>
              <ul>${c.steps.map((s) => `<li>${renderRichText(s)}</li>`).join("")}</ul>
            </div>`
            )
            .join("")}
        </div>`;

      document.getElementById("btnGoFullKb").onclick = () => {
        closeToolDrawer();
        ui.kbDocId = KB.docs?.sop ? "sop" : (KB_DOCS_CFG[0]?.id || "summary");
        switchView("knowledge");
      };
      const inp = document.getElementById("sopQuickFilter");
      inp.oninput = () => {
        const kw = inp.value.trim().toLowerCase();
        body.querySelectorAll("#sopCardsContainer .drawer-card").forEach((el) => {
          el.classList.toggle("hidden", kw && !el.dataset.sopText.includes(kw));
        });
      };
    } else if (ui.activeTool === "reference") {
      const groups = Array.isArray(KB.referenceGroups) ? KB.referenceGroups : [];
      const canCalc = TOOLS_CFG.calc?.enabled !== false;
      body.innerHTML = groups.length
        ? `<p style="font-size:12.5px;color:var(--text-muted);margin:0 0 10px;">💡 ${canCalc ? "点击右侧数值可一键填入计算器，方便快速演算。" : "点击右侧数值可一键复制到剪贴板。"}</p>` +
          groups
            .map(
              (g) => `
          <div class="const-group-title">${g.title}</div>
          ${(g.items || [])
            .map((r) => {
              const labelHtml = renderRichText(r.label || "");
              if (r.value !== undefined && r.value !== null && String(r.value) !== "") {
                const disp = renderRichText(r.display || String(r.value));
                const unitTxt = r.unit && r.unit !== "—" ? ` ${renderRichText(r.unit)}` : "";
                return `<div class="const-row"><span>${labelHtml}</span><button class="const-val-btn" data-push-calc="${String(r.value).replace(/"/g, "&quot;")}">${disp}${unitTxt}</button></div>`;
              }
              return `<div class="const-row"><span>${labelHtml}</span><span style="font-size:12px;color:var(--text-muted);">${renderRichText(r.note || r.display || "")}</span></div>`;
            })
            .join("")}`
            )
            .join("")
        : `<p style="font-size:13.5px;color:var(--text-muted);">当前科目未配置常用速查表，可在 knowledge.js 的 referenceGroups 中添加。</p>`;

      body.querySelectorAll("[data-push-calc]").forEach((btn) => {
        btn.onclick = async () => {
          const val = btn.dataset.pushCalc;
          if (canCalc) {
            calcState.expr += val;
            calcState.display = calcState.expr;
            ui.activeTool = "calc";
            renderToolDrawerBody();
            showToast(`🧮 已填入计算器：${val}`);
          } else {
            try {
              await navigator.clipboard.writeText(val);
              showToast(`📋 已复制：${val}`);
            } catch {
              showToast(`数值：${val}`);
            }
          }
        };
      });
    } else if (ui.activeTool === "calc") {
      body.innerHTML = `
        <div class="calc-display">
          <div class="calc-expr">${calcState.expr || " "}</div>
          <div class="calc-res">${calcState.display}</div>
        </div>
        ${
          Array.isArray(TOOLS_CFG.calc?.quickKeys) && TOOLS_CFG.calc.quickKeys.length
            ? `<div class="calc-quick-row" style="grid-template-columns:repeat(${Math.min(4, TOOLS_CFG.calc.quickKeys.length)},1fr);">
                ${TOOLS_CFG.calc.quickKeys
                  .map((qk) =>
                    qk.unary
                      ? `<button class="calc-key fn" data-unary="${qk.unary}">${qk.label}</button>`
                      : `<button class="calc-key fn" data-insert="${qk.insert}">${qk.label}</button>`
                  )
                  .join("")}
              </div>`
            : ""
        }
        <div class="calc-grid">
          <button class="calc-key fn" data-unary="lg">lg</button>
          <button class="calc-key fn" data-unary="tenx">10ˣ</button>
          <button class="calc-key fn" data-unary="sqrt">√</button>
          <button class="calc-key fn" data-unary="cbrt">∛</button>
          <button class="calc-key clr" data-act="clear">C</button>

          <button class="calc-key fn" data-unary="ln">ln</button>
          <button class="calc-key fn" data-unary="sq">x²</button>
          <button class="calc-key fn" data-insert="^">xʸ</button>
          <button class="calc-key fn" data-insert="(">(</button>
          <button class="calc-key fn" data-insert=")">)</button>

          <button class="calc-key" data-insert="7">7</button>
          <button class="calc-key" data-insert="8">8</button>
          <button class="calc-key" data-insert="9">9</button>
          <button class="calc-key op" data-insert="÷">÷</button>
          <button class="calc-key clr" data-act="back">⌫</button>

          <button class="calc-key" data-insert="4">4</button>
          <button class="calc-key" data-insert="5">5</button>
          <button class="calc-key" data-insert="6">6</button>
          <button class="calc-key op" data-insert="×">×</button>
          <button class="calc-key fn" data-unary="inv">1/x</button>

          <button class="calc-key" data-insert="1">1</button>
          <button class="calc-key" data-insert="2">2</button>
          <button class="calc-key" data-insert="3">3</button>
          <button class="calc-key op" data-insert="-">−</button>
          <button class="calc-key fn" data-unary="neg">±</button>

          <button class="calc-key" data-insert="0" style="grid-column:span 2;">0</button>
          <button class="calc-key" data-insert=".">.</button>
          <button class="calc-key op" data-insert="+">+</button>
          <button class="calc-key eq" data-act="eval">=</button>
        </div>
        ${
          calcState.history.length
            ? `<div class="calc-history">
                ${calcState.history.map((h) => `<button class="calc-hist-item" data-use-hist="${h.split("=").pop().trim()}">${h}</button>`).join("")}
              </div>`
            : ""
        }`;

      body.querySelectorAll("[data-insert]").forEach((btn) => {
        btn.onclick = () => {
          calcState.expr += btn.dataset.insert;
          calcState.display = calcState.expr;
          renderToolDrawerBody();
        };
      });
      body.querySelectorAll("[data-unary]").forEach((btn) => {
        btn.onclick = () => calcApplyUnary(btn.dataset.unary);
      });
      body.querySelector('[data-act="clear"]').onclick = () => {
        calcState.expr = "";
        calcState.display = "0";
        renderToolDrawerBody();
      };
      body.querySelector('[data-act="back"]').onclick = () => {
        calcState.expr = calcState.expr.slice(0, -1);
        calcState.display = calcState.expr || "0";
        renderToolDrawerBody();
      };
      body.querySelector('[data-act="eval"]').onclick = () => {
        try {
          const val = calcEvalExpr(calcState.expr);
          const out = formatCalcNum(val);
          calcState.history.unshift(`${calcState.expr} = ${out}`);
          if (calcState.history.length > 6) calcState.history.length = 6;
          calcState.lastAns = val;
          calcState.display = out;
          calcState.expr = out;
        } catch {
          calcState.display = "Error";
        }
        renderToolDrawerBody();
      };
      body.querySelectorAll("[data-use-hist]").forEach((btn) => {
        btn.onclick = () => {
          calcState.expr = btn.dataset.useHist;
          calcState.display = calcState.expr;
          renderToolDrawerBody();
        };
      });
    }
  }

  function openToolDrawer(toolName) {
    if (toolName === "scratch") {
      openScratchpad();
      return;
    }
    if (ui.activeTool === toolName) {
      closeToolDrawer();
      return;
    }
    ui.activeTool = toolName;
    const drawer = document.getElementById("toolDrawer");
    drawer.classList.remove("hidden");
    drawer.setAttribute("aria-hidden", "false");
    renderToolDrawerBody();
  }

  function closeToolDrawer() {
    ui.activeTool = null;
    const drawer = document.getElementById("toolDrawer");
    drawer.classList.add("hidden");
    drawer.setAttribute("aria-hidden", "true");
    document.querySelectorAll(".dock-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tool === "scratch" && ui.scratchOpen);
    });
  }

  // ------------------------------------------------------------------------
  // 10. 悬浮无限手写草稿纸（无限画布 + 双指拖放缩放 + 单指拖动模式 + 普通电容笔防误触）
  // ------------------------------------------------------------------------
  const scratch = {
    canvas: document.getElementById("scratchCanvas"),
    overlay: document.getElementById("scratchOverlay"),
    ctx: null,
    dpr: 1,
    drawing: false,
    panning: false,
    mode: "pen",          // pen | eraser | pan
    color: "#1E2923",
    sizes: [2.4, 4.5, 8],
    sizeLabels: ["细", "中", "粗"],
    sizeIdx: 0,
    solidBg: false,
    viewX: 0,
    viewY: 0,
    zoom: 1,
    minZoom: 0.45,
    maxZoom: 2.6,
    pointers: new Map(),  // pointerId -> { x, y }
    panStart: null,
    pinchState: null,
    strokeStartTime: 0,
    strokes: [],          // 笔画历史栈（世界坐标，支持最多 800 笔）
    currentStroke: null,
  };
  scratch.ctx = scratch.canvas.getContext("2d");

  function screenToWorld(sx, sy) {
    return {
      x: (sx - scratch.viewX) / scratch.zoom,
      y: (sy - scratch.viewY) / scratch.zoom,
    };
  }

  function applyScratchTransform() {
    scratch.ctx.setTransform(
      scratch.dpr * scratch.zoom,
      0,
      0,
      scratch.dpr * scratch.zoom,
      scratch.dpr * scratch.viewX,
      scratch.dpr * scratch.viewY
    );
  }

  function syncScratchHudAndGrid() {
    if (scratch.overlay) {
      const gridStep = Math.max(10, Math.round(24 * scratch.zoom * 10) / 10);
      scratch.overlay.style.backgroundPosition = `${Math.round(scratch.viewX)}px ${Math.round(scratch.viewY)}px`;
      scratch.overlay.style.backgroundSize = `${gridStep}px ${gridStep}px`;
    }
    const zBtn = document.getElementById("btnScratchZoomReset");
    if (zBtn) zBtn.textContent = `${Math.round(scratch.zoom * 100)}%`;
  }

  function resizeScratchCanvas() {
    scratch.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = window.innerWidth;
    const h = window.innerHeight;
    scratch.canvas.width = Math.floor(w * scratch.dpr);
    scratch.canvas.height = Math.floor(h * scratch.dpr);
    redrawAllStrokes();
  }

  function effectiveStrokeColor(color) {
    // 深色模式下若用黑笔，自动转为护眼浅白粉笔色保证清晰可见
    if (state.theme === "dark" && color === "#1E2923") return "#EEF3EF";
    return color;
  }

  function drawStrokePath(ctx, st) {
    if (!st.points.length) return;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (st.mode === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      ctx.strokeStyle = "rgba(0,0,0,1)";
      ctx.lineWidth = st.size * 5.2;
    } else {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = effectiveStrokeColor(st.color);
      ctx.lineWidth = st.size;
    }

    const pts = st.points;
    if (pts.length === 1) {
      ctx.fillStyle = st.mode === "eraser" ? "rgba(0,0,0,1)" : effectiveStrokeColor(st.color);
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, st.mode === "eraser" ? st.size * 2.6 : Math.max(st.size * 0.65, 1.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const midX = (pts[i].x + pts[i + 1].x) / 2;
      const midY = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
    ctx.restore();
  }

  function redrawAllStrokes() {
    const ctx = scratch.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, scratch.canvas.width, scratch.canvas.height);
    ctx.restore();
    applyScratchTransform();
    for (const st of scratch.strokes) drawStrokePath(ctx, st);
    if (scratch.currentStroke && scratch.currentStroke.points.length) {
      drawStrokePath(ctx, scratch.currentStroke);
    }
    syncScratchHudAndGrid();
  }

  function zoomScratchAt(targetZoom, pivotX, pivotY) {
    const nextZoom = Math.min(scratch.maxZoom, Math.max(scratch.minZoom, targetZoom));
    const wx = (pivotX - scratch.viewX) / scratch.zoom;
    const wy = (pivotY - scratch.viewY) / scratch.zoom;
    scratch.zoom = nextZoom;
    scratch.viewX = pivotX - wx * nextZoom;
    scratch.viewY = pivotY - wy * nextZoom;
    redrawAllStrokes();
  }

  function setScratchMode(mode) {
    scratch.mode = mode;
    document.getElementById("btnPenMode").classList.toggle("active", mode === "pen");
    document.getElementById("btnEraserMode").classList.toggle("active", mode === "eraser");
    const panBtn = document.getElementById("btnPanMode");
    if (panBtn) panBtn.classList.toggle("active", mode === "pan");
    scratch.canvas.classList.toggle("pan-mode", mode === "pan");
    if (mode !== "pan") scratch.canvas.classList.remove("panning");
  }

  function openScratchpad() {
    closeToolDrawer();
    ui.scratchOpen = true;
    const ov = document.getElementById("scratchOverlay");
    ov.classList.remove("hidden");
    ov.setAttribute("aria-hidden", "false");
    document.body.classList.add("scroll-locked");
    const saveBtn = document.getElementById("btnScratchSaveToNote");
    if (saveBtn) {
      saveBtn.classList.toggle("hidden", !(ui.view === "study" && ui.filteredIds.length > 0));
    }
    scratch.pointers.clear();
    scratch.pinchState = null;
    scratch.panning = false;
    scratch.drawing = false;
    scratch.currentStroke = null;
    resizeScratchCanvas();
    document.querySelectorAll('.dock-btn[data-tool="scratch"]').forEach((b) => b.classList.add("active"));
  }

  function closeScratchpad() {
    finishStroke();
    scratch.pointers.clear();
    scratch.pinchState = null;
    scratch.panning = false;
    scratch.canvas.classList.remove("panning");
    ui.scratchOpen = false;
    const ov = document.getElementById("scratchOverlay");
    ov.classList.add("hidden");
    ov.setAttribute("aria-hidden", "true");
    document.body.classList.remove("scroll-locked");
    document.querySelectorAll('.dock-btn[data-tool="scratch"]').forEach((b) => b.classList.remove("active"));
  }

  function getTwoPointerMetrics() {
    const arr = Array.from(scratch.pointers.values());
    if (arr.length < 2) return null;
    const a = arr[0];
    const b = arr[1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    return {
      dist: Math.max(10, Math.hypot(dx, dy)),
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2,
    };
  }

  // Pointer Events 支持普通电容笔 / 手指 / 鼠标，并内置随时双指拖动缩放 + 单指拖动模式
  scratch.canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    try { scratch.canvas.setPointerCapture(e.pointerId); } catch {}
    scratch.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // 双指触控：立即进入双指拖动 + 缩放（同时自动撤销刚落下的第一指误触点）
    if (scratch.pointers.size >= 2) {
      if (scratch.drawing) {
        const quickDot = Date.now() - scratch.strokeStartTime < 180 || (scratch.currentStroke && scratch.currentStroke.points.length <= 4);
        if (!quickDot && scratch.currentStroke && scratch.currentStroke.points.length) {
          scratch.strokes.push(scratch.currentStroke);
          if (scratch.strokes.length > 800) scratch.strokes.shift();
        }
        scratch.drawing = false;
        scratch.currentStroke = null;
        redrawAllStrokes();
      }
      scratch.panning = false;
      const m = getTwoPointerMetrics();
      if (m) {
        scratch.pinchState = {
          dist: m.dist,
          midX: m.midX,
          midY: m.midY,
          viewX: scratch.viewX,
          viewY: scratch.viewY,
          zoom: scratch.zoom,
        };
      }
      return;
    }

    // 单指/电容笔：拖动模式（或鼠标中键/右键）拖动画布
    if (scratch.mode === "pan" || e.button === 1 || e.button === 2) {
      scratch.panning = true;
      scratch.canvas.classList.add("panning");
      scratch.panStart = { x: e.clientX, y: e.clientY, viewX: scratch.viewX, viewY: scratch.viewY };
      return;
    }

    // 单指/电容笔：正常书写或擦除（转换至世界坐标）
    scratch.drawing = true;
    scratch.strokeStartTime = Date.now();
    const baseSize = scratch.sizes[scratch.sizeIdx];
    const penFactor = e.pointerType === "pen" && e.pressure > 0 ? 0.75 + e.pressure * 0.6 : 1;
    const wpt = screenToWorld(e.clientX, e.clientY);
    scratch.currentStroke = {
      mode: scratch.mode,
      color: scratch.color,
      size: (baseSize * penFactor) / scratch.zoom,
      points: [wpt],
    };
    applyScratchTransform();
    drawStrokePath(scratch.ctx, scratch.currentStroke);
  });

  scratch.canvas.addEventListener("pointermove", (e) => {
    if (!scratch.pointers.has(e.pointerId)) return;
    e.preventDefault();
    scratch.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // 双指拖动 + 缩放
    if (scratch.pointers.size >= 2 && scratch.pinchState) {
      const m = getTwoPointerMetrics();
      if (!m) return;
      const ps = scratch.pinchState;
      const nextZoom = Math.min(scratch.maxZoom, Math.max(scratch.minZoom, ps.zoom * (m.dist / ps.dist)));
      const worldPivotX = (ps.midX - ps.viewX) / ps.zoom;
      const worldPivotY = (ps.midY - ps.viewY) / ps.zoom;
      scratch.zoom = nextZoom;
      scratch.viewX = m.midX - worldPivotX * nextZoom;
      scratch.viewY = m.midY - worldPivotY * nextZoom;
      redrawAllStrokes();
      return;
    }

    // 单指拖动模式
    if (scratch.panning && scratch.panStart) {
      scratch.viewX = scratch.panStart.viewX + (e.clientX - scratch.panStart.x);
      scratch.viewY = scratch.panStart.viewY + (e.clientY - scratch.panStart.y);
      redrawAllStrokes();
      return;
    }

    // 书写 / 擦除
    if (!scratch.drawing || !scratch.currentStroke) return;
    const pts = scratch.currentStroke.points;
    const last = pts[pts.length - 1];
    const wpt = screenToWorld(e.clientX, e.clientY);
    const screenDx = (wpt.x - last.x) * scratch.zoom;
    const screenDy = (wpt.y - last.y) * scratch.zoom;
    if (screenDx * screenDx + screenDy * screenDy < 2.2) return; // 过滤微抖动
    pts.push(wpt);

    // 增量平滑绘制最新一段
    const ctx = scratch.ctx;
    applyScratchTransform();
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (scratch.currentStroke.mode === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      ctx.strokeStyle = "rgba(0,0,0,1)";
      ctx.lineWidth = scratch.currentStroke.size * 5.2;
    } else {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = effectiveStrokeColor(scratch.currentStroke.color);
      ctx.lineWidth = scratch.currentStroke.size;
    }
    ctx.beginPath();
    if (pts.length >= 3) {
      const p0 = pts[pts.length - 3];
      const p1 = pts[pts.length - 2];
      const p2 = pts[pts.length - 1];
      ctx.moveTo((p0.x + p1.x) / 2, (p0.y + p1.y) / 2);
      ctx.quadraticCurveTo(p1.x, p1.y, (p1.x + p2.x) / 2, (p1.y + p2.y) / 2);
    } else {
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(wpt.x, wpt.y);
    }
    ctx.stroke();
    ctx.restore();
  });

  function finishStroke() {
    if (!scratch.drawing) return;
    scratch.drawing = false;
    if (scratch.currentStroke && scratch.currentStroke.points.length) {
      scratch.strokes.push(scratch.currentStroke);
      if (scratch.strokes.length > 800) scratch.strokes.shift();
    }
    scratch.currentStroke = null;
  }

  function handleScratchPointerUp(e) {
    scratch.pointers.delete(e.pointerId);
    if (scratch.pointers.size < 2) {
      scratch.pinchState = null;
    }
    if (scratch.panning && scratch.pointers.size === 0) {
      scratch.panning = false;
      scratch.panStart = null;
      scratch.canvas.classList.remove("panning");
    }
    if (scratch.drawing && scratch.pointers.size === 0) {
      finishStroke();
    }
  }
  scratch.canvas.addEventListener("pointerup", handleScratchPointerUp);
  scratch.canvas.addEventListener("pointercancel", handleScratchPointerUp);

  // 触控板 / 鼠标滚轮平移与缩放
  scratch.canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      zoomScratchAt(scratch.zoom * factor, e.clientX, e.clientY);
    } else {
      scratch.viewX -= e.deltaX;
      scratch.viewY -= e.deltaY;
      redrawAllStrokes();
    }
  }, { passive: false });

  // 防止 iPad Safari 电容笔触摸滚动页面、弹出选字菜单
  scratch.canvas.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
  scratch.canvas.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });
  scratch.canvas.addEventListener("touchend", (e) => e.preventDefault(), { passive: false });
  scratch.canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  // 草稿纸工具条按钮
  document.querySelectorAll(".pen-color").forEach((btn) => {
    btn.onclick = () => {
      scratch.color = btn.dataset.color;
      setScratchMode("pen");
      document.querySelectorAll(".pen-color").forEach((b) => b.classList.toggle("active", b === btn));
    };
  });
  document.getElementById("btnPenMode").onclick = () => setScratchMode("pen");
  document.getElementById("btnEraserMode").onclick = () => setScratchMode("eraser");
  const btnPanMode = document.getElementById("btnPanMode");
  if (btnPanMode) btnPanMode.onclick = () => setScratchMode(scratch.mode === "pan" ? "pen" : "pan");
  document.getElementById("btnPenSize").onclick = (e) => {
    scratch.sizeIdx = (scratch.sizeIdx + 1) % scratch.sizes.length;
    e.currentTarget.textContent = scratch.sizeLabels[scratch.sizeIdx];
  };
  document.getElementById("btnScratchUndo").onclick = () => {
    scratch.strokes.pop();
    redrawAllStrokes();
  };
  document.getElementById("btnScratchClear").onclick = () => {
    if (!scratch.strokes.length) return;
    if (!confirm("确定清空当前草稿纸的全部演算内容吗？")) return;
    scratch.strokes = [];
    scratch.viewX = 0;
    scratch.viewY = 0;
    scratch.zoom = 1;
    redrawAllStrokes();
  };
  document.getElementById("btnScratchBg").onclick = (e) => {
    scratch.solidBg = !scratch.solidBg;
    document.getElementById("scratchOverlay").classList.toggle("solid-bg", scratch.solidBg);
    e.currentTarget.textContent = scratch.solidBg ? "⬜ 纯白纸" : "📄 半透明";
  };

  // 右下角缩放、向下扩展新空间与回原点导航
  const btnZoomIn = document.getElementById("btnScratchZoomIn");
  const btnZoomOut = document.getElementById("btnScratchZoomOut");
  const btnZoomReset = document.getElementById("btnScratchZoomReset");
  const btnMoreSpace = document.getElementById("btnScratchMoreSpace");
  const btnCenter = document.getElementById("btnScratchCenter");

  if (btnZoomIn) {
    btnZoomIn.onclick = () => zoomScratchAt(scratch.zoom * 1.2, window.innerWidth / 2, window.innerHeight / 2);
  }
  if (btnZoomOut) {
    btnZoomOut.onclick = () => zoomScratchAt(scratch.zoom / 1.2, window.innerWidth / 2, window.innerHeight / 2);
  }
  if (btnZoomReset) {
    btnZoomReset.onclick = () => zoomScratchAt(1, window.innerWidth / 2, window.innerHeight / 2);
  }
  if (btnMoreSpace) {
    btnMoreSpace.onclick = () => {
      scratch.viewY -= Math.round(window.innerHeight * 0.62);
      redrawAllStrokes();
      showToast("⬇️ 已移出下方新空白演算区（可点「📍 回原点」或拖动返回）");
    };
  }
  if (btnCenter) {
    btnCenter.onclick = () => {
      scratch.viewX = 0;
      scratch.viewY = 0;
      scratch.zoom = 1;
      redrawAllStrokes();
    };
  }

  document.getElementById("btnScratchSaveToNote").onclick = () => {
    if (ui.view !== "study" || !ui.filteredIds.length) return;
    if (!scratch.strokes.length) {
      showToast("草稿纸还是空的，先写点内容再保存哦 ✏️");
      return;
    }
    const qid = ui.filteredIds[ui.currentIndex];
    // 自动计算全部世界坐标笔画包围盒，保证拖得很远写的内容也能完整缩放到本题笔记里
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const st of scratch.strokes) {
      for (const pt of st.points) {
        if (pt.x < minX) minX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y > maxY) maxY = pt.y;
      }
    }
    const spanW = Math.max(320, maxX - minX + 40);
    const scaleToLogical = Math.min(1.15, (HN_LOGICAL_W - 40) / spanW);
    const offsetX = 20 - minX * scaleToLogical;
    const offsetY = 20 - minY * scaleToLogical;

    const converted = scratch.strokes.map((st) => ({
      m: st.mode === "eraser" ? "eraser" : "pen",
      c: st.color,
      s: Math.max(1.2, Math.round(st.size * scaleToLogical * 10) / 10),
      p: st.points.map((pt) => [
        Math.round((pt.x * scaleToLogical + offsetX) * 10) / 10,
        Math.round((pt.y * scaleToLogical + offsetY) * 10) / 10,
      ]),
    }));
    if (!state.handNotes) state.handNotes = {};
    state.handNotes[qid] = (state.handNotes[qid] || []).concat(converted);
    if (!state.handNotePrefs) state.handNotePrefs = { tab: "hand", color: "#1E2923", sizeIdx: 0, bg: "lined", heightIdx: 0 };
    state.handNotePrefs.tab = "hand";
    saveState();
    scratch.strokes = [];
    scratch.viewX = 0;
    scratch.viewY = 0;
    scratch.zoom = 1;
    redrawAllStrokes();
    closeScratchpad();
    renderCurrentQuestion();
    showToast("💾 草稿已保存到本题手写笔记！", "accent");
  };
  document.getElementById("btnCloseScratch").onclick = closeScratchpad;

  // ------------------------------------------------------------------------
  // 11. 导航切换、侧栏抽屉、左右滑动切题与事件绑定
  // ------------------------------------------------------------------------
  function closeMobileOverlays() {
    document.getElementById("studySidebar").classList.remove("open");
    document.getElementById("kbTocPanel").classList.remove("open");
    document.getElementById("backdrop").classList.add("hidden");
  }

  function switchView(viewName, opts = {}) {
    flushPendingInputs();
    if (ui.handNoteFullscreen || ui.examHandFullscreen) {
      ui.handNoteFullscreen = false;
      ui.examHandFullscreen = false;
      document.body.classList.remove("scroll-locked");
    }
    ui.view = viewName;
    document.body.classList.toggle("view-study", viewName === "study");
    closeMobileOverlays();
    document.querySelectorAll(".tab-btn").forEach((b) => {
      const act = b.dataset.view === viewName;
      b.classList.toggle("active", act);
      b.setAttribute("aria-selected", act ? "true" : "false");
    });
    document.querySelectorAll(".view-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `view-${viewName}`);
    });
    // 顶部侧栏按钮在刷题中心与知识库显示
    document.getElementById("btnToggleSidebar").style.visibility =
      viewName === "study" || viewName === "knowledge" ? "visible" : "hidden";

    if (!opts.skipSaveSession) saveSessionState(true);

    if (viewName === "study") renderCurrentQuestion();
    else if (viewName === "exam") renderExamView();
    else if (viewName === "knowledge") renderKnowledgeDoc();
    else if (viewName === "dashboard") renderDashboard();
  }

  // 顶部 Tab 切换
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.onclick = () => switchView(btn.dataset.view);
  });

  // 左侧栏折叠（横屏） / 抽屉呼出（竖屏）
  document.getElementById("btnToggleSidebar").onclick = () => {
    const isNarrow = window.innerWidth < 960;
    if (ui.view === "study") {
      const sb = document.getElementById("studySidebar");
      if (isNarrow) {
        const willOpen = !sb.classList.contains("open");
        sb.classList.toggle("open", willOpen);
        document.getElementById("backdrop").classList.toggle("hidden", !willOpen);
      } else {
        sb.classList.toggle("collapsed");
      }
    } else if (ui.view === "knowledge" && isNarrow) {
      const toc = document.getElementById("kbTocPanel");
      const willOpen = !toc.classList.contains("open");
      toc.classList.toggle("open", willOpen);
      document.getElementById("backdrop").classList.toggle("hidden", !willOpen);
    }
  };
  document.getElementById("btnCloseSidebar").onclick = closeMobileOverlays;
  document.getElementById("backdrop").onclick = closeMobileOverlays;
  const btnKbToc = document.getElementById("btnKbToggleToc");
  if (btnKbToc) btnKbToc.onclick = () => {
    document.getElementById("kbTocPanel").classList.add("open");
    document.getElementById("backdrop").classList.remove("hidden");
  };

  // 刷题筛选事件
  document.querySelectorAll("#modeGroup .mode-btn").forEach((btn) => {
    btn.onclick = () => {
      ui.mode = btn.dataset.mode;
      ui.reasonFilter = null;
      ui.variantFilterIds = null;
      syncFilterControls();
      applyStudyFilters(false);
    };
  });
  document.querySelectorAll("#typeChipGroup .chip").forEach((btn) => {
    btn.onclick = () => {
      ui.typeFilter = btn.dataset.type;
      ui.reasonFilter = null;
      ui.variantFilterIds = null;
      syncFilterControls();
      applyStudyFilters(false);
    };
  });
  document.querySelectorAll("#statusChipGroup .chip").forEach((btn) => {
    btn.onclick = () => {
      ui.statusFilter = btn.dataset.status;
      ui.reasonFilter = null;
      ui.variantFilterIds = null;
      if (ui.mode === "wrong_clear") ui.mode = "practice";
      syncFilterControls();
      applyStudyFilters(false);
    };
  });

  const searchInp = document.getElementById("studySearchInput");
  const clearSearchBtn = document.getElementById("btnClearSearch");
  searchInp.oninput = () => {
    ui.searchQuery = searchInp.value;
    clearSearchBtn.classList.toggle("hidden", !ui.searchQuery);
    applyStudyFilters(false);
  };
  clearSearchBtn.onclick = () => {
    searchInp.value = "";
    ui.searchQuery = "";
    clearSearchBtn.classList.add("hidden");
    applyStudyFilters(false);
  };

  // 章节树交互（事件委托）
  document.getElementById("chapterTree").addEventListener("click", (e) => {
    const expBtn = e.target.closest("[data-toggle-ch]");
    if (expBtn) {
      const ch = chapterTreeData[Number(expBtn.dataset.toggleCh)].chapter;
      if (ui.expandedChapters.has(ch)) ui.expandedChapters.delete(ch);
      else ui.expandedChapters.add(ch);
      renderChapterTree();
    }
  });
  document.getElementById("chapterTree").addEventListener("change", (e) => {
    const chBox = e.target.closest("[data-ch-check]");
    if (chBox) {
      const node = chapterTreeData[Number(chBox.dataset.chCheck)];
      node.sections.forEach((s) => {
        if (chBox.checked) ui.selectedSections.add(s.key);
        else ui.selectedSections.delete(s.key);
      });
      renderChapterTree();
      applyStudyFilters(false);
      return;
    }
    const secBox = e.target.closest("[data-sec-key]");
    if (secBox) {
      const key = secBox.dataset.secKey;
      if (secBox.checked) ui.selectedSections.add(key);
      else ui.selectedSections.delete(key);
      renderChapterTree();
      applyStudyFilters(false);
    }
  });

  document.getElementById("btnSelectAllCh").onclick = () => {
    chapterTreeData.forEach((n) => n.sections.forEach((s) => ui.selectedSections.add(s.key)));
    renderChapterTree();
    applyStudyFilters(false);
  };
  document.getElementById("btnClearAllCh").onclick = () => {
    ui.selectedSections.clear();
    renderChapterTree();
    applyStudyFilters(false);
  };

  // 底部常驻操作栏 & 顶部功能键
  document.getElementById("btnPrevQ").onclick = () => goQuestion(-1);
  document.getElementById("btnNextQ").onclick = () => goQuestion(1);
  document.getElementById("btnToggleAnswer").onclick = () => {
    if (!ui.filteredIds.length) return;
    ui.revealedAnswer = !ui.revealedAnswer;
    renderCurrentQuestion();
  };
  document.getElementById("btnFavQ").onclick = () => {
    if (!ui.filteredIds.length) return;
    const qid = ui.filteredIds[ui.currentIndex];
    if (state.favorites[qid]) {
      delete state.favorites[qid];
      showToast("已取消收藏");
    } else {
      state.favorites[qid] = true;
      showToast("⭐ 已加入收藏夹", "accent");
    }
    saveState();
    renderCurrentQuestion();
  };
  document.getElementById("btnQuickScratch").onclick = openScratchpad;
  document.getElementById("btnShuffle").onclick = () => {
    flushPendingInputs();
    for (let i = ui.filteredIds.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ui.filteredIds[i], ui.filteredIds[j]] = [ui.filteredIds[j], ui.filteredIds[i]];
    }
    ui.isShuffled = true;
    ui.currentIndex = 0;
    ui.revealedAnswer = ui.mode === "recite";
    ui.revealedSop = false;
    saveSessionState(true);
    renderCurrentQuestion();
    showToast("🔀 已随机打乱当前题单顺序");
  };

  // 题号快速跳转弹窗
  document.getElementById("btnOpenQNav").onclick = () => {
    flushPendingInputs();
    const grid = document.getElementById("qNavGrid");
    grid.innerHTML = ui.filteredIds
      .map((qid, idx) => {
        const st = state.progress[qid]?.status || "unseen";
        const cls = [st, idx === ui.currentIndex ? "current" : ""].join(" ");
        return `<button class="qnav-cell ${cls}" data-nav-idx="${idx}">${idx + 1}</button>`;
      })
      .join("");
    grid.querySelectorAll("[data-nav-idx]").forEach((b) => {
      b.onclick = () => {
        ui.currentIndex = Number(b.dataset.navIdx);
        ui.revealedAnswer = ui.mode === "recite";
        ui.revealedSop = false;
        document.getElementById("qNavModal").classList.add("hidden");
        saveSessionState(true);
        renderCurrentQuestion();
      };
    });
    document.getElementById("qNavModal").classList.remove("hidden");
  };

  // iPad 左右滑动切题（打开草稿纸、题干圈画或触摸输入框/表格时自动禁用）
  (function bindSwipeNavigation() {
    const area = document.getElementById("questionCardWrap");
    let sx = 0, sy = 0, active = false;
    area.addEventListener("touchstart", (e) => {
      if (ui.scratchOpen || ui.handNoteFullscreen || e.touches.length !== 1) return;
      if (e.target.closest("textarea, input, table, .hand-note-box, .stem-draw-bar, .q-stem-stage.drawing-active")) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      active = true;
    }, { passive: true });
    area.addEventListener("touchend", (e) => {
      if (!active || ui.scratchOpen) return;
      active = false;
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        if (dx < 0) goQuestion(1);
        else goQuestion(-1);
      }
    }, { passive: true });
  })();

  // 键盘左右键切题（接外接键盘的 iPad / 电脑友好）
  document.addEventListener("keydown", (e) => {
    if (ui.view !== "study" || ui.scratchOpen) return;
    if (document.activeElement && ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
    if (e.key === "ArrowLeft") goQuestion(-1);
    else if (e.key === "ArrowRight") goQuestion(1);
  });

  // 右侧工具栏绑定
  document.querySelectorAll(".dock-btn").forEach((b) => {
    b.onclick = () => openToolDrawer(b.dataset.tool);
  });
  const btnDockCollapse = document.getElementById("btnDockCollapse");
  if (btnDockCollapse) {
    btnDockCollapse.onclick = () => {
      const dock = document.getElementById("toolDock");
      const collapsed = dock.classList.toggle("collapsed");
      btnDockCollapse.textContent = collapsed ? "🧰" : "▾";
      btnDockCollapse.setAttribute("aria-expanded", collapsed ? "false" : "true");
      btnDockCollapse.title = collapsed ? "展开悬浮工具栏" : "收起悬浮工具栏";
    };
  }
  document.querySelectorAll(".tool-tab").forEach((t) => {
    t.onclick = () => {
      ui.activeTool = t.dataset.tool;
      renderToolDrawerBody();
    };
  });
  document.getElementById("btnCloseToolDrawer").onclick = closeToolDrawer;

  // 知识库切换与关键词搜索
  document.querySelectorAll(".kb-doc-btn, .kb-doc-btn-m").forEach((btn) => {
    btn.onclick = () => {
      ui.kbDocId = btn.dataset.doc;
      saveSessionState(true);
      renderKnowledgeDoc();
    };
  });
  let kbTimer = null;
  document.getElementById("kbSearchInput").oninput = (e) => {
    ui.kbQuery = e.target.value;
    clearTimeout(kbTimer);
    kbTimer = setTimeout(() => {
      kbCurrentMarks = highlightArticleMatches(document.getElementById("kbArticle"), ui.kbQuery);
    }, 200);
  };
  function stepKbMatch(delta) {
    if (!kbCurrentMarks.length) return;
    kbCurrentMarks[ui.kbMatchIdx]?.classList.remove("current");
    ui.kbMatchIdx = (ui.kbMatchIdx + delta + kbCurrentMarks.length) % kbCurrentMarks.length;
    const cur = kbCurrentMarks[ui.kbMatchIdx];
    cur.classList.add("current");
    cur.scrollIntoView({ behavior: "smooth", block: "center" });
    document.getElementById("kbMatchCount").textContent = `${ui.kbMatchIdx + 1} / ${kbCurrentMarks.length}`;
  }
  document.getElementById("btnKbPrev").onclick = () => stepKbMatch(-1);
  document.getElementById("btnKbNext").onclick = () => stepKbMatch(1);

  function toggleKbClozeMode() {
    ui.kbClozeMode = !ui.kbClozeMode;
    ui.kbClozeAllRevealed = false;
    applyKbClozeUI();
  }
  function toggleKbClozeRevealAll() {
    ui.kbClozeAllRevealed = !ui.kbClozeAllRevealed;
    document.querySelectorAll("#kbArticle .cloze-target").forEach((el) => {
      el.classList.toggle("cloze-revealed", ui.kbClozeAllRevealed);
    });
    const label = ui.kbClozeAllRevealed ? "全部遮盖" : "全部揭晓";
    const b1 = document.getElementById("btnKbClozeRevealAll");
    const b2 = document.getElementById("btnKbClozeBannerToggle");
    if (b1) b1.textContent = label;
    if (b2) b2.textContent = label;
  }
  const btnKbCloze = document.getElementById("btnKbClozeToggle");
  if (btnKbCloze) btnKbCloze.onclick = toggleKbClozeMode;
  const btnKbClozeM = document.getElementById("btnKbClozeToggleM");
  if (btnKbClozeM) btnKbClozeM.onclick = toggleKbClozeMode;
  const btnKbRevAll = document.getElementById("btnKbClozeRevealAll");
  if (btnKbRevAll) btnKbRevAll.onclick = toggleKbClozeRevealAll;
  const btnKbBannerRev = document.getElementById("btnKbClozeBannerToggle");
  if (btnKbBannerRev) btnKbBannerRev.onclick = toggleKbClozeRevealAll;

  // 主题、飘雪、设置、存储诊断与 JSON / 文本备份导出导入
  function toggleTheme() {
    state.theme = state.theme === "light" ? "dark" : "light";
    saveState();
    applyThemeUI();
    if (ui.scratchOpen) redrawAllStrokes();
    if (activeHandNoteRedraw) activeHandNoteRedraw();
    if (activeStemRedraw) activeStemRedraw();
    if (activeExpRedraw) activeExpRedraw();
    if (activeExamHandRedraw) activeExamHandRedraw();
  }
  function toggleAmbient() {
    state.ambient = !state.ambient;
    saveState();
    applyAmbientUI();
  }
  document.getElementById("btnThemeToggle").onclick = toggleTheme;
  document.getElementById("btnSettingTheme").onclick = toggleTheme;
  const btnAmbTgl = document.getElementById("btnAmbientToggle"); if (btnAmbTgl) btnAmbTgl.onclick = toggleAmbient;
  const btnSetAmb = document.getElementById("btnSettingAmbient"); if (btnSetAmb) btnSetAmb.onclick = toggleAmbient;

  function renderStorageDiagnostics() {
    const box = document.getElementById("storageDiagCard");
    if (!box) return;
    const doneCnt = Object.keys(state.progress || {}).length;
    const wrongCnt = Object.values(state.progress || {}).filter((r) => r && r.status === "wrong").length;
    const handCnt = Object.keys(state.handNotes || {}).filter((k) => state.handNotes[k]?.length).length;
    const markedQids = new Set([
      ...Object.keys(state.stemMarks || {}).filter((k) => state.stemMarks[k]?.length),
      ...Object.keys(state.expMarks || {}).filter((k) => state.expMarks[k]?.length),
    ]);
    const markCnt = markedQids.size;
    const txtCnt = Object.keys(state.notes || {}).filter((k) => state.notes[k]?.trim()).length;
    let approxKB = 0;
    try {
      approxKB = Math.max(1, Math.round(new Blob([JSON.stringify(state)]).size / 1024));
    } catch {}
    const lastTime = storageHealth.lastSavedAt
      ? new Date(storageHealth.lastSavedAt).toLocaleTimeString("zh-CN", { hour12: false })
      : "尚未保存";
    const idbBadge =
      storageHealth.idbAvailable === true
        ? `<span class="diag-badge ok">✅ 可用（大容量主存）</span>`
        : storageHealth.idbAvailable === false
          ? `<span class="diag-badge warn">❌ 不可用</span>`
          : `<span class="diag-badge info">检测中…</span>`;
    const lsBadge = storageHealth.lsAvailable
      ? storageHealth.lsQuotaExceeded
        ? `<span class="diag-badge info">✅ 核心记录正常（手写已自动转存 IndexedDB）</span>`
        : `<span class="diag-badge ok">✅ 可用（秒开镜像）</span>`
      : `<span class="diag-badge warn">❌ 不可用</span>`;
    const restricted = !storageHealth.lsAvailable && storageHealth.idbAvailable === false;
    box.className = `storage-diag-card${restricted ? " warn" : ""}`;
    box.innerHTML = `
      <div class="diag-row"><span>IndexedDB 大容量存储</span>${idbBadge}</div>
      <div class="diag-row"><span>localStorage 轻量镜像</span>${lsBadge}</div>
      <div class="diag-row"><span>已存记录统计</span><strong>已做 ${doneCnt} 题 · 错题 ${wrongCnt} · 圈画 ${markCnt} · 笔记 ${txtCnt + handCnt}</strong></div>
      <div class="diag-row"><span>当前数据体积 / 最近保存</span><span>约 ${approxKB} KB · ${lastTime}</span></div>
      ${restricted ? `<div style="color:var(--danger);font-weight:700;margin-top:2px;">⚠️ 当前环境禁止持久化存储，退出后记录会丢失，请立即使用下方导出或复制备份！</div>` : ""}
    `;
  }

  function openSettingsModal() {
    flushPendingInputs();
    renderStorageDiagnostics();
    document.getElementById("settingsModal").classList.remove("hidden");
  }

  document.getElementById("btnSettings").onclick = openSettingsModal;
  const saveStatusBtn = document.getElementById("saveStatusBadge");
  if (saveStatusBtn) saveStatusBtn.onclick = openSettingsModal;

  function applyImportedState(parsed) {
    if (!parsed || typeof parsed !== "object" || !parsed.progress || typeof parsed.progress !== "object") {
      throw new Error("无效的备份数据格式");
    }
    state = Object.assign(defaultState(), parsed);
    ui.sessionAnswered = {};
    ui.redoOverride = {};
    ui.exam = restoreExamFromState();
    saveState();
    applyThemeUI();
    applyAmbientUI();
    const restored = restoreSessionFromState();
    renderChapterTree();
    syncFilterControls();
    applyStudyFilters(false, {
      preferredQuestionId: restored.lastQuestionId,
      restoredShuffledIds: restored.shuffledIds,
      skipSaveSession: true,
    });
    switchView(ui.view, { skipSaveSession: true });
    if (ui.view === "dashboard") renderDashboard();
    document.getElementById("settingsModal").classList.add("hidden");
    showToast(`📥 进度恢复成功（已恢复 ${Object.keys(state.progress).length} 题记录）`, "accent");
  }

  document.getElementById("btnExportJson").onclick = () => {
    flushPendingInputs();
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
    a.href = url;
    a.download = `${STORAGE_PREFIX}_progress_${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("📤 进度已导出为 JSON 文件！");
  };

  document.getElementById("inputImportJson").onchange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        applyImportedState(parsed);
      } catch (err) {
        showToast("导入失败：" + err.message, "warn");
      }
      e.target.value = "";
    };
    reader.readAsText(file, "utf-8");
  };

  const btnCopyBackupCode = document.getElementById("btnCopyBackupCode");
  const btnToggleCodePaste = document.getElementById("btnToggleCodePaste");
  const backupCodePanel = document.getElementById("backupCodePanel");
  const backupCodeArea = document.getElementById("backupCodeArea");
  const btnRestoreBackupCode = document.getElementById("btnRestoreBackupCode");

  if (btnCopyBackupCode) {
    btnCopyBackupCode.onclick = async () => {
      flushPendingInputs();
      const raw = JSON.stringify(state);
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(raw);
          showToast("📋 进度备份已复制到剪贴板，可粘贴到备忘录保存！", "accent");
          return;
        }
      } catch {}
      if (backupCodePanel && backupCodeArea) {
        backupCodePanel.classList.remove("hidden");
        backupCodeArea.value = raw;
        backupCodeArea.focus();
        backupCodeArea.select();
        showToast("已展开备份文本，请全选复制保存到备忘录");
      }
    };
  }
  if (btnToggleCodePaste && backupCodePanel) {
    btnToggleCodePaste.onclick = () => {
      backupCodePanel.classList.toggle("hidden");
      if (!backupCodePanel.classList.contains("hidden") && backupCodeArea) {
        backupCodeArea.value = "";
        backupCodeArea.focus();
      }
    };
  }
  if (btnRestoreBackupCode && backupCodeArea) {
    btnRestoreBackupCode.onclick = () => {
      const txt = backupCodeArea.value.trim();
      if (!txt) {
        showToast("请先粘贴备份文本内容", "warn");
        return;
      }
      try {
        const parsed = JSON.parse(txt);
        applyImportedState(parsed);
        backupCodeArea.value = "";
        backupCodePanel.classList.add("hidden");
      } catch (err) {
        showToast("恢复失败：" + err.message, "warn");
      }
    };
  }

  function renderOverlayStrokesToDataUrl(strokes, w = 520, h = 150) {
    if (!Array.isArray(strokes) || !strokes.length) return "";
    const cv = document.createElement("canvas");
    cv.width = w * 2;
    cv.height = h * 2;
    const ctx = cv.getContext("2d");
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, w, h);
    for (const st of strokes) drawStemStroke(ctx, st, w, h);
    try { return cv.toDataURL("image/png"); } catch { return ""; }
  }

  function renderCompactStrokesToDataUrl(strokes, w = 560, h = 200) {
    if (!Array.isArray(strokes) || !strokes.length) return "";
    const cv = document.createElement("canvas");
    cv.style.width = `${w}px`;
    cv.style.height = `${h}px`;
    cv.width = w * 2;
    cv.height = h * 2;
    const ctx = cv.getContext("2d");
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const st of strokes) {
      for (const pt of st.p || []) {
        if (pt[0] < minX) minX = pt[0];
        if (pt[1] < minY) minY = pt[1];
        if (pt[0] > maxX) maxX = pt[0];
        if (pt[1] > maxY) maxY = pt[1];
      }
    }
    if (!Number.isFinite(minX)) return "";
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, w, h);
    const pad = 16;
    const spanX = Math.max(260, maxX - minX + pad * 2);
    const spanY = Math.max(120, maxY - minY + pad * 2);
    const fitScale = Math.min((w - 16) / spanX, (h - 16) / spanY, w / HN_LOGICAL_W);
    const ox = 8 - (minX - pad) * fitScale;
    const oy = 8 - (minY - pad) * fitScale;
    ctx.setTransform(2 * fitScale, 0, 0, 2 * fitScale, 2 * ox, 2 * oy);
    for (const st of strokes) drawCompactStroke(ctx, st);
    try { return cv.toDataURL("image/png"); } catch { return ""; }
  }

  function exportCheatSheet() {
    flushPendingInputs();
    const picked = BANK.filter((q) => {
      const r = state.progress[q.id];
      return (
        (r && (r.status === "wrong" || r.status === "review")) ||
        state.favorites[q.id] ||
        hasAnyNote(q.id)
      );
    });
    if (!picked.length) {
      showToast("暂无错题、收藏或笔记，先刷几道题再来导出考前急救册吧", "warn");
      return;
    }
    const reasonMap = Object.fromEntries(ERROR_REASONS.map((r) => [r.key, r.label]));
    const cardsHtml = picked
      .map((q, idx) => {
        const r = state.progress[q.id] || {};
        const badges = [];
        if (r.status === "wrong") badges.push("❌ 错题");
        else if (r.status === "review") badges.push("🟡 需巩固");
        if (state.favorites[q.id]) badges.push("★ 收藏");
        if (r.errorReason && reasonMap[r.errorReason]) badges.push(`错因：${reasonMap[r.errorReason]}`);
        const noteTxt = (state.notes[q.id] || "").trim();
        const handUrl = renderCompactStrokesToDataUrl(state.handNotes?.[q.id]);
        const stemUrl = renderOverlayStrokesToDataUrl(state.stemMarks?.[q.id]);
        const expUrl = renderOverlayStrokesToDataUrl(state.expMarks?.[q.id]);
        const optsHtml =
          Array.isArray(q.options) && q.options.length
            ? `<ul class="opts">${q.options.map((o) => `<li>${renderRichText(o)}</li>`).join("")}</ul>`
            : "";
        return `
          <article class="card">
            <div class="meta">
              <strong>#${idx + 1}（原题 #${q.id}）· ${q.type} · ${q.chapter}</strong>
              <span class="tags">${badges.join(" · ")}</span>
            </div>
            <div class="stem">${renderRichText(q.question).replace(/\n/g, "<br>")}</div>
            ${optsHtml}
            ${stemUrl ? `<div class="sketch"><div class="sk-lbl">题干圈画笔记：</div><img src="${stemUrl}" alt="题干圈画"></div>` : ""}
            <div class="ans">
              <div><strong>参考答案：</strong>${renderRichText(q.answer)}</div>
              ${q.explanation ? `<div class="exp"><strong>解析：</strong>${renderRichText(q.explanation).replace(/\n/g, "<br>")}</div>` : ""}
            </div>
            ${expUrl ? `<div class="sketch"><div class="sk-lbl">解析圈画笔记：</div><img src="${expUrl}" alt="解析圈画"></div>` : ""}
            ${noteTxt ? `<div class="note"><strong>个人文字笔记：</strong>${escapeUnsafeLt(noteTxt).replace(/\n/g, "<br>")}</div>` : ""}
            ${handUrl ? `<div class="sketch"><div class="sk-lbl">个人手写笔记：</div><img src="${handUrl}" alt="手写笔记"></div>` : ""}
          </article>`;
      })
      .join("");

    const docHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>${SUBJECT_NAME} · 个人考前急救册</title>
<style>
  body { font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; color: #1F2937; margin: 20px auto; max-width: 860px; line-height: 1.65; padding: 0 16px; }
  .toolbar { display: flex; justify-content: space-between; align-items: center; padding: 12px 16px; background: #EFF2F6; border-radius: 10px; margin-bottom: 18px; }
  .btn { padding: 8px 16px; border: none; border-radius: 8px; background: #2F5D8A; color: #FFF; font-weight: 700; cursor: pointer; }
  h1 { margin: 0 0 6px; font-size: 22px; color: #1F2937; }
  .sub { font-size: 13px; color: #4B5563; margin-bottom: 18px; }
  .card { border: 1px solid #D1D5DB; border-radius: 10px; padding: 14px 16px; margin-bottom: 14px; break-inside: avoid; }
  .meta { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 6px; font-size: 12.5px; color: #2F5D8A; border-bottom: 1px dashed #D1D5DB; padding-bottom: 6px; margin-bottom: 8px; }
  .tags { color: #C94652; font-weight: 700; }
  .stem { font-size: 15px; margin-bottom: 6px; }
  .opts { margin: 6px 0 8px; padding-left: 18px; font-size: 14px; }
  .ans { background: #F3F7FB; border-left: 3px solid #2F5D8A; padding: 8px 11px; border-radius: 6px; font-size: 13.5px; margin-top: 8px; }
  .exp { margin-top: 5px; color: #374151; }
  .note { background: #FFFBEB; border-left: 3px solid #B47B2B; padding: 7px 11px; border-radius: 6px; font-size: 13.5px; margin-top: 8px; }
  .sketch { margin-top: 8px; border: 1px solid #E5E7EB; border-radius: 8px; padding: 6px; }
  .sk-lbl { font-size: 12px; color: #6B7280; margin-bottom: 4px; }
  .sketch img { max-width: 100%; height: auto; display: block; }
  .m-frac { display: inline-flex; flex-direction: column; align-items: center; vertical-align: middle; margin: 0 2px; font-size: 0.9em; }
  .m-frac .m-num { border-bottom: 1px solid currentColor; padding: 0 3px; }
  @media print { .toolbar { display: none; } body { margin: 0; max-width: none; } }
</style>
</head>
<body>
  <div class="toolbar">
    <span><strong>${SUBJECT_NAME}</strong> · 个人考前急救册（共 ${picked.length} 题）</span>
    <button class="btn" onclick="window.print()">🖨️ 打印 / 存储为 PDF</button>
  </div>
  <h1>${SUBJECT_NAME} · 个人考前急救册</h1>
  <div class="sub">导出时间：${new Date().toLocaleString("zh-CN")} · 共收录错题/需巩固/收藏/笔记与圈画题 ${picked.length} 道</div>
  ${cardsHtml}
</body>
</html>`;

    const win = window.open("", "_blank");
    if (win) {
      win.document.open();
      win.document.write(docHtml);
      win.document.close();
      showToast(`🖨️ 已生成考前急救册（${picked.length} 题），可点击打印或存为 PDF`, "accent");
    } else {
      const blob = new Blob([docHtml], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${STORAGE_PREFIX}_cheatsheet.html`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(`📥 浏览器拦截了弹窗，已改为下载考前急救册 HTML（${picked.length} 题）`, "accent");
    }
  }

  const btnPrintCheat = document.getElementById("btnPrintCheatSheet");
  if (btnPrintCheat) btnPrintCheat.onclick = exportCheatSheet;

  document.getElementById("btnResetProgress").onclick = () => {
    if (!confirm("确定要清空所有刷题记录、错题本、收藏与笔记吗？")) return;
    if (!confirm("再次确认：此操作不可撤销（建议先点击上方导出备份），确认清空？")) return;
    clearInterval(examInterval);
    const keepTheme = state.theme;
    const keepAmbient = state.ambient;
    state = defaultState();
    state.theme = keepTheme;
    state.ambient = keepAmbient;
    ui.sessionAnswered = {};
    ui.redoOverride = {};
    ui.multiPending = {};
    ui.reasonFilter = null;
    ui.variantFilterIds = null;
    ui.exam = null;
    ui.mode = "practice";
    ui.typeFilter = "all";
    ui.statusFilter = "all";
    ui.searchQuery = "";
    ui.isShuffled = false;
    document.getElementById("studySearchInput").value = "";
    document.getElementById("btnClearSearch").classList.add("hidden");
    getAllSectionKeys().forEach((k) => ui.selectedSections.add(k));
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(CORE_STORAGE_KEY);
    } catch {}
    idbWriteChain = idbWriteChain.then(() => idbDelete(IDB_STATE_KEY));
    saveState();
    renderChapterTree();
    syncFilterControls();
    applyStudyFilters(false);
    if (ui.view === "dashboard") renderDashboard();
    if (ui.view === "exam") renderExamView();
    document.getElementById("settingsModal").classList.add("hidden");
    showToast("已重置全部进度");
  };

  // 通用弹窗关闭
  document.querySelectorAll(".modal-close").forEach((btn) => {
    btn.onclick = () => document.getElementById(btn.dataset.close).classList.add("hidden");
  });
  document.querySelectorAll(".modal").forEach((m) => {
    m.addEventListener("click", (e) => {
      if (e.target === m) m.classList.add("hidden");
    });
  });
  document.getElementById("btnCloseCelebrate").onclick = () => {
    document.getElementById("celebrateModal").classList.add("hidden");
  };

  window.addEventListener("resize", () => {
    if (state.ambient && FX.ambient !== "none") resizeAmbient();
    if (ui.scratchOpen) resizeScratchCanvas();
    if (activeHandNoteRedraw) activeHandNoteRedraw();
    if (activeStemRedraw) activeStemRedraw();
    if (activeExpRedraw) activeExpRedraw();
    if (activeExamHandRedraw) activeExamHandRedraw();
  });

  // 退出页面、切换后台或刷新前强制落盘所有未保存的笔记、手写笔画、题号与模拟考进度
  function persistBeforeExit() {
    flushPendingInputs();
    if (ui.exam) {
      state.activeExam = serializeExam(ui.exam);
    }
    saveSessionState(true);
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") persistBeforeExit();
  });
  window.addEventListener("pagehide", persistBeforeExit);
  window.addEventListener("beforeunload", persistBeforeExit);

  // ------------------------------------------------------------------------
  // 12. 应用初始化（同步秒开 + IndexedDB 异步补全大容量手写笔记/题干圈画与断点恢复）
  // ------------------------------------------------------------------------
  function applyLoadedStateToUI(showRestoreNotice = false) {
    applyThemeUI();
    applyAmbientUI();
    const restored = restoreSessionFromState();
    ui.exam = restoreExamFromState();
    renderChapterTree();
    syncFilterControls();
    applyStudyFilters(false, {
      preferredQuestionId: restored.lastQuestionId,
      restoredShuffledIds: restored.shuffledIds,
      skipSaveSession: true,
    });
    switchView(ui.view, { skipSaveSession: true });

    if (showRestoreNotice) {
      const doneCnt = Object.keys(state.progress || {}).length;
      if (doneCnt > 0) {
        const curQ = ui.filteredIds[ui.currentIndex];
        showToast(`📌 已自动恢复进度（已做 ${doneCnt}/${BANK.length} 题${curQ ? ` · 第 #${curQ} 题` : ""}）`, "accent");
      } else if (ui.exam && !ui.exam.submitted) {
        showToast("⏱️ 已恢复上次未完成的模拟考进度", "accent");
      }
    }
  }

  // 请求浏览器授予持久化存储权限（减少 移动端浏览器闲置清理风险）
  if (navigator.storage && typeof navigator.storage.persist === "function") {
    navigator.storage.persist().then((granted) => {
      storageHealth.persistentGranted = !!granted;
    }).catch(() => {});
  }

  const syncHadProgress =
    Object.keys(state.progress || {}).length > 0 ||
    Object.keys(state.stemMarks || {}).length > 0 ||
    Object.keys(state.expMarks || {}).length > 0 ||
    !!state.activeExam;
  applyLoadedStateToUI(syncHadProgress);
  updateSaveBadge("ok");

  // 异步从 IndexedDB 加载完整记录（含超出 localStorage 5MB 上限的手写笔记、题干/解析圈画与模考手写作答）
  idbGet(IDB_STATE_KEY).then((idbData) => {
    if (idbData && typeof idbData === "object") {
      const idbTs = Number(idbData.updatedAt || 0);
      const curTs = Number(state.updatedAt || 0);
      if (localMutationCount === 0) {
        if (
          idbTs > curTs ||
          (!syncHadProgress &&
            (Object.keys(idbData.progress || {}).length > 0 ||
              Object.keys(idbData.stemMarks || {}).length > 0 ||
              Object.keys(idbData.expMarks || {}).length > 0))
        ) {
          state = Object.assign(defaultState(), idbData);
          storageHealth.lastSavedAt = Math.max(storageHealth.lastSavedAt, idbTs);
          applyLoadedStateToUI(!syncHadProgress);
        } else {
          // 补回 localStorage 核心镜像中省略的大容量手写笔记、题干/解析圈画与模考手写作答
          let mergedExtra = false;
          let mergedExamHand = false;
          if (idbData.handNotes && Object.keys(idbData.handNotes).length) {
            for (const [k, v] of Object.entries(idbData.handNotes)) {
              if ((!state.handNotes[k] || !state.handNotes[k].length) && Array.isArray(v) && v.length) {
                state.handNotes[k] = v;
                mergedExtra = true;
              }
            }
          }
          if (idbData.stemMarks && Object.keys(idbData.stemMarks).length) {
            if (!state.stemMarks) state.stemMarks = {};
            for (const [k, v] of Object.entries(idbData.stemMarks)) {
              if ((!state.stemMarks[k] || !state.stemMarks[k].length) && Array.isArray(v) && v.length) {
                state.stemMarks[k] = v;
                mergedExtra = true;
              }
            }
          }
          if (idbData.expMarks && Object.keys(idbData.expMarks).length) {
            if (!state.expMarks) state.expMarks = {};
            for (const [k, v] of Object.entries(idbData.expMarks)) {
              if ((!state.expMarks[k] || !state.expMarks[k].length) && Array.isArray(v) && v.length) {
                state.expMarks[k] = v;
                mergedExtra = true;
              }
            }
          }
          if (idbData.activeExam && idbData.activeExam.handAnswers && state.activeExam) {
            if (!state.activeExam.handAnswers) state.activeExam.handAnswers = {};
            for (const [k, v] of Object.entries(idbData.activeExam.handAnswers)) {
              if ((!state.activeExam.handAnswers[k] || !state.activeExam.handAnswers[k].length) && Array.isArray(v) && v.length) {
                state.activeExam.handAnswers[k] = v;
                if (ui.exam) {
                  if (!ui.exam.handAnswers) ui.exam.handAnswers = {};
                  ui.exam.handAnswers[k] = v;
                }
                mergedExamHand = true;
              }
            }
          }
          if (mergedExtra && ui.view === "study") renderCurrentQuestion();
          if (mergedExamHand && ui.view === "exam") renderExamView();
        }
      } else {
        // 用户在首帧已产生操作，仅安全补回未改动题目的手写笔记与题干/解析圈画
        let backfilled = false;
        if (idbData.handNotes && Object.keys(idbData.handNotes).length) {
          for (const [k, v] of Object.entries(idbData.handNotes)) {
            if (!state.handNotes[k] && Array.isArray(v) && v.length) {
              state.handNotes[k] = v;
              backfilled = true;
            }
          }
        }
        if (idbData.stemMarks && Object.keys(idbData.stemMarks).length) {
          if (!state.stemMarks) state.stemMarks = {};
          for (const [k, v] of Object.entries(idbData.stemMarks)) {
            if (!state.stemMarks[k] && Array.isArray(v) && v.length) {
              state.stemMarks[k] = v;
              backfilled = true;
            }
          }
        }
        if (idbData.expMarks && Object.keys(idbData.expMarks).length) {
          if (!state.expMarks) state.expMarks = {};
          for (const [k, v] of Object.entries(idbData.expMarks)) {
            if (!state.expMarks[k] && Array.isArray(v) && v.length) {
              state.expMarks[k] = v;
              backfilled = true;
            }
          }
        }
        if (backfilled) saveState({ silent: true, skipMutationMark: true });
      }
    } else if (syncHadProgress && storageHealth.idbAvailable) {
      // 首次从旧版 localStorage 升级：自动迁移一份完整数据到 IndexedDB
      saveState({ silent: true, skipMutationMark: true });
    }

    if (!storageHealth.lsAvailable && storageHealth.idbAvailable === false) {
      updateSaveBadge("warn");
      showToast("⚠️ 当前浏览环境不支持本地保存，退出后记录会丢失，请用 Safari 打开或手动导出备份！", "warn");
    } else {
      updateSaveBadge("ok");
    }
  });
})();
