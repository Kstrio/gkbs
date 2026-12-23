/* 高考背记站 · 本地学习应用 */
(function () {
  'use strict';

  const BANK = window.GKBS_BANK;
  if (!BANK || !Array.isArray(BANK.subjects)) {
    document.getElementById('app').innerHTML = '<div class="boot-screen"><div class="boot-mark"><img src="assets/gkbs-mark.svg" alt=""></div><div class="boot-title">题库加载失败</div><div class="boot-sub">请确认 app/data/bank.js 存在，并用启动脚本打开。</div></div>';
    return;
  }

  const STORAGE_KEY = 'gkbs_state_v1';
  const SUBJECTS = BANK.subjects;
  const subjectMap = new Map();
  const unitMap = new Map();
  const englishItemMap = new Map();
  const englishWordUnitMap = new Map();
  const englishFrequencyUnitMap = new Map();
  SUBJECTS.forEach(function (s) {
    subjectMap.set(s.id, s);
    const itemById = new Map();
    (s.units || []).forEach(function (u) {
      unitMap.set(unitKey(s.id, u.id), u);
      (u.items || []).forEach(function (item) {
        if (item.id) itemById.set(item.id, item);
        if (s.id === 'english' && item.id) englishItemMap.set(item.id, item);
        if (s.id === 'english' && item.word && u.id.indexOf('enw-u') === 0) englishWordUnitMap.set(String(item.word).toLowerCase(), u.id);
      });
    });
    // NGSL units store stable item IDs only; hydrate from the alphabetical units
    // so we don't duplicate the 3,744 dictionary entries inside the bank payload.
    (s.frequencyUnits || []).forEach(function (u) {
      u.items = (u.itemIds || []).map(function (id) { return itemById.get(id); }).filter(Boolean);
      u.items.forEach(function (item) { if (s.id === 'english' && item.word) englishFrequencyUnitMap.set(String(item.word).toLowerCase(), u.id); });
      unitMap.set(unitKey(s.id, u.id), u);
    });
  });

  const PUNCT_RE = /[\s\u3000，。！？；：、,.!?;:'"“”‘’（）()《》〈〉「」『』【】\[\]—…·\-]/g;
  const CN_SPLIT_RE = /[，。；：！？,;:!?]/;
  const CN_INTERVALS = [1, 2, 4, 7, 15, 30];
  const SESSION_STAGES = 4;

  let state = defaultState();
  let storageMode = 'local';
  let saveChain = Promise.resolve();
  let saveTimer = null;
  let saveStatus = 'local';
  let connectionLostShown = false;
  let currentRouteName = '';
  let currentSubjectId = null;
  let routeSeq = 0;
  let studySession = null;
  let studyTick = null;
  let quizSession = null;
  let setupState = null;
  let modalState = null;
  let pendingNavHref = null;
  let onboardShownThisLoad = false;
  let subjectSearchTimers = {};
  let unitQuestionCache = new Map();
  let unitQuestionCountCache = new Map();
  let chinesePairCache = new Map();
  let chineseFocusCache = new Map();
  let focusQuestionCache = new Map();
  let chineseQuestionCountCache = new Map();
  let subjectQuestionCountCache = new Map();
  let unitAttemptedCache = { stamp: 0, map: null };
  let toastLast = { text: '', at: 0 };

  const uiState = {
    subjectGroup: {},
    subjectSearch: {},
    subjectLimit: {},
    focusSearch: null,
    wrong: { status: 'active', subject: 'all', sort: 'recent' }
  };

  function defaultState() {
    return {
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: null,
      settings: {
        dailyGoal: 20,
        autoMaster: true,
        recallDefault: false,
        ttsRate: 0.9,
        onboarded: false
      },
      questions: {},
      wrong: {},
      studied: {},
      vocabulary: {},
      daily: {},
      sessions: [],
      lastStudy: null,
      totalStudySeconds: 0
    };
  }

  function normalizeState(raw) {
    const base = defaultState();
    if (!raw || typeof raw !== 'object') return base;
    const out = Object.assign({}, base, raw);
    out.settings = Object.assign({}, base.settings, raw.settings || {});
    out.questions = (raw.questions && typeof raw.questions === 'object') ? raw.questions : {};
    out.wrong = (raw.wrong && typeof raw.wrong === 'object') ? raw.wrong : {};
    out.studied = (raw.studied && typeof raw.studied === 'object') ? raw.studied : {};
    out.vocabulary = (raw.vocabulary && typeof raw.vocabulary === 'object') ? raw.vocabulary : {};
    out.daily = (raw.daily && typeof raw.daily === 'object') ? Object.assign({}, raw.daily) : {};
    Object.keys(out.daily).forEach(function (dayKeyValue) {
      const d = out.daily[dayKeyValue] || {};
      const anyCount = (Number(d.attempts) || 0) + (Number(d.correct) || 0) + (Number(d.wrong) || 0) + (Number(d.fuzzy) || 0) + (Number(d.studySeconds) || 0);
      const bySubject = d.bySubject && typeof d.bySubject === 'object' ? Object.keys(d.bySubject) : [];
      if (!anyCount && !bySubject.length) delete out.daily[dayKeyValue];
    });
    out.sessions = Array.isArray(raw.sessions) ? raw.sessions.slice(0, 200) : [];
    out.lastStudy = raw.lastStudy || null;
    out.totalStudySeconds = Number(raw.totalStudySeconds) || 0;
    out.settings.dailyGoal = Number(out.settings.dailyGoal) || 20;
    out.settings.ttsRate = Math.min(1.2, Math.max(0.6, Number(out.settings.ttsRate) || 0.9));
    out.settings.autoMaster = out.settings.autoMaster !== false;
    out.settings.recallDefault = out.settings.recallDefault === true;
    out.settings.onboarded = out.settings.onboarded === true;
    out.version = 1;
    return out;
  }

  function unitKey(subjectId, unitId) {
    return subjectId + '|' + unitId;
  }

  function getSubject(subjectId) {
    return subjectMap.get(subjectId) || null;
  }

  function getUnit(subjectId, unitId) {
    const known = unitMap.get(unitKey(subjectId, unitId));
    if (known) return known;
    if (subjectId === 'english' && unitId === 'en-vocab-review') return getVocabularyReviewUnit();
    return null;
  }

  function subjectName(subjectId) {
    const s = getSubject(subjectId);
    return s ? s.name : '';
  }

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }

  function $$(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function renderPromptText(prompt, subjectId) {
    return window.GKBS_MATH.render(prompt, subjectId);
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function dateKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function todayKey() {
    return dateKey(new Date());
  }

  function addDays(dayKeyValue, n) {
    const parts = String(dayKeyValue).split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    d.setDate(d.getDate() + n);
    return dateKey(d);
  }

  function daysFromToday(dayKeyValue) {
    const parts = String(dayKeyValue).split('-').map(Number);
    const target = new Date(parts[0], parts[1] - 1, parts[2]);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((target.getTime() - today.getTime()) / 86400000);
  }

  function formatDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    const now = new Date();
    const sameYear = d.getFullYear() === now.getFullYear();
    return (sameYear ? '' : d.getFullYear() + '年') + (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function formatTime(seconds) {
    seconds = Math.max(0, Math.floor(seconds || 0));
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return (h ? pad2(h) + ':' : '') + pad2(m) + ':' + pad2(s);
  }

  function formatMinutes(seconds) {
    const secs = Number(seconds) || 0;
    if (secs <= 0) return '0 分钟';
    if (secs < 60) return '不到 1 分钟';
    const mins = Math.round(secs / 60);
    if (mins < 60) return mins + ' 分钟';
    return Math.floor(mins / 60) + ' 小时 ' + (mins % 60) + ' 分钟';
  }

  function percent(n, d) {
    if (!d) return 0;
    return Math.max(0, Math.min(100, Math.round(n / d * 100)));
  }

  function greetWord() {
    const h = new Date().getHours();
    if (h < 6) return '夜深了';
    if (h < 11) return '早上好';
    if (h < 13) return '上午好';
    if (h < 18) return '下午好';
    return '晚上好';
  }

  function todayLabel() {
    const d = new Date();
    const week = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
    return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日 · ' + week[d.getDay()];
  }

  function gaokaoInfo() {
    const now = new Date();
    let year = now.getFullYear();
    let target = new Date(year, 5, 7, 0, 0, 0);
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (today.getTime() > target.getTime()) {
      year += 1;
      target = new Date(year, 5, 7, 0, 0, 0);
    }
    const days = Math.round((target.getTime() - today.getTime()) / 86400000);
    return { year: year, days: days };
  }

  function normText(value) {
    return String(value == null ? '' : value).normalize('NFKC').toLowerCase().replace(PUNCT_RE, '');
  }

  function normalizeAnswer(value, type) {
    let s = String(value == null ? '' : value).normalize('NFKC').trim();
    if (type === 'en') {
      s = s.toLowerCase().replace(/[’‘`]/g, "'");
      s = s.replace(/[，。！？；：、,.!?;:"“”()（）\[\]【】《》〈〉「」『』—–]/g, ' ');
      s = s.replace(/-/g, ' ');
      s = s.replace(/\s+/g, ' ').trim();
      return s;
    }
    if (type === 'chem') {
      s = s.replace(/\s+/g, '');
      s = s.replace(/[→⟶⇌]/g, '=');
      s = s.replace(/[−–—]/g, '-');
      s = s.replace(/\^/g, '');
      s = s.replace(/（/g, '(').replace(/）/g, ')');
      s = s.replace(/[↑↑]/g, '↑').replace(/[↓↓]/g, '↓');
      return s;
    }
    if (type === 'text') {
      return s.toLowerCase().replace(/\s+/g, ' ').trim();
    }
    return s.toLowerCase().replace(/[\s\u3000]/g, '').replace(PUNCT_RE, '');
  }

  function defaultNormalize(q) {
    if (q && q.normalize) return q.normalize;
    if (q && q.kind === 'fixed' && q.examType === 'en') return 'en';
    return 'zh';
  }

  function isCorrect(q, input) {
    const type = q.normalize || 'zh';
    const target = normalizeAnswer(input, type);
    if (!target) return false;
    const candidates = [q.answer].concat(Array.isArray(q.accept) ? q.accept : []);
    return candidates.some(function (a) { return normalizeAnswer(a, type) === target; });
  }

  function cloneQuestion(q) {
    return Object.assign({}, q, {
      accept: Array.isArray(q.accept) ? q.accept.slice() : []
    });
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function unique(list) {
    const seen = new Set();
    return list.filter(function (x) { if (seen.has(x)) return false; seen.add(x); return true; });
  }

  /* ---------------- Toast / modal ---------------- */

  function toast(message, type, duration) {
    type = type || 'info';
    const now = Date.now();
    if (message === toastLast.text && now - toastLast.at < 500) return;
    toastLast = { text: message, at: now };
    const root = document.getElementById('toast-root');
    if (!root) return;
    const icons = { success: '✓', error: '!', warn: '!', info: 'i' };
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.innerHTML = '<span class="toast-icon">' + (icons[type] || 'i') + '</span><span>' + esc(message) + '</span>';
    root.appendChild(el);
    while (root.children.length > 4) root.removeChild(root.firstChild);
    window.setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, duration || 3200);
  }

  function setModal(html, type) {
    const root = document.getElementById('modal-root');
    root.innerHTML = html;
    document.body.classList.add('modal-open');
    modalState = { type: type || 'generic' };
  }

  function closeModal(force) {
    if (modalState && modalState.type === 'onboard' && !force) return;
    const root = document.getElementById('modal-root');
    if (root) root.innerHTML = '';
    document.body.classList.remove('modal-open');
    modalState = null;
    pendingConfirm = null;
    if (!quizSession) setupState = null;
  }

  function openConfirm(opts, onConfirm) {
    const title = opts.title || '确认操作';
    const message = opts.message || '';
    const confirmLabel = opts.confirmLabel || '确认';
    const cancelLabel = opts.cancelLabel || '取消';
    const danger = opts.danger !== false;
    pendingConfirm = onConfirm || null;
    setModal(
      '<div class="modal-backdrop" data-action="modal-backdrop">' +
      '<div class="modal" role="dialog" aria-modal="true">' +
      '<div class="modal-head"><div><div class="modal-kicker">' + esc(opts.kicker || 'PLEASE CONFIRM') + '</div><div class="modal-title">' + esc(title) + '</div></div><button class="modal-close" data-action="close-modal" aria-label="关闭">×</button></div>' +
      '<div class="modal-body"><div class="confirm-text">' + esc(message) + '</div></div>' +
      '<div class="modal-foot"><button class="btn btn-ghost" data-action="close-modal">' + esc(cancelLabel) + '</button><button class="btn ' + (danger ? 'btn-danger' : 'btn-primary') + '" data-action="confirm-ok">' + esc(confirmLabel) + '</button></div>' +
      '</div></div>', 'confirm');
  }

  let pendingConfirm = null;

  /* ---------------- Persistence ---------------- */

  function readLocal() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function writeLocal() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      return false;
    }
  }

  function setSaveStatus(status) {
    saveStatus = status;
    const text = document.getElementById('saveText');
    const dot = document.getElementById('saveDot');
    if (text) {
      if (status === 'saved') text.textContent = storageMode === 'server' ? '已保存 · D 盘进度文件' : '已保存 · 浏览器缓存';
      else if (status === 'saving') text.textContent = '正在保存…';
      else if (status === 'offline') text.textContent = '无法写入 · 浏览器缓存';
      else text.textContent = '浏览器缓存模式';
    }
    if (dot) {
      dot.className = 'save-dot' + (status === 'saving' ? ' saving' : (status === 'offline' || storageMode !== 'server' ? ' offline' : ''));
    }
  }

  function saveState(immediate) {
    state.updatedAt = new Date().toISOString();
    writeLocal();
    if (storageMode === 'server') {
      setSaveStatus('saving');
      if (saveTimer) {
        window.clearTimeout(saveTimer);
        saveTimer = null;
      }
      if (immediate) {
        return queueServerSave();
      }
      saveTimer = window.setTimeout(function () {
        saveTimer = null;
        queueServerSave();
      }, 320);
      return Promise.resolve();
    }
    setSaveStatus('local');
    return Promise.resolve();
  }

  function queueServerSave() {
    const snapshot = JSON.stringify(state);
    saveChain = saveChain.then(function () {
      return fetch('/api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: snapshot
      }).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      }).then(function () {
        if (storageMode === 'server') setSaveStatus('saved');
      }).catch(function () {
        if (!connectionLostShown) {
          connectionLostShown = true;
          storageMode = 'local';
          setSaveStatus('offline');
          toast('无法写入 D:\\gkbs\\data\\progress.json，已切换为浏览器缓存。请重新启动背记站。', 'error', 6500);
        }
      });
    });
    return saveChain;
  }

  function fetchApi(path, options) {
    return fetch(path, Object.assign({ cache: 'no-store' }, options || {}));
  }

  async function hydrateState() {
    let local = readLocal();
    let server = null;
    let serverNeedsCleanup = false;
    try {
      const res = await fetchApi('/api/state');
      if (res.ok) {
        const type = res.headers.get('content-type') || '';
        if (type.indexOf('application/json') >= 0) {
          const data = await res.json();
          if (data && typeof data === 'object') {
            storageMode = 'server';
            if (data.version || data.questions || data.settings || data.createdAt) {
              server = data;
              const days = data.daily && typeof data.daily === 'object' ? data.daily : {};
              serverNeedsCleanup = Object.keys(days).some(function (key) {
                const d = days[key] || {};
                const counts = (Number(d.attempts) || 0) + (Number(d.correct) || 0) + (Number(d.wrong) || 0) + (Number(d.fuzzy) || 0) + (Number(d.studySeconds) || 0);
                return !counts && !(d.bySubject && Object.keys(d.bySubject).length);
              });
            }
          }
        }
      }
    } catch (e) {
      storageMode = 'local';
    }

    if (storageMode === 'server') {
      if (server && local && local.updatedAt && server.updatedAt && new Date(local.updatedAt).getTime() > new Date(server.updatedAt).getTime()) {
        state = normalizeState(local);
        saveState(true);
        toast('检测到较新的浏览器缓存，已同步到 D 盘进度文件。', 'info');
      } else if (server) {
        state = normalizeState(server);
        setSaveStatus('saved');
      } else if (local) {
        state = normalizeState(local);
        saveState(true);
        toast('已把浏览器里的进度写入 D:\\gkbs\\data\\progress.json。', 'info');
      } else {
        state = defaultState();
        saveState(true);
      }
    } else {
      state = normalizeState(local || defaultState());
      setSaveStatus(local ? 'local' : 'local');
    }
    if (storageMode === 'server' && serverNeedsCleanup) await saveState(true);
    refreshMeta();
    if (storageMode !== 'server') setSaveStatus('local');
  }

  /* ---------------- Study / question helpers ---------------- */

  function cleanChunk(s) {
    return String(s || '').replace(/^[“”"'‘’「」『』\s]+|[“”"'‘’「」『』\s]+$/g, '').trim();
  }

  function getChinesePairs(item) {
    if (chinesePairCache.has(item.id)) return chinesePairCache.get(item.id);
    const pairs = [];
    const seen = new Set();
    (item.required || []).forEach(function (line) {
      const chunks = String(line).split(CN_SPLIT_RE).map(cleanChunk).filter(function (x) { return x.length >= 1; });
      for (let i = 0; i < chunks.length - 1; i++) {
        const a = chunks[i].replace(/[。！？；：，、,.;:!?]/g, '');
        const b = chunks[i + 1].replace(/[。！？；：，、,.;:!?]/g, '');
        if (a.length < 1 || b.length < 1 || a === b) continue;
        const key = a + '\u0001' + b;
        if (seen.has(key)) continue;
        seen.add(key);
        pairs.push([a, b]);
      }
    });
    chinesePairCache.set(item.id, pairs);
    return pairs;
  }

  function chineseFocusLevels(item) {
    if (chineseFocusCache.has(item.id)) return chineseFocusCache.get(item.id);
    const levels = { primary: new Set(), secondary: new Set() };
    function addLine(line, level) {
      const chunks = String(line || '').split(CN_SPLIT_RE).map(cleanChunk).filter(function (x) { return x.length >= 1; });
      for (let i = 0; i < chunks.length - 1; i++) {
        const a = chunks[i].replace(/[。！？；：，、,.;:!?]/g, '');
        const b = chunks[i + 1].replace(/[。！？；：，、,.;:!?]/g, '');
        if (a.length < 1 || b.length < 1) continue;
        levels[level].add(a + '\u0001' + b);
      }
    }
    (item.focusPrimary || []).forEach(function (line) { addLine(line, 'primary'); });
    (item.focusSecondary || []).forEach(function (line) { addLine(line, 'secondary'); });
    chineseFocusCache.set(item.id, levels);
    return levels;
  }

  function countChineseQuestions(item) {
    if (chineseQuestionCountCache.has(item.id)) return chineseQuestionCountCache.get(item.id);
    const n = getChinesePairs(item).length * 2 + ((item.translationPairs || []).length * 2) + ((item.extraQuizzes || []).length) + ((item.memoryCards || []).length);
    chineseQuestionCountCache.set(item.id, n);
    return n;
  }

  function countUnitQuestions(subjectId, unit) {
    const k = unitKey(subjectId, unit.id);
    if (unitQuestionCountCache.has(k)) return unitQuestionCountCache.get(k);
    let n = 0;
    if (subjectId === 'chinese') {
      (unit.items || []).forEach(function (it) { n += countChineseQuestions(it); });
    } else if (subjectId === 'english') {
      (unit.items || []).forEach(function (it) {
        if (it.word) n += 3;
        else n += (it.quizzes || []).length;
        n += (it.memoryCards || []).length;
      });
    } else {
      (unit.items || []).forEach(function (it) { n += (it.quizzes || []).length + ((it.memoryCards || []).length); });
    }
    n += (unit.memoryCards || []).length;
    unitQuestionCountCache.set(k, n);
    return n;
  }

  function subjectQuestionCount(subjectId) {
    if (subjectQuestionCountCache.has(subjectId)) return subjectQuestionCountCache.get(subjectId);
    const subject = getSubject(subjectId);
    let n = 0;
    if (subject) (subject.units || []).forEach(function (u) { n += countUnitQuestions(subjectId, u); });
    subjectQuestionCountCache.set(subjectId, n);
    return n;
  }

  function attachQuestion(q, subjectId, unitId, itemTitle) {
    const subject = getSubject(subjectId);
    const unit = getUnit(subjectId, unitId);
    const out = cloneQuestion(q);
    out.subjectId = subjectId;
    out.unitId = unitId;
    out.unitName = unit ? unit.name : '';
    out.subjectName = subject ? subject.name : '';
    out.subjectColor = subject ? subject.color : '#2e5a4d';
    out.itemTitle = itemTitle || out.itemTitle || '';
    out.examType = subjectId === 'english' ? 'en' : '';
    return out;
  }

  function generateMemoryQuestion(card, subjectId, unitId, itemTitle) {
    if (!card || !card.id || !card.cue || !card.answer) return null;
    const q = attachQuestion({
      id: 'memory|' + subjectId + '|' + card.id,
      kind: 'fixed',
      prompt: card.cue,
      answer: card.answer,
      accept: Array.isArray(card.accept) ? card.accept : [],
      normalize: card.normalize || (subjectId === 'english' ? 'en' : 'zh'),
      explain: (card.reason ? '为什么这样记：' + card.reason + '\n' : '') + (card.contrast ? '易混辨析：' + card.contrast + '\n' : '') + (card.source ? '参考：' + card.source : ''),
      source: card.source || '记忆卡',
      label: card.topic || '记忆卡',
      subtype: 'memory_card',
      focusLevel: card.tier || 'secondary',
      examKind: card.examKind || '',
      memoryCardId: card.id
    }, subjectId, unitId, itemTitle || card.topic || '重点记忆卡');
    q.itemId = card.itemId || '';
    return q;
  }

  function generateChineseQuestions(item, subjectId, unitId) {
    const out = [];
    const pairs = getChinesePairs(item);
    const focusLevels = chineseFocusLevels(item);
    const title = item.title;
    pairs.forEach(function (pair, idx) {
      const a = pair[0], b = pair[1];
      const pairKey = a + '\u0001' + b;
      const focusLevel = focusLevels.primary.has(pairKey) ? 'primary' : (focusLevels.secondary.has(pairKey) ? 'secondary' : '');
      out.push(attachQuestion({
        id: 'chn|' + item.id + '|p|' + idx + '|next',
        kind: 'fixed',
        prompt: '上句：' + a + '\n请写出下一句。',
        answer: b,
        accept: [b],
        normalize: 'zh',
        explain: '原句：' + a + '，' + b + '。\n出自：' + title + '。',
        source: item.source || 'chinese-language-k12',
        label: '补写下句',
        subtype: 'line_next',
        focusLevel: focusLevel
      }, subjectId, unitId, title));
      out.push(attachQuestion({
        id: 'chn|' + item.id + '|p|' + idx + '|prev',
        kind: 'fixed',
        prompt: '下句：' + b + '\n请写出上一句。',
        answer: a,
        accept: [a],
        normalize: 'zh',
        explain: '原句：' + a + '，' + b + '。\n出自：' + title + '。',
        source: item.source || 'chinese-language-k12',
        label: '补写上句',
        subtype: 'line_prev',
        focusLevel: focusLevel
      }, subjectId, unitId, title));
    });
    (item.translationPairs || []).forEach(function (pair, idx) {
      out.push(attachQuestion({
        id: 'chn|' + item.id + '|t|' + idx + '|fixed',
        kind: 'fixed',
        prompt: '根据参考译文，写出原文名句：\n' + pair.translation,
        answer: pair.original,
        accept: [pair.original],
        normalize: 'zh',
        explain: '原句：' + pair.original + '\n译文：' + pair.translation,
        source: '参考译文 · ' + (pair.source || 'chinese-language-k12'),
        label: '译文写原句',
        subtype: 'translation_to_original'
      }, subjectId, unitId, title));
      out.push(attachQuestion({
        id: 'chn|' + item.id + '|t|' + idx + '|self',
        kind: 'self',
        prompt: '把下面的原文名句译成现代汉语：\n' + pair.original,
        answer: pair.translation,
        explain: '原文：' + pair.original + '\n参考译文：' + pair.translation,
        source: '参考译文 · ' + (pair.source || 'chinese-language-k12'),
        label: '原句译现代文',
        subtype: 'original_to_translation'
      }, subjectId, unitId, title));
    });
    (item.extraQuizzes || []).forEach(function (q, idx) {
      out.push(attachQuestion({
        id: 'chn|' + item.id + '|x|' + idx,
        kind: 'fixed',
        prompt: q.prompt,
        answer: q.answer,
        accept: q.accept || [q.answer],
        normalize: q.normalize || 'zh',
        explain: q.explain || '',
        source: q.source || '公开教辅理解性默写（重新组织）',
        label: '理解性默写',
        subtype: 'extra_blank',
        focusLevel: 'secondary'
      }, subjectId, unitId, title));
    });
    return out;
  }

  function wordMeanings(item) {
    return (item.translations || []).map(function (t) {
      return (t.type ? t.type + '. ' : '') + t.translation;
    }).join('；');
  }

  function generateEnglishWordQuestions(item, subjectId, unitId) {
    const w = item.word;
    const meanings = wordMeanings(item);
    // Vocabulary-book tests reuse the stable original unit reference, so future
    // due reviews still resolve even if the learner later removes this word.
    const questionUnitId = unitId === 'en-vocab-review' ? (englishWordUnitMap.get(String(w).toLowerCase()) || unitId) : unitId;
    return [
      attachQuestion({
        id: 'enw|' + w.toLowerCase() + '|en2cn',
        kind: 'self',
        prompt: '英译中：' + w,
        answer: meanings,
        explain: '单词：' + w + '\n释义：' + meanings,
        source: '高中英语拓展词库',
        label: '英译中',
        subtype: 'word_en2cn',
        tts: w,
        ttsText: w
      }, subjectId, questionUnitId, w),
      attachQuestion({
        id: 'enw|' + w.toLowerCase() + '|cn2en',
        kind: 'fixed',
        prompt: '根据中文释义，写出对应的英语单词：\n' + meanings,
        answer: w,
        accept: [w],
        normalize: 'en',
        explain: '单词：' + w + '\n释义：' + meanings,
        source: '高中英语拓展词库',
        label: '中译英',
        subtype: 'word_cn2en',
        tts: w,
        ttsText: w
      }, subjectId, questionUnitId, w),
      attachQuestion({
        id: 'enw|' + w.toLowerCase() + '|spell',
        kind: 'fixed',
        prompt: '听发音，写出你听到的单词。',
        answer: w,
        accept: [w],
        normalize: 'en',
        explain: '单词：' + w + '\n释义：' + meanings,
        source: '高中英语拓展词库',
        label: '听音拼写',
        subtype: 'word_spell',
        tts: w,
        ttsText: w
      }, subjectId, questionUnitId, w)
    ];
  }

  function getUnitQuestions(subjectId, unitId) {
    const k = unitKey(subjectId, unitId);
    if (unitQuestionCache.has(k)) return unitQuestionCache.get(k);
    const unit = getUnit(subjectId, unitId);
    const out = [];
    if (!unit) {
      unitQuestionCache.set(k, out);
      return out;
    }
    (unit.items || []).forEach(function (item) {
      const start = out.length;
      if (subjectId === 'chinese') {
        out.push.apply(out, generateChineseQuestions(item, subjectId, unitId));
      } else if (subjectId === 'english' && item.word) {
        out.push.apply(out, generateEnglishWordQuestions(item, subjectId, unitId));
      } else {
        (item.quizzes || []).forEach(function (q) {
          const qq = attachQuestion(q, subjectId, unitId, item.title || item.word || '');
          if (!qq.id) qq.id = 'q|' + subjectId + '|' + unitId + '|' + out.length;
          out.push(qq);
        });
      }
      (item.memoryCards || []).forEach(function (card) {
        const mq = generateMemoryQuestion(card, subjectId, unitId, item.title || item.word || card.topic);
        if (mq) { mq.itemId = item.id; out.push(mq); }
      });
      for (let i = start; i < out.length; i++) if (!out[i].itemId) out[i].itemId = item.id;
    });
    (unit.memoryCards || []).forEach(function (card) {
      const mq = generateMemoryQuestion(card, subjectId, unitId, card.topic);
      if (mq) out.push(mq);
    });
    unitQuestionCache.set(k, out);
    return out;
  }

  function resolveQuestionRef(ref) {
    if (!ref || !ref.subjectId || !ref.unitId || !ref.qid) return null;
    const qs = getUnitQuestions(ref.subjectId, ref.unitId);
    for (let i = 0; i < qs.length; i++) {
      if (qs[i].id === ref.qid) return qs[i];
    }
    return null;
  }

  function focusDefinition(subjectId) {
    const all = BANK.focus && BANK.focus.subjects;
    return all ? (all[subjectId] || null) : null;
  }

  function focusLevelLabel(level) {
    return level === 'primary' ? '主练' : '次练';
  }

  function focusItemLevel(subjectId, item, unitId) {
    const def = focusDefinition(subjectId);
    if (!def || !item) return '';
    if (subjectId === 'chinese') {
      if ((item.focusPrimary || []).length) return 'primary';
      if ((item.focusSecondary || []).length || (item.extraQuizzes || []).length) return 'secondary';
      return '';
    }
    if ((def.primary && (def.primary.units || []).indexOf(unitId) >= 0) || (def.primary && (def.primary.items || []).indexOf(item.id) >= 0)) return 'primary';
    if ((def.secondary && (def.secondary.units || []).indexOf(unitId) >= 0) || (def.secondary && (def.secondary.items || []).indexOf(item.id) >= 0)) return 'secondary';
    return '';
  }

  function focusBadgeHtml(level) {
    if (level === 'primary') return '<span class="badge badge-red">主练重点</span>';
    if (level === 'secondary') return '<span class="badge badge-gold">补充练习</span>';
    return '';
  }

  function collectFocusQuestions(subjectId, level) {
    const cacheKey = subjectId + '|' + level;
    if (focusQuestionCache.has(cacheKey)) return focusQuestionCache.get(cacheKey);
    const subject = getSubject(subjectId);
    const def = focusDefinition(subjectId);
    const out = [];
    if (!subject || !def) {
      focusQuestionCache.set(cacheKey, out);
      return out;
    }
    if (subjectId === 'chinese') {
      (subject.units || []).forEach(function (u) {
        if (u.scope !== 'gaokao') return;
        getUnitQuestions('chinese', u.id).forEach(function (q) {
          if (q.kind === 'fixed' && q.focusLevel === level) out.push(q);
        });
      });
    } else {
      const pick = def[level] || {};
      const unitSet = new Set(pick.units || []);
      const itemSet = new Set(pick.items || []);
      (subject.units || []).forEach(function (u) {
        if (!unitSet.has(u.id) && !itemSet.size) return;
        getUnitQuestions(subjectId, u.id).forEach(function (q) {
          if (unitSet.has(u.id) || itemSet.has(q.itemId)) out.push(q);
        });
      });
    }
    focusQuestionCache.set(cacheKey, out);
    return out;
  }

  function questionFromWrong(w) {
    return {
      id: w.qid,
      kind: w.kind || 'self',
      prompt: w.prompt || '',
      answer: w.answer || '',
      accept: Array.isArray(w.accept) ? w.accept.slice() : [],
      normalize: w.normalize || 'zh',
      explain: w.explain || w.explanation || '',
      source: w.source || '',
      label: w.label || '',
      subtype: w.subtype || '',
      focusLevel: w.focusLevel || '',
      examKind: w.examKind || '',
      memoryCardId: w.memoryCardId || '',
      tts: w.tts || null,
      ttsText: w.ttsText || '',
      subjectId: w.subjectId,
      unitId: w.unitId,
      subjectName: w.subjectName || subjectName(w.subjectId),
      unitName: w.unitName || '',
      itemTitle: w.itemTitle || '',
      examType: w.subjectId === 'english' ? 'en' : ''
    };
  }

  /* ---------------- Shell ---------------- */

  function renderShell() {
    const app = document.getElementById('app');
    const navLinks = [
      ['dashboard', '总览', '◈'],
      ['focus', '重点', '★'],
      ['vocabulary', '生词库', '文'],
      ['wrong', '错题本', '✕'],
      ['stats', '学习统计', '▥'],
      ['settings', '数据与设置', '⚙']
    ];
    let html = '<div class="app-shell">';
    html += '<div class="sidebar-scrim" id="sidebarScrim" data-action="close-sidebar"></div>';
    html += '<aside class="sidebar" id="sidebar">';
    html += '<a class="brand" href="#/dashboard" data-nav><div class="brand-mark"><img src="assets/gkbs-mark.svg" alt="" aria-hidden="true"></div><div><div class="brand-title">高考背记站</div><div class="brand-sub">陕西高考 · 版本 2.3.0</div></div></a>';
    html += '<div class="side-section-label">学习</div><nav class="nav">';
    navLinks.forEach(function (n, idx) {
      html += '<a class="nav-link" href="#/' + n[0] + '" data-nav data-route="' + n[0] + '"><span class="nav-icon">' + n[2] + '</span><span>' + n[1] + '</span>' +
        (n[0] === 'wrong' ? '<span class="nav-badge hidden" id="navWrongBadge">0</span>' : '') +
        (n[0] === 'vocabulary' ? '<span class="nav-badge hidden" id="navVocabularyBadge">0</span>' : '') + '</a>';
    });
    html += '</nav>';
    html += '<div class="side-section-label">四科背诵</div><div class="side-subjects">';
    SUBJECTS.forEach(function (s) {
      html += '<a class="side-subject" href="#/subject/' + encodeURIComponent(s.id) + '" data-nav data-route="subject:' + s.id + '">' +
        '<span class="subject-dot" style="--dot:' + esc(s.color) + '"></span><span class="side-subject-name">' + esc(s.name) + '</span>' +
        '<span class="side-subject-count">' + esc((s.units || []).length) + ' 单元</span></a>';
    });
    html += '</div>';
    html += '<div class="sidebar-spacer"></div>';
    html += '<div class="side-footer"><div class="save-pill"><span class="save-dot" id="saveDot"></span><span id="saveText">正在连接…</span></div>' +
      '<div class="side-tip"><b>先背，再测。</b><br>答错或答模糊的题会自动进入错题本，连续答对 2 次自动移出。</div></div>';
    html += '</aside>';
    html += '<div class="main-wrap"><header class="topbar"><div class="topbar-inner">' +
      '<button class="btn btn-icon btn-ghost menu-btn" data-action="open-sidebar" aria-label="打开导航">☰</button>' +
      '<div class="study-back-portal" id="studyBackPortal"></div>' +
      '<div class="topbar-title-wrap"><div class="topbar-kicker" id="topbarKicker">陕西新高考</div><div class="topbar-title" id="topbarTitle">总览</div></div>' +
      '<div class="topbar-right"><span class="streak-pill" id="topbarStreak"><span class="flame">✦</span><span>连续学习 0 天</span></span><div class="avatar" title="本地学习档案">学</div></div>' +
      '</div></header><main class="view" id="view"></main></div>';
    html += '</div>';
    app.innerHTML = html;
    refreshMeta();
    setSaveStatus(storageMode === 'server' ? 'saved' : 'local');
  }

  function refreshMeta() {
    const streakEl = document.getElementById('topbarStreak');
    if (streakEl) {
      const st = computeStreak();
      streakEl.innerHTML = '<span class="flame">✦</span><span>' + (st ? '连续学习 ' + st + ' 天' : '今天开始学习') + '</span>';
    }
    const badge = document.getElementById('navWrongBadge');
    if (badge) {
      const n = activeWrongCount();
      badge.textContent = String(n);
      badge.classList.toggle('hidden', n === 0);
    }
    const vocabularyBadge = document.getElementById('navVocabularyBadge');
    if (vocabularyBadge) {
      const n = Object.keys(state.vocabulary || {}).length;
      vocabularyBadge.textContent = String(n);
      vocabularyBadge.classList.toggle('hidden', n === 0);
    }
    updateActiveNav();
  }

  function updateActiveNav() {
    const active = currentRouteName === 'dashboard' ? 'dashboard' :
      currentRouteName === 'focus' ? 'focus' :
      currentRouteName === 'vocabulary' ? 'vocabulary' :
      currentRouteName === 'wrong' ? 'wrong' :
      currentRouteName === 'stats' ? 'stats' :
      currentRouteName === 'settings' ? 'settings' :
      (currentRouteName === 'subject' || currentRouteName === 'study' || currentRouteName === 'quiz') ? 'subject:' + (currentSubjectId || '') : '';
    $$('.nav-link, .side-subject').forEach(function (el) {
      el.classList.toggle('active', el.getAttribute('data-route') === active);
    });
  }

  function setTopbar(kicker, title) {
    const k = document.getElementById('topbarKicker');
    const t = document.getElementById('topbarTitle');
    if (k) k.textContent = kicker || '陕西新高考';
    if (t) t.textContent = title || '总览';
  }

  function setView(html) {
    const view = document.getElementById('view');
    if (view) view.innerHTML = html;
  }

  function openSidebar() {
    const sb = document.getElementById('sidebar');
    const sc = document.getElementById('sidebarScrim');
    if (sb) sb.classList.add('open');
    if (sc) sc.classList.add('show');
  }

  function closeSidebar() {
    const sb = document.getElementById('sidebar');
    const sc = document.getElementById('sidebarScrim');
    if (sb) sb.classList.remove('open');
    if (sc) sc.classList.remove('show');
  }

  /* ---------------- Router ---------------- */

  function parseRoute() {
    const raw = (window.location.hash || '').replace(/^#\/?/, '');
    const parts = raw.split('/').filter(Boolean).map(function (p) {
      try { return decodeURIComponent(p); } catch (e) { return p; }
    });
    if (!parts.length) return { name: 'dashboard' };
    const name = parts[0];
    if (name === 'subject') return { name: 'subject', subjectId: parts[1] || '' };
    if (name === 'study') return { name: 'study', subjectId: parts[1] || '', unitId: parts[2] || '' };
    if (name === 'quiz') return { name: 'quiz' };
    if (name === 'wrong' || name === 'stats' || name === 'settings' || name === 'dashboard' || name === 'focus' || name === 'vocabulary') return { name: name };
    return { name: 'notfound' };
  }

  function navigate(hash, force) {
    if (window.location.hash === hash) {
      if (force) onRoute();
      return;
    }
    window.location.hash = hash;
  }

  function onRoute() {
    const route = parseRoute();
    const backPortal = document.getElementById('studyBackPortal');
    if (backPortal && route.name !== 'study') backPortal.innerHTML = '';
    const token = ++routeSeq;
    const prevName = currentRouteName;
    closeSidebar();
    if (modalState && modalState.type !== 'onboard') closeModal(true);

    if (prevName === 'study' && (route.name !== 'study' || !studySession || route.subjectId !== studySession.subjectId || route.unitId !== studySession.unitId)) {
      recordStudyTime();
      studySession = null;
    }
    if (prevName === 'quiz' && route.name !== 'quiz') {
      quizSession = null;
    }
    if (studyTick) {
      window.clearInterval(studyTick);
      studyTick = null;
    }

    currentRouteName = route.name;
    document.body.classList.toggle('study-page', route.name === 'study');
    currentSubjectId = route.subjectId || (route.name === 'quiz' && quizSession ? quizSession.subjectId : null);

    if (route.name === 'quiz') {
      if (!quizSession) {
        window.location.hash = '#/dashboard';
        return;
      }
      setTopbar('检测 · 听写检查', '学习检测');
      renderQuiz();
    } else if (route.name === 'dashboard') {
      setTopbar('陕西新高考', '总览');
      renderDashboard();
    } else if (route.name === 'subject') {
      const subj = getSubject(route.subjectId);
      if (!subj) {
        renderNotFound('没有找到这个科目');
      } else {
        setTopbar('四科背诵', subj.name);
        renderSubject(route.subjectId);
      }
    } else if (route.name === 'study') {
      const subj = getSubject(route.subjectId);
      const unit = getUnit(route.subjectId, route.unitId);
      if (!subj || !unit) {
        renderNotFound('没有找到这个背诵单元');
      } else {
        setTopbar('先背诵 · 再检查', unit.name);
        renderStudy(route.subjectId, route.unitId);
      }
    } else if (route.name === 'focus') {
      setTopbar('主动回忆', '重点背记');
      renderFocus();
    } else if (route.name === 'vocabulary') {
      setTopbar('英语词汇复习', '生词库');
      renderVocabularyBook();
    } else if (route.name === 'wrong') {
      setTopbar('错题闭环', '错题本');
      renderWrongBook();
    } else if (route.name === 'stats') {
      setTopbar('学习轨迹', '学习统计');
      renderStats();
    } else if (route.name === 'settings') {
      setTopbar('本地优先', '数据与设置');
      renderSettings();
    } else {
      renderNotFound('页面不存在');
    }

    updateActiveNav();
    refreshMeta();
    if (token !== routeSeq) return;
    window.scrollTo(0, 0);
    if (!state.settings.onboarded && !onboardShownThisLoad && route.name !== 'quiz') {
      onboardShownThisLoad = true;
      showOnboarding();
    }
  }

  function renderNotFound(msg) {
    setTopbar('404', '没有找到');
    setView('<div class="empty-state" style="margin-top:60px"><div class="empty-icon">✧</div><b>' + esc(msg || '页面不存在') + '</b><p>可能是链接写错了，回到总览重新选择吧。</p><a class="btn btn-primary" href="#/dashboard" data-nav>回到总览</a></div>');
  }

  /* ---------------- Progress calculations ---------------- */

  function ensureDay(key) {
    if (!state.daily[key]) {
      state.daily[key] = { attempts: 0, correct: 0, wrong: 0, fuzzy: 0, studySeconds: 0, bySubject: {} };
    }
    const d = state.daily[key];
    d.attempts = Number(d.attempts) || 0;
    d.correct = Number(d.correct) || 0;
    d.wrong = Number(d.wrong) || 0;
    d.fuzzy = Number(d.fuzzy) || 0;
    d.studySeconds = Number(d.studySeconds) || 0;
    if (!d.bySubject || typeof d.bySubject !== 'object') d.bySubject = {};
    return d;
  }

  function todayStats() {
    const key = todayKey();
    const existing = state.daily[key];
    if (existing) return {
      attempts: Number(existing.attempts) || 0,
      correct: Number(existing.correct) || 0,
      wrong: Number(existing.wrong) || 0,
      fuzzy: Number(existing.fuzzy) || 0,
      studySeconds: Number(existing.studySeconds) || 0,
      bySubject: existing.bySubject && typeof existing.bySubject === 'object' ? existing.bySubject : {}
    };
    return { attempts: 0, correct: 0, wrong: 0, fuzzy: 0, studySeconds: 0, bySubject: {} };
  }

  function computeStreak() {
    const now = new Date();
    let d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let key = dateKey(d);
    if (!state.daily[key] || !state.daily[key].attempts) {
      d.setDate(d.getDate() - 1);
      key = dateKey(d);
    }
    let streak = 0;
    while (state.daily[key] && state.daily[key].attempts > 0) {
      streak++;
      d.setDate(d.getDate() - 1);
      key = dateKey(d);
    }
    return streak;
  }

  function totalProgress() {
    let attempts = 0, correct = 0;
    Object.keys(state.questions).forEach(function (qid) {
      const q = state.questions[qid];
      attempts += Number(q.attempts) || 0;
      correct += Number(q.correct) || 0;
    });
    return { attempts: attempts, correct: correct, accuracy: percent(correct, attempts) };
  }

  function activeWrongCount() {
    return Object.keys(state.wrong).reduce(function (n, qid) {
      return n + (state.wrong[qid] && !state.wrong[qid].mastered ? 1 : 0);
    }, 0);
  }

  function masteredWrongCount() {
    return Object.keys(state.wrong).reduce(function (n, qid) {
      return n + (state.wrong[qid] && state.wrong[qid].mastered ? 1 : 0);
    }, 0);
  }

  function dueEntries() {
    const today = todayKey();
    const out = [];
    Object.keys(state.questions).forEach(function (qid) {
      const q = state.questions[qid];
      if (!q.lastResult || !q.due) return;
      if (q.due <= today) {
        const ref = Object.assign({ qid: qid }, q);
        const saved = state.wrong[qid];
        if (resolveQuestionRef(ref) || (saved && saved.prompt && saved.answer)) out.push(ref);
      }
    });
    out.sort(function (a, b) {
      if (a.due !== b.due) return a.due < b.due ? -1 : 1;
      return String(a.lastAt || '').localeCompare(String(b.lastAt || ''));
    });
    return out;
  }

  function subjectProgress(subjectId) {
    const subject = getSubject(subjectId);
    let totalItems = 0, studiedUnits = 0, attempts = 0, correct = 0, attemptedQuestions = 0, masteredQuestions = 0, wrongActive = 0;
    (subject.units || []).forEach(function (u) {
      totalItems += (u.items || []).length;
      if (state.studied[unitKey(subjectId, u.id)]) studiedUnits++;
    });
    Object.keys(state.questions).forEach(function (qid) {
      const q = state.questions[qid];
      if (q.subjectId !== subjectId) return;
      attempts += Number(q.attempts) || 0;
      correct += Number(q.correct) || 0;
      attemptedQuestions++;
      if ((Number(q.box) || 0) >= 4) masteredQuestions++;
    });
    Object.keys(state.wrong).forEach(function (qid) {
      const w = state.wrong[qid];
      if (w && w.subjectId === subjectId && !w.mastered) wrongActive++;
    });
    return {
      subject: subject,
      totalUnits: (subject.units || []).length,
      totalItems: totalItems,
      totalQuestions: subjectQuestionCount(subjectId),
      studiedUnits: studiedUnits,
      attempts: attempts,
      correct: correct,
      accuracy: percent(correct, attempts),
      attemptedQuestions: attemptedQuestions,
      masteredQuestions: masteredQuestions,
      wrongActive: wrongActive
    };
  }

  function buildUnitAttemptedMap() {
    const map = {};
    Object.keys(state.questions).forEach(function (qid) {
      const q = state.questions[qid];
      const unitIds = [q.unitId];
      if (q.subjectId === 'english') {
        const word = String(qid || '').split('|')[1] || '';
        const alphaId = q.alphaUnitId || englishWordUnitMap.get(word.toLowerCase());
        const frequencyId = q.frequencyUnitId || englishFrequencyUnitMap.get(word.toLowerCase());
        if (alphaId) unitIds.push(alphaId);
        if (frequencyId) unitIds.push(frequencyId);
      }
      Array.from(new Set(unitIds.filter(Boolean))).forEach(function (uid) {
        const k = unitKey(q.subjectId, uid);
        if (!map[k]) map[k] = { attempted: 0, attempts: 0, correct: 0 };
        map[k].attempted++;
        map[k].attempts += Number(q.attempts) || 0;
        map[k].correct += Number(q.correct) || 0;
      });
    });
    return map;
  }

  function subjectMetaLine(subject) {
    if (subject.id === 'chinese') {
      return '优先背记 ' + (subject.meta.gaokaoCount || 60) + ' 篇';
    }
    if (subject.id === 'english') {
      return (subject.meta.wordCount || 0) + ' 词条 · ' + (subject.meta.extraUnitCount || 0) + ' 专项';
    }
    if (subject.id === 'chemistry') {
      return '短空 ' + (subject.meta.shortBlanks || 0) + ' · 方程式 ' + (subject.meta.equations || 0);
    }
    if (subject.id === 'biology') {
      return '短空 ' + (subject.meta.shortBlanks || 0);
    }
    return (subject.meta.totalUnits || (subject.units || []).length) + ' 个单元 · ' + (subject.meta.questions || 0) + ' 道检测';
  }

  function globalStats() {
    let total = totalProgress();
    let studySeconds = Number(state.totalStudySeconds) || 0;
    return {
      attempts: total.attempts,
      correct: total.correct,
      accuracy: total.accuracy,
      studySeconds: studySeconds,
      activeWrong: activeWrongCount(),
      masteredWrong: masteredWrongCount(),
      streak: computeStreak(),
      sessions: state.sessions.length
    };
  }

  /* ---------------- Onboarding ---------------- */

  function showOnboarding() {
    const isServer = storageMode === 'server';
    setModal(
      '<div class="modal-backdrop">' +
      '<div class="modal onboard-modal" role="dialog" aria-modal="true">' +
      '<div class="onboard-hero"><div class="onboard-mark"><img src="assets/gkbs-mark.svg" alt="" aria-hidden="true"></div><div class="onboard-title">先回忆，再检查，间隔后再巩固</div>' +
      '<div class="onboard-sub">陕西新高考 · 语文、英语、化学、生物四科放在一个本地站点里。<br>每次先看背诵内容，背完再进入听写式检测。</div></div>' +
      '<div class="modal-body"><div class="onboard-steps">' +
      '<div class="onboard-step"><b>01 · 先背后测</b><span>单元内容与重点卡直接展示；想自测时再开“遮挡回忆”，先回答再核对。</span></div>' +
      '<div class="onboard-step"><b>02 · 测一下</b><span>短空、语境卡和输入检测分开。错了先看“为什么”，不要只记答案。</span></div>' +
      '<div class="onboard-step"><b>03 · 间隔重测</b><span>到期题和错题先回忆，再展开看反馈。隔开一段时间用新提示再试。</span></div>' +
      '</div>' +
      '<div class="setup-summary"><b>' + (isServer ? '进度文件：' : '当前模式：') + '</b>' + (isServer ? 'D:\\gkbs\\data\\progress.json（自动保存，不上传网络）' : (isHostedWebMode() ? '网页模式：浏览器本地存储，不上传也不跨设备同步' : '浏览器本地缓存（未连接本地服务，请用Windows启动脚本打开）')) + '</div>' +
      '</div>' +
      '<div class="onboard-foot"><button class="btn btn-primary btn-lg" data-action="onboard-done">开始使用</button><div class="onboard-local">本地运行 · 不上传数据 · 建议每天 20 题</div></div>' +
      '</div></div>', 'onboard');
  }

  /* ---------------- Dashboard ---------------- */

  function ringSvg(pct, big, small, label) {
    const r = 48;
    const c = 2 * Math.PI * r;
    const offset = c * (1 - Math.max(0, Math.min(1, pct / 100)));
    return '<div class="daily-ring"><svg class="ring-svg" viewBox="0 0 120 120" aria-hidden="true">' +
      '<defs><linearGradient id="ringGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f1d59d"/><stop offset="1" stop-color="#bf9448"/></linearGradient></defs>' +
      '<circle class="ring-bg" cx="60" cy="60" r="' + r + '"></circle>' +
      '<circle class="ring-fg" cx="60" cy="60" r="' + r + '" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + offset.toFixed(1) + '"></circle></svg>' +
      '<div class="ring-center"><div class="ring-num">' + big + '</div><div class="ring-label">' + esc(label || '') + '</div></div></div>';
  }

  function renderDashboard() {
    const today = todayStats();
    const goal = Number(state.settings.dailyGoal) || 20;
    const due = dueEntries();
    const dueCount = due.length;
    const activeWrong = activeWrongCount();
    const target = gaokaoInfo();
    const todayAcc = percent(today.correct, today.attempts);
    const pct = percent(today.attempts, goal);
    const last = state.lastStudy;
    let lastUnit = null;
    if (last && getSubject(last.subjectId) && getUnit(last.subjectId, last.unitId)) lastUnit = getUnit(last.subjectId, last.unitId);
    const continueAction = lastUnit ?
      '<a class="btn btn-soft btn-lg" href="#/study/' + encodeURIComponent(last.subjectId) + '/' + encodeURIComponent(last.unitId) + '" data-nav>继续背：' + esc(lastUnit.name) + '</a>' :
      '<button class="btn btn-soft btn-lg" data-action="jump-subjects">选择新单元</button>';
    const primary = dueCount ?
      '<button class="btn btn-gold btn-lg" data-action="start-due">先做 ' + dueCount + ' 道到期回忆</button>' :
      (lastUnit ? '<a class="btn btn-gold btn-lg" href="#/study/' + encodeURIComponent(last.subjectId) + '/' + encodeURIComponent(last.unitId) + '" data-nav>继续背诵：' + esc(lastUnit.name) + '</a>' : '<button class="btn btn-gold btn-lg" data-action="jump-subjects">选一科开始背诵</button>');
    const secondary = dueCount ? continueAction : '<a class="btn btn-soft btn-lg" href="#/focus" data-nav>打开重点背记卡</a>';

    let subjectCards = '';
    SUBJECTS.forEach(function (s) {
      const sp = subjectProgress(s.id);
      const uPct = percent(sp.studiedUnits, sp.totalUnits);
      const qPct = percent(sp.attemptedQuestions, sp.totalQuestions);
      const blendPct = Math.round((uPct + qPct) / 2);
      subjectCards += '<a class="subject-card" href="#/subject/' + encodeURIComponent(s.id) + '" data-nav style="--accent:' + esc(s.color) + ';--soft:' + esc(s.soft) + '">' +
        '<div class="subject-card-top"><div class="subject-icon">' + esc(s.short) + '</div><div class="subject-arrow">→</div></div>' +
        '<div><div class="subject-name">' + esc(s.name) + '</div><div class="subject-tagline">' + esc(s.tagline) + '</div></div>' +
        '<div class="subject-numbers"><div class="mini-stat"><b>' + sp.totalUnits + '</b><span>个学习单元</span></div><div class="mini-stat"><b>' + sp.totalQuestions + '</b><span>道可检测题</span></div></div>' +
        '<div class="subject-progress"><div class="progress-line"><span>已背 ' + sp.studiedUnits + ' / ' + sp.totalUnits + ' 单元</span><span>已练 ' + sp.attemptedQuestions + ' / ' + sp.totalQuestions + ' 题</span></div><div class="progress"><div class="progress-bar" style="width:' + blendPct + '%"></div></div></div>' +
        '<div class="subject-foot"><span class="btn btn-soft btn-sm">进入科目</span><small>' + esc(subjectMetaLine(s)) + '</small></div>' +
        '</a>';
    });

    let recentHtml = '';
    const sessions = (state.sessions || []).slice(0, 5);
    if (!sessions.length) {
      recentHtml = '<div class="empty-state" style="padding:26px 16px"><div class="empty-icon">◌</div><b>还没有检测记录</b><p>背完一个单元后点击“我背完了”，完成第一组检测，这里就会出现记录。</p></div>';
    } else {
      recentHtml = '<div class="recent-list">';
      sessions.forEach(function (ss) {
        const subj = getSubject(ss.subjectId);
        const acc = percent(ss.correct, ss.total);
        const tone = acc >= 85 ? 'good' : acc >= 60 ? 'mid' : 'bad';
        recentHtml += '<div class="recent-item"><span class="recent-dot" style="--accent:' + esc(subj ? subj.color : '#c7a15a') + '"></span>' +
          '<div class="recent-main"><div class="recent-title">' + esc(ss.subjectName || (subj ? subj.name : '')) + ' · ' + esc(ss.unitName || '') + '</div><div class="recent-meta">' + esc(formatDateTime(ss.date)) + ' · ' + esc(modeLabel(ss.mode)) + ' · 用时 ' + esc(formatTime(ss.seconds)) + '</div></div>' +
          '<div class="recent-score ' + tone + '">' + ss.correct + ' / ' + ss.total + ' · ' + acc + '%</div></div>';
      });
      recentHtml += '</div>';
    }

    let weakHtml = '';
    const weakMap = {};
    Object.keys(state.wrong).forEach(function (qid) {
      const w = state.wrong[qid];
      if (!w || w.mastered) return;
      const k = (w.subjectId || '') + '|' + (w.unitId || '');
      if (!weakMap[k]) weakMap[k] = { count: 0, subjectId: w.subjectId, unitId: w.unitId, unitName: w.unitName || '未命名单元', subjectName: w.subjectName || subjectName(w.subjectId) };
      weakMap[k].count++;
    });
    const weak = Object.keys(weakMap).map(function (k) { return weakMap[k]; }).sort(function (a, b) { return b.count - a.count; }).slice(0, 4);
    if (!weak.length) {
      weakHtml = '<div class="empty-state" style="padding:24px 16px"><div class="empty-icon">✓</div><b>错题本目前是空的</b><p>保持先背再测的节奏。出现错题或“模糊”后，这里会显示最需要回炉的单元。</p></div>';
    } else {
      weakHtml = '<div class="weak-list">' + weak.map(function (w) {
        return '<div class="weak-item"><div class="weak-main"><div class="weak-name">' + esc(w.subjectName) + ' · ' + esc(w.unitName) + '</div><div class="weak-meta">错题 / 模糊题</div></div><div class="weak-count">' + w.count + '<small> 题</small></div></div>';
      }).join('') + '</div>';
    }

    let examCardHtml = '';
    const ri = BANK.regionInfo;
    if (ri) {
      const sourceLabels = ['教材选用', '新课程实施', '3+1+2 方案', '选考卷结构'];
      const sourceLinks = (ri.sources || []).map(function (s, i) {
        return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(sourceLabels[i] || '官方文件') + '</a>';
      }).join('');
      examCardHtml =
        '<details class="exam-card exam-details"><summary><span><b>陕西考情与教材</b><small>教材版本、选考范围和课标说明</small></span><span class="exam-summary-meta">' + esc(ri.examMode || '') + ' <i>展开</i></span></summary>' +
        '<div class="exam-details-body"><div class="exam-textbooks">' +
        (ri.textbooks || []).map(function (t) {
          return '<div class="exam-book"><b>' + esc(t.subject) + '</b><span>' + esc(t.version) + '</span><small>' + esc(t.note || '') + '</small></div>';
        }).join('') +
        '</div>' +
        '<div class="exam-note"><b>语文：</b>' + esc(ri.chineseExamScope || '优先背记组') + '。' + esc(ri.chineseScopeNote || '') + '<br><b>选考：</b>' + esc(ri.electiveExam || '') + '</div>' +
        '<div class="exam-links"><span>官方依据：</span>' + sourceLinks + '</div></div>' +
        '</details>';
    }

    const html =
      '<div class="hero">' +
      '<div class="hero-copy"><div class="hero-eyebrow">' + esc(todayLabel()) + ' · 距 ' + target.year + ' 年高考 ' + target.days + ' 天</div>' +
      '<div class="hero-title">' + esc(greetWord()) + '，今天也<em>背一点</em>。</div>' +
      '<div class="hero-desc">今天建议：先回忆到期内容 → 背一个新单元 → 做一组重点背记卡 → 回看错因。每个单元先学后测，所有进度只保存在本机。</div>' +
      '<div class="hero-actions">' + primary + secondary + (dueCount ? '<a class="btn btn-ghost btn-lg" href="#/focus" data-nav>重点背记卡</a>' : '') + '<a class="btn btn-ghost btn-lg" href="#/wrong" data-nav>错题本 · ' + activeWrong + '</a></div></div>' +
      '<div class="hero-side">' + ringSvg(pct, today.attempts + '<small> / ' + goal + ' 题</small>', '今日目标') +
      '<div class="hero-stats"><div class="hero-stat"><b>' + todayAcc + '%</b><span>今日正确率</span></div><div class="hero-stat"><b>' + dueCount + ' 题</b><span>到期复习</span></div><div class="hero-stat"><b>' + activeWrong + ' 题</b><span>错题待攻克</span></div></div></div>' +
      '</div>' +

      '<div class="section-head" id="subjects"><div class="section-title">今天背哪一科？<span class="section-sub">四科独立进度，按单元推进</span></div><a class="see-all" href="#/stats" data-nav>查看学习统计 →</a></div>' +
      '<div class="subject-grid">' + subjectCards + '</div>' +
      '<div class="section-head"><div class="section-title">最近检测<span class="section-sub">最近几次背记反馈与复习</span></div><a class="see-all" href="#/stats" data-nav>查看学习轨迹 →</a></div>' +
      '<div class="dash-grid"><div class="card card-pad">' + recentHtml + '</div><div class="card card-pad"><div class="section-head" style="margin:0 0 12px"><div class="section-title" style="font-size:17px">最需要回炉</div></div>' + weakHtml +
      '<div style="margin-top:14px"><a class="btn btn-soft btn-sm" href="#/wrong" data-nav>打开错题本</a></div></div></div>' + examCardHtml;
    setView(html);
  }

  function startFocusQuiz(subjectId, level) {
    const all = collectFocusQuestions(subjectId, level);
    if (!all.length) {
      toast('这组重点暂时没有可用题目。', 'warn');
      return;
    }
    const subject = getSubject(subjectId);
    // Recover weak and due items first, then new material, then least recently practised.
    const selected = shuffle(all).sort(function (a, b) {
      function rank(q) {
        const p = state.questions[q.id];
        const wrong = state.wrong[q.id];
        if (wrong && !wrong.mastered) return 0;
        if (p && p.due && p.due <= todayKey()) return 1;
        if (!p || !p.attempts) return 2;
        return 3;
      }
      return rank(a) - rank(b) || String((state.questions[a.id] || {}).lastAt || '').localeCompare(String((state.questions[b.id] || {}).lastAt || ''));
    }).slice(0, 20).map(cloneQuestion);
    if (all.length > 20) toast('这一组共 ' + all.length + ' 道，本次先抽取 20 道；可重复练完。', 'info', 5000);
    startQuiz(selected, {
      subjectId: subjectId,
      subjectName: subject ? subject.name : subjectId,
      subjectColor: subject ? subject.color : '#c7a15a',
      unitId: null,
      unitName: '重点专练 · ' + focusLevelLabel(level),
      mode: 'focus',
      source: 'focus'
    });
  }

  function renderFocus() {
    const all = BANK.focus || {};
    const defs = all.subjects || {};
    let totalPrimary = 0;
    let totalSecondary = 0;
    let cards = '';
    SUBJECTS.forEach(function (s) {
      const def = defs[s.id];
      if (!def) return;
      const primary = collectFocusQuestions(s.id, 'primary').length;
      const secondary = collectFocusQuestions(s.id, 'secondary').length;
      totalPrimary += primary;
      totalSecondary += secondary;
      const note = (def.notes || [])[0] || '';
      cards += '<div class="focus-card" style="--accent:' + esc(s.color) + ';--soft:' + esc(s.soft) + '">' +
        '<div class="focus-card-head"><div class="focus-icon">' + esc(s.short) + '</div><div><div class="focus-name">' + esc(def.title || s.name + ' · 重点背记') + '</div><div class="focus-tagline">' + esc(def.tagline || '') + '</div></div></div>' +
        '<div class="focus-levels">' +
        '<div class="focus-level primary"><div class="focus-level-top"><span class="focus-level-tag">主</span><span>' + esc(def.primaryLabel || '主练') + '</span></div><div class="focus-level-desc">' + esc(def.primaryDesc || '') + '</div><div class="focus-level-foot"><b>' + primary + '</b><span>道</span><button class="btn btn-primary btn-sm" data-action="start-focus" data-subject="' + esc(s.id) + '" data-level="primary">开始主练</button></div></div>' +
        '<div class="focus-level secondary"><div class="focus-level-top"><span class="focus-level-tag">次</span><span>' + esc(def.secondaryLabel || '次重点') + '</span></div><div class="focus-level-desc">' + esc(def.secondaryDesc || '') + '</div><div class="focus-level-foot"><b>' + secondary + '</b><span>道</span><button class="btn btn-soft btn-sm" data-action="start-focus" data-subject="' + esc(s.id) + '" data-level="secondary">开始拓展</button></div></div>' +
        '</div>' +
        (note ? '<div class="focus-card-note">' + esc(note) + '</div>' : '') +
        '</div>';
    });

    const zh = defs.chinese || {};
    const recentEntries = (zh.recentExam || []).slice().sort(function (a, b) {
      const localA = (a.paper || '').indexOf('陕西使用') >= 0 ? 0 : 1;
      const localB = (b.paper || '').indexOf('陕西使用') >= 0 ? 0 : 1;
      if (localA !== localB) return localA - localB;
      return String(b.year || '').localeCompare(String(a.year || ''));
    });
    const recent = recentEntries.map(function (r) {
      const examKind = r.examKind || '题目例句';
      return '<div class="focus-exam-item"><span class="focus-exam-tag">' + esc(r.year + ' · ' + r.paper) + '</span><div class="focus-exam-main"><div><b>' + esc(r.title) + ' <i class="exam-kind ' + (examKind === '开放题参考示例' ? 'open' : '') + '">' + esc(examKind) + '</i></b><span>' + esc(r.display || r.line || '') + '</span></div>' + ((r.errorChars || []).length ? '<small>易错字：' + esc(r.errorChars.join('、')) + '</small>' : '') + '</div></div>';
    }).join('');

    const sourceLinks = (all.sources || []).map(function (s) {
      return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + '</a>';
    }).join('');
    const notes = (zh.notes || []).map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('');

    const html = '<div class="focus-page">' +
      '<div class="focus-hero"><div class="focus-hero-kicker">RECALL · REVIEW</div><div class="focus-hero-title">今天的重点背记</div>' +
      '<div class="focus-hero-desc">按复习路径走：先用背记卡遮住答案主动回忆，再做短测；答错后看辨析，隔一段时间再试。主/次表示学习顺序，不代表官方考频或押题。每轮最多 20 题。</div>' +
      '<div class="focus-hero-stats"><span><b>' + totalPrimary + '</b> 主练题</span><span><b>' + totalSecondary + '</b> 拓展题</span><span>先回忆 → 看反馈 → 间隔再测</span></div></div>' +
      '<div class="section-head" style="margin:19px 0 10px"><div class="section-title" style="font-size:18px">从一组开始<span class="section-sub">错题与到期题优先，其次未练题</span></div></div>' +
      '<div class="focus-grid">' + cards + '</div>' +
      (notes ? '<details class="focus-note"><summary>怎么理解这组内容与优先级？</summary><ul>' + notes + '</ul></details>' : '') +
      (recent ? '<details class="focus-reference card card-pad"><summary><span>查看近年题目与开放作答示例</span><span class="badge badge-gold">示例非预测</span></summary><div class="focus-exam-grid">' + recent + '</div></details>' : '') +
      '<div class="focus-source card card-pad"><div class="section-head" style="margin:0 0 8px"><div class="section-title" style="font-size:16px">资料与边界</div><span class="badge badge-soft">可核查来源</span></div><div class="focus-source-links">' + sourceLinks + '</div><div class="focus-source-note">内容用于背记与辨析练习；主次不是官方预测。语文开放题示例不等于唯一答案。短卡来源、适用范围与答案辨析可在背诵单元展开查看。</div></div>' +
      '</div>';
    setView(html);
  }

  function modeLabel(mode) {
    if (mode === 'focus') return '重点背记卡';
    if (mode === 'blank') return '短空检测';
    if (mode === 'equation') return '方程式默写';
    if (mode === 'fixed') return '输入检测';
    if (mode === 'self') return '自评模式';
    if (mode === 'listen') return '听音拼写';
    if (mode === 'due') return '到期复习';
    if (mode === 'wrong') return '错题重做';
    if (mode === 'retry') return '错题重练';
    return '混合检测';
  }

  /* ---------------- Subject page ---------------- */

  function groupList(subject) {
    const groups = [];
    const seen = new Set();
    (subject.units || []).forEach(function (u) {
      if (!seen.has(u.group)) { seen.add(u.group); groups.push(u.group); }
    });
    return groups;
  }

  function defaultSubjectGroup(subjectId) {
    return subjectId === 'chinese' ? 'gaokao' : 'all';
  }

  function filteredUnits(subjectId) {
    const subject = getSubject(subjectId);
    const group = uiState.subjectGroup[subjectId] || defaultSubjectGroup(subjectId);
    const query = (uiState.subjectSearch[subjectId] || '').trim().toLowerCase();
    const frequencyView = subjectId === 'english' && /^ngsl-(core|common|extended|outside)$/.test(group);
    const sourceUnits = frequencyView ? (subject.frequencyUnits || []) : (subject.units || []);
    return sourceUnits.filter(function (u) {
      if (group === 'gaokao') {
        if (u.scope !== 'gaokao') return false;
      } else if (group !== 'all' && u.group !== group) {
        return false;
      }
      if (!query) return true;
      if ((u.name + ' ' + (u.subtitle || '') + ' ' + (u.desc || '') + ' ' + (u.preview || '') + ' ' + (u.group || '')).toLowerCase().indexOf(query) >= 0) return true;
      return (u.items || []).some(function (it) {
        return ((it.title || '') + ' ' + (it.word || '') + ' ' + (it.tags || []).join(' ')).toLowerCase().indexOf(query) >= 0;
      });
    }).sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
  }

  function renderSubject(subjectId) {
    const subject = getSubject(subjectId);
    if (!subject) return renderNotFound('没有找到这个科目');
    const units = filteredUnits(subjectId);
    const total = (subject.units || []).length;
    const limitKey = subjectId;
    const limit = uiState.subjectLimit[limitKey] || 24;
    const shown = units.slice(0, limit);
    const group = uiState.subjectGroup[subjectId] || defaultSubjectGroup(subjectId);
    const query = uiState.subjectSearch[subjectId] || '';
    const sp = subjectProgress(subjectId);
    const attemptsMap = buildUnitAttemptedMap();
    const groups = groupList(subject);
    const groupCounts = {};
    (subject.units || []).forEach(function (u) { groupCounts[u.group] = (groupCounts[u.group] || 0) + 1; });
    const gaokaoCount = subject.meta.gaokaoCount || (subject.units || []).filter(function (u) { return u.scope === 'gaokao'; }).length;

    let chips = '';
    if (subjectId === 'chinese') {
      chips += '<button class="chip ' + (group === 'gaokao' ? 'active' : '') + '" data-action="subject-group" data-subject="' + esc(subjectId) + '" data-group="gaokao">优先背记 <span class="chip-count">' + gaokaoCount + '</span></button>';
    } else {
      chips += '<button class="chip ' + (group === 'all' ? 'active' : '') + '" data-action="subject-group" data-subject="' + esc(subjectId) + '" data-group="all">全部 <span class="chip-count">' + total + '</span></button>';
    }
    groups.forEach(function (g) {
      chips += '<button class="chip ' + (group === g ? 'active' : '') + '" data-action="subject-group" data-subject="' + esc(subjectId) + '" data-group="' + esc(g) + '">' + esc(g) + ' <span class="chip-count">' + (groupCounts[g] || 0) + '</span></button>';
    });
    if (subjectId === 'chinese') {
      chips += '<button class="chip ' + (group === 'all' ? 'active' : '') + '" data-action="subject-group" data-subject="' + esc(subjectId) + '" data-group="all">全部 <span class="chip-count">' + total + '</span></button>';
    }
    const frequencyBandDefs = [
      { id: 'ngsl-core', label: '核心常用', range: '1–1000' },
      { id: 'ngsl-common', label: '常用', range: '1001–2000' },
      { id: 'ngsl-extended', label: '进阶常用', range: '2001–2809' },
      { id: 'ngsl-outside', label: '词库补充', range: 'NGSL外' }
    ];
    const frequencyFilter = subjectId === 'english' ? '<div class="frequency-filter"><div class="frequency-filter-title">按常用度分组 <span>NGSL 1.2 · 一般英语词频参考</span></div><div class="chip-row frequency-chip-row">' + frequencyBandDefs.map(function (def) {
      const n = Number((subject.frequencyCounts || {})[def.id]) || 0;
      return '<button class="chip frequency-chip ' + (group === def.id ? 'active' : '') + '" data-action="subject-group" data-subject="english" data-group="' + def.id + '">' + def.label + ' <span class="frequency-range">' + def.range + '</span> <span class="chip-count">' + n + '</span></button>';
    }).join('') + '</div><p class="frequency-disclaimer">按公开NGSL通用英语语料词频排序，不是中国高考/陕西考题频次；未匹配NGSL的词也可能是课标、学科或重要拓展词。</p></div>' : '';

    let unitHtml = '';
    shown.forEach(function (u, idx) {
      const qCount = countUnitQuestions(subjectId, u);
      const a = attemptsMap[unitKey(subjectId, u.id)] || { attempted: 0, attempts: 0, correct: 0 };
      const studied = !!state.studied[unitKey(subjectId, u.id)];
      const pct = percent(a.attempted, qCount);
      const badge = u.badge || (subjectId === 'chinese' ? (u.scope === 'gaokao' ? '陕西高考' : u.scope === 'curriculum' ? '课标选修' : '教材拓展') : '');
      const badgeTone = subjectId === 'chinese' && u.scope === 'gaokao' ? 'badge-green' : (subjectId === 'chinese' && u.scope === 'curriculum' ? 'badge-blue' : 'badge-gold');
      const labels = '<span class="group-badge">' + esc(u.group || subject.name) + '</span>' + (badge && badge !== u.group ? '<span class="badge ' + badgeTone + '">' + esc(badge) + '</span>' : '') + (studied ? '<span class="studied-mark">✓ 已背</span>' : '');
      const sub = u.subtitle || '';
      const preview = u.preview || (subjectId === 'chinese' ? ((u.volume || '') + (u.recite === 'section' ? ' · 节选/名句背诵' : ' · 全文背诵')) : (u.desc || ''));
      const titleTag = subjectId === 'chinese' ? u.title : u.name;
      const href = '#/study/' + encodeURIComponent(subjectId) + '/' + encodeURIComponent(u.id);
      unitHtml += '<div class="unit-card">' +
        '<div class="unit-top"><div class="unit-labels">' + labels + '</div><span class="unit-index">' + String(idx + 1).padStart(2, '0') + '</span></div>' +
        '<div><div class="unit-title"><a href="' + href + '" data-nav>' + esc(titleTag) + '</a></div>' + (sub ? '<div class="unit-sub">' + esc(sub) + '</div>' : '') + '</div>' +
        '<div class="unit-desc">' + esc(preview) + '</div>' +
        '<div class="unit-meta"><span><b>' + (u.items || []).length + '</b> ' + (subjectId === 'chinese' ? '篇' : '个条目') + '</span><span><b>' + qCount + '</b> 道检测</span>' + (a.attempts ? '<span>正确率 <b>' + percent(a.correct, a.attempts) + '%</b></span>' : '') + '</div>' +
        '<div class="unit-progress"><div class="progress-line"><span>已练 ' + a.attempted + ' / ' + qCount + ' 题</span><span>' + pct + '%</span></div><div class="progress"><div class="progress-bar" style="width:' + pct + '%;background:' + esc(subject.color) + '"></div></div></div>' +
        '<div class="unit-actions"><a class="btn btn-primary" href="' + href + '" data-nav>' + (studied ? '再背一遍' : '开始背诵') + '</a>' +
        (studied ? '<button class="btn btn-ghost" data-action="direct-quiz" data-subject="' + esc(subjectId) + '" data-unit="' + esc(u.id) + '">直接检测</button>' : '') +
        '</div></div>';
    });

    if (!units.length) {
      unitHtml = '<div class="empty-state" style="grid-column:1/-1"><div class="empty-icon">◌</div><b>没有匹配的单元</b><p>换一个分组或搜索词试试。</p></div>';
    }

    const html =
      '<div class="subject-hero" data-short="' + esc(subject.short) + '" style="--accent:' + esc(subject.color) + ';--soft:' + esc(subject.soft) + '">' +
      '<div class="subject-hero-left"><div class="subject-hero-icon">' + esc(subject.short) + '</div><div><div class="subject-hero-name">' + esc(subject.name) + '</div><div class="subject-hero-desc">' + esc(subject.description) + '</div>' +
      '<div class="subject-hero-meta"><span class="badge badge-soft">' + subjectMetaLine(subject) + '</span>' + (subject.id === 'chinese' && subject.meta.curriculumCount ? '<span class="badge badge-soft">课标选修 ' + subject.meta.curriculumCount + '</span>' : '') + (subject.id === 'chinese' && subject.meta.textbookCount ? '<span class="badge badge-soft">教材拓展 ' + subject.meta.textbookCount + '</span>' : '') + (subject.id === 'chinese' && subject.meta.extraClozeCount ? '<span class="badge badge-gold">理解性默写 ' + subject.meta.extraClozeCount + '</span>' : '') + '<span class="badge badge-green">已背 ' + sp.studiedUnits + ' / ' + sp.totalUnits + ' 单元</span><span class="badge ' + (sp.attempts ? 'badge-blue' : 'badge-soft') + '">已练 ' + sp.attemptedQuestions + ' / ' + sp.totalQuestions + ' 题</span>' + (sp.wrongActive ? '<span class="badge badge-red">错题 ' + sp.wrongActive + '</span>' : '') + '</div></div></div>' +
      '<div class="subject-hero-right"><div class="big">' + sp.accuracy + '%</div><div class="small">本科累计正确率</div></div></div>' +
      (subjectId === 'chinese' ? '<div class="scope-banner"><b>优先背记：' + gaokaoCount + ' 篇</b><span>按课标分组和常见复习资料安排；不是官方押题清单，也不意味着其他篇目不会考。请结合学校教材、当年要求及课内外积累。</span></div>' : '') +
      '<div class="filter-bar"><div class="chip-row">' + chips + '</div>' + frequencyFilter + '<div class="search-box"><span class="search-icon">⌕</span><input class="search-input" id="subjectSearch" type="search" placeholder="' + (subjectId === 'english' ? '搜索单词或单元，如 abandon' : '搜索篇目、单元或知识点…') + '" value="' + esc(query) + '" autocomplete="off"></div></div>' +
      '<div class="section-head" style="margin-top:4px"><div class="section-title" style="font-size:18px">学习单元<span class="section-sub">共 ' + units.length + ' 个匹配单元</span></div><span class="result-count">先背诵，再点“我背完了”进入检测</span></div>' +
      '<div class="unit-grid">' + unitHtml + '</div>' +
      (units.length > limit ? '<div class="load-more-row"><button class="btn btn-ghost" data-action="subject-more" data-subject="' + esc(subjectId) + '">显示更多（还有 ' + (units.length - limit) + ' 个）</button></div>' : '');
    setView(html);

    if (uiState.focusSearch === subjectId) {
      uiState.focusSearch = null;
      window.requestAnimationFrame(function () {
        const input = document.getElementById('subjectSearch');
        if (input) { input.focus(); const len = input.value.length; try { input.setSelectionRange(len, len); } catch (e) {} }
      });
    }
  }

  /* ---------------- Study page ---------------- */

  function renderMemoryDeck(cards, subjectId) {
    if (!cards || !cards.length) return '';
    const tiers = { primary: '优先记忆', secondary: '补充辨析' };
    return '<section class="memory-deck" aria-label="重点背记卡"><div class="memory-deck-head"><div><div class="memory-deck-kicker">MEMORY NOTES</div><h2>重点背记卡</h2><p>提示、答案与易混辨析直接展示；可用遮挡回忆按钮临时遮住本单元内容。</p></div><span class="badge badge-blue">' + cards.length + ' 张</span></div>' +
      '<div class="memory-card-list">' + cards.map(function (card) {
        const tier = card.tier === 'primary' ? 'primary' : 'secondary';
        const url = card.url || '';
        const kindTag = card.examKind ? '<span class="memory-kind ' + (card.examKind.indexOf('开放') >= 0 ? 'open' : 'specified') + '">' + esc(card.examKind) + '</span>' : '';
        return '<article class="memory-card ' + tier + '"><div class="memory-card-head"><span class="memory-tier">' + tiers[tier] + '</span>' + kindTag + '<span class="memory-topic">' + esc(card.topic || '背记卡') + '</span></div>' +
          '<div class="memory-card-body"><div class="memory-cue-label">回忆提示</div><div class="memory-cue">' + renderPromptText(card.cue || '', subjectId) + '</div><div class="memory-answer"><span>参考答案</span><b>' + renderPromptText(card.answer || '', subjectId) + '</b></div>' +
          (card.contrast ? '<div class="memory-contrast"><b>易混点</b>' + renderPromptText(card.contrast, subjectId) + '</div>' : '') +
          (card.reason ? '<div class="memory-reason"><b>理解线索</b>' + renderPromptText(card.reason, subjectId) + '</div>' : '') +
          (url ? '<a class="memory-source" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(card.source || '参考资料') + ' ↗</a>' : '') +
          '</div></article>';
      }).join('') + '</div></section>';
  }

  function renderStudy(subjectId, unitId) {
    const subject = getSubject(subjectId);
    const unit = getUnit(subjectId, unitId);
    if (!subject || !unit) return renderNotFound('没有找到这个背诵单元');
    if (!studySession || studySession.subjectId !== subjectId || studySession.unitId !== unitId) {
      studySession = {
        subjectId: subjectId,
        unitId: unitId,
        startTs: Date.now(),
        recorded: false,
        recall: !!state.settings.recallDefault
      };
    }
    state.lastStudy = { subjectId: subjectId, unitId: unitId, at: new Date().toISOString() };
    saveState();

    const qCount = countUnitQuestions(subjectId, unit);
    const itemCount = (unit.items || []).length;
    const studied = !!state.studied[unitKey(subjectId, unitId)];
    const unitMemoryDeck = renderMemoryDeck(unit.memoryCards || [], subject.id);
    let body = '';
    (unit.items || []).forEach(function (item) {
      body += renderStudyItem(subject, unit, item);
    });
    if (!body) {
      body = '<div class="empty-state"><div class="empty-icon">◌</div><b>这个单元还没有内容</b><p>请检查后台题库文件。</p></div>';
    }

    const html =
      '<div class="study-head"><div class="study-head-copy">' +
      '<div class="eyebrow" style="color:' + esc(subject.color) + '">' + esc(subject.name) + ' · ' + esc(unit.group || '') + '</div>' +
      '<div class="study-title">' + esc(unit.name) + '</div>' +
      '<div class="study-desc">' + esc(unit.desc || unit.subtitle || '') + '</div>' +
      '<div class="subject-hero-meta" style="margin-top:11px"><span class="badge badge-soft">' + itemCount + ' ' + (subjectId === 'chinese' ? '篇' : '个条目') + '</span><span class="badge badge-blue">' + qCount + ' 道可检测题</span>' + (unit.volume ? '<span class="badge badge-soft">' + esc(unit.volume) + '</span>' : '') + (studied ? '<span class="badge badge-green">✓ 已背过</span>' : '<span class="badge badge-amber">第一遍先背</span>') + '</div></div>' +
      '<div class="study-toolbar"><span class="study-timer"><span class="dot"></span><span id="studyTimer">00:00</span></span>' +
      '<button class="btn btn-ghost btn-sm recall-toggle ' + (studySession.recall ? 'active' : '') + '" data-action="toggle-recall">' + (studySession.recall ? '✓ 遮挡回忆中' : '开启遮挡回忆') + '</button>' +
      '<span class="study-mode-note">' + (studySession.recall ? '点击卡片查看答案' : '先完整读背，再开始检查') + '</span>' + ((subjectId === 'chemistry' || subjectId === 'biology') ? '<span class="keyword-legend"><i class="kw-swatch kw-c1"></i>荧光底纹 = 本站短空答案，不代表必考</span>' : '') + '</div></div>' +
      '<div class="study-grid ' + (subjectId === 'english' && (unit.items[0] && unit.items[0].word) ? 'words' : '') + ' ' + (studySession.recall ? 'recall-on' : '') + '" id="studyGrid">' + body + '</div>' +
      unitMemoryDeck +
      '<div class="study-dock"><div class="dock-info"><b>' + (subjectId === 'chinese' ? '先背原文，再做上下句和译文检测' : subjectId === 'english' ? '先看词义与短语，再做中译英、英译中和听音拼写' : subjectId === 'chemistry' ? '先背关键结论和方程式，再做短空检测（方程式可单独默写）' : '先背关键结论，再做短空检测') + '</b><span>共 ' + itemCount + ' ' + (subjectId === 'chinese' ? '篇' : '个条目') + ' · ' + qCount + ' 道题可供检测 · 学习时间会记入统计</span></div>' +
      '<div class="dock-actions"><button class="btn btn-primary btn-lg" data-action="open-quiz-setup">我背完了 · 开始检查</button></div></div>';
    setView(html);
    const backPortal = document.getElementById('studyBackPortal');
     if (backPortal) backPortal.innerHTML = '<a class="back-link" href="#/subject/' + encodeURIComponent(subjectId) + '" data-nav aria-label="返回' + esc(subject.name) + '单元列表"><span aria-hidden="true">←</span><span class="back-link-full">返回' + esc(subject.name) + '单元列表</span><span class="back-link-short">返回</span></a>';
     startStudyTimer();
  }

  const KW_STOP = new Set([
    '主要', '重要', '正确', '错误', '完全', '抑制', '促进', '低于', '高于', '大于', '小于',
    '加快', '减慢', '不变', '增大', '减小', '相同', '不同', '一定', '可能', '需要', '不需要',
    '属于', '不属于', '可以', '不能', '是', '否', '有', '无', '多', '少', '大', '小', '强', '弱',
    '水', '低', '高', '快', '慢', '呼吸', '光合', '分解', '合成', '氧化', '还原', '酸性', '碱性', '中性'
  ]);

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function keywordList(item) {
    const out = [];
    const seen = new Set();
    (item.quizzes || []).forEach(function (q) {
      if (q.subtype !== 'key_blank') return;
      const a = String(q.answer || '').trim();
      if (!a || seen.has(a)) return;
      seen.add(a);
      out.push(a);
    });
    return out;
  }

  function highlightableKeywords(list) {
    return list.filter(function (k) {
      if (!k || k.length < 2) return false;
      if (/^[\d.,+\-−/ ]+$/.test(k)) return false;
      if (KW_STOP.has(k)) return false;
      return true;
    });
  }

  function keywordClass(list, keyword) {
    return 'kw-c' + ((Math.max(0, list.indexOf(keyword)) % 5) + 1);
  }

  function highlightKeywordsHtml(text, allKeywords, highlights) {
    const safe = esc(text);
    if (!highlights.length) return window.GKBS_MATH.chemicalHtml(safe);
    const sorted = highlights.slice().sort(function (a, b) { return b.length - a.length; });
    const escapedMap = {};
    sorted.forEach(function (k) { escapedMap[esc(k)] = k; });
    const pattern = sorted.map(function (k) { return escapeRegExp(esc(k)); }).join('|');
    if (!pattern) return safe;
    const re = new RegExp(pattern, 'g');
    const marked = safe.replace(re, function (m) {
      const original = escapedMap[m] || m;
      return '<mark class="kw-mark ' + keywordClass(allKeywords, original) + '" title="关键空">' + m + '</mark>';
    });
    return window.GKBS_MATH.chemicalHtml(marked);
  }

  function renderStudyItem(subject, unit, item) {
    if (subject.id === 'chinese') {
      const full = (item.fullText || []).length ? item.fullText : (item.required || []);
      const required = item.required || [];
      const showFullOnly = item.recite === 'full';
      let content = '';
      if (showFullOnly) {
        content += '<div class="poem-body">' + full.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') + '</div>';
      } else {
        content += '<div class="study-section-title">摘录背记句段 · 完整范围请对照教材</div><div class="required-lines">' + required.map(function (line) { return '<div class="required-line">' + esc(line) + '</div>'; }).join('') + '</div>';
        content += '<details class="study-details"><summary>查看全文（帮助理解上下文）</summary><div class="details-body"><div class="poem-body" style="font-size:16px;line-height:1.95">' + full.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') + '</div></div></details>';
      }
      if ((item.translation || []).length) {
        content += '<details class="study-details"><summary>参考译文</summary><div class="details-body"><div class="translate-box"><b>现代汉语参考</b>' + item.translation.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') + '</div></div></details>';
      }
      if (item.note) content += '<div class="note-box"><b>背诵提示</b>' + esc(item.note) + '</div>';
      content += renderMemoryDeck(item.memoryCards || [], subject.id);
      const tags = focusBadgeHtml(focusItemLevel(subject.id, item, unit.id)) + (item.tags || []).map(function (t) { return '<span class="badge badge-soft">' + esc(t) + '</span>'; }).join('');
      const meta = '<div class="poem-meta" style="margin-bottom:0"><span>' + esc(item.author || '佚名') + '</span><span>' + esc(item.dynasty || '') + '</span>' + (item.volume ? '<span>' + esc(item.volume) + '</span>' : '') + '<span>' + (showFullOnly ? '全文背诵' : '节选/名句背诵') + '</span></div>';
      return '<article class="study-item" data-item-id="' + esc(item.id) + '" data-action="reveal-card"><div class="study-item-head"><div>' + meta + '</div><div class="study-tags">' + tags + '</div></div>' +
        '<div class="reveal-hint">点击卡片查看原文</div><div class="study-content">' + content + '<div class="source-line">来源：' + esc(item.source || '') + '</div></div></article>';
    }

    if (subject.id === 'english' && item.word) {
      const meanings = (item.translations || []).map(function (t) {
        return '<div class="meaning-row"><span class="pos-tag">' + esc(t.type || '') + '</span><span>' + esc(t.translation) + '</span></div>';
      }).join('');
      const frequencyBadge = unit.id.indexOf('enf-') === 0 ? (item.frequencyRank ? '<span class="word-frequency">NGSL 通用词频 #' + item.frequencyRank + '</span>' : '<span class="word-frequency outside">NGSL 未覆盖</span>') : '';
      const phoneticLabel = item.phoneticSource && item.phoneticSource.indexOf('dictionaryapi') >= 0 ? 'IPA补充' : '美音IPA';
      const phoneticHtml = item.phonetic ? '<div class="word-phonetic"><span>' + phoneticLabel + '</span><b>' + esc(item.phonetic) + '</b></div>' : '<div class="word-phonetic missing"><span>音标</span><b>此词条暂无可靠匹配，点击发音可听读</b></div>';
      const vocabularySaved = !!(state.vocabulary && state.vocabulary[item.id]);
      const vocabularyButton = '<button class="vocab-toggle ' + (vocabularySaved ? 'saved' : '') + '" data-action="toggle-vocabulary" data-word-id="' + esc(item.id) + '" aria-pressed="' + (vocabularySaved ? 'true' : 'false') + '">' + (vocabularySaved ? '✓ 已加入' : '＋ 生词') + '</button>';
      let phrases = '';
      if ((item.phrases || []).length) {
        phrases = '<div class="study-section-title">常用搭配</div><div class="phrase-list">' + item.phrases.map(function (p) { return '<div class="phrase-row"><b>' + esc(p.phrase) + '</b> — ' + esc(p.translation) + '</div>'; }).join('') + '</div>';
      }
      return '<article class="study-item word-card" data-item-id="' + esc(item.id) + '" data-action="reveal-card">' +
        '<div class="word-top"><div class="word-identity"><div class="word-text">' + esc(item.word) + '</div>' + phoneticHtml + '</div>' + frequencyBadge + '<div class="word-actions"><button class="word-speak" data-action="speak" data-text="' + esc(item.word) + '">▶ 发音</button>' + vocabularyButton + '</div></div>' +
        '<div class="reveal-hint">点击卡片查看释义</div><div class="study-content word-answer"><div class="study-section-title">释义</div><div class="meaning-list">' + meanings + '</div>' + phrases + '<div class="source-line">来源：' + esc(item.source || '') + '</div></div></article>';
    }

    const keySubject = subject.id === 'chemistry' || subject.id === 'biology';
    const allKeywords = keySubject ? keywordList(item) : [];
    const highlighted = keySubject ? highlightableKeywords(allKeywords) : [];
    const keywordStrip = allKeywords.length ?
      '<div class="keyword-strip"><span class="keyword-label">本条目关键空</span>' +
      allKeywords.map(function (k) { return '<span class="kw-chip ' + keywordClass(allKeywords, k) + '">' + renderPromptText(k, subject.id) + '</span>'; }).join('') +
      '</div>' : '';
    const study = (item.study || []).map(function (line) {
      return '<li>' + (keySubject ? highlightKeywordsHtml(line, allKeywords, highlighted) : esc(line)) + '</li>';
    }).join('');
    const noteHtml = item.note ?
      '<div class="note-box"><b>易错 / 提醒</b>' + (keySubject ? highlightKeywordsHtml(item.note, allKeywords, highlighted) : esc(item.note)) + '</div>' : '';
    const memoryHtml = renderMemoryDeck(item.memoryCards || [], subject.id);
    const tags = focusBadgeHtml(focusItemLevel(subject.id, item, unit.id)) + (item.tags || []).map(function (t) { return '<span class="badge badge-soft">' + esc(t) + '</span>'; }).join('');
    return '<article class="study-item" data-item-id="' + esc(item.id) + '" data-action="reveal-card"><div class="study-item-head"><div><div class="study-item-title">' + esc(item.title) + '</div></div><div class="study-tags">' + tags + '</div></div>' +
      '<div class="reveal-hint">点击卡片查看要点</div><div class="study-content">' + keywordStrip + '<ul class="study-points">' + study + '</ul>' +
      noteHtml + memoryHtml +
      '<div class="source-line">来源：' + esc(item.source || '') + '</div></div></article>';
  }

  function startStudyTimer() {
    if (studyTick) window.clearInterval(studyTick);
    const start = studySession ? studySession.startTs : Date.now();
    const update = function () {
      const el = document.getElementById('studyTimer');
      if (el && studySession) el.textContent = formatTime((Date.now() - start) / 1000);
    };
    update();
    studyTick = window.setInterval(update, 1000);
  }

  function recordStudyTime() {
    if (!studySession || studySession.recorded) return;
    const secs = Math.max(1, Math.round((Date.now() - studySession.startTs) / 1000));
    const day = ensureDay(todayKey());
    day.studySeconds += secs;
    state.totalStudySeconds = (Number(state.totalStudySeconds) || 0) + secs;
    studySession.recorded = true;
    saveState();
  }

  function markUnitStudied(subjectId, unitId) {
    state.studied[unitKey(subjectId, unitId)] = { at: new Date().toISOString() };
  }

  /* ---------------- Setup modal ---------------- */

  function getModeQuestions(qs, mode) {
    if (mode === 'blank') return qs.filter(function (q) { return q.subtype === 'key_blank' || q.subtype === 'memory_card'; });
    if (mode === 'equation') return qs.filter(function (q) { return q.subtype === 'equation_write'; });
    if (mode === 'fixed') return qs.filter(function (q) { return q.kind === 'fixed'; });
    if (mode === 'self') return qs.filter(function (q) { return q.kind === 'self'; });
    if (mode === 'listen') return qs.filter(function (q) { return q.subtype === 'word_spell'; });
    return qs;
  }

  function availableModes(subjectId, qs) {
    const hasBlank = qs.some(function (q) { return q.subtype === 'key_blank' || q.subtype === 'memory_card'; });
    const hasEquation = qs.some(function (q) { return q.subtype === 'equation_write'; });
    if (subjectId === 'chemistry') {
      const list = [];
      if (hasBlank) list.push({ id: 'blank', title: '短空检测', desc: '每题只填一个关键空；同时抽查背记卡中的条件、现象和易混点。' });
      if (hasEquation) list.push({ id: 'equation', title: '方程式默写', desc: '完整写出化学方程式或电极反应式，作为短空之外的专项。' });
      return list;
    }
    if (subjectId === 'biology') {
      return hasBlank ? [{ id: 'blank', title: '短空检测', desc: '每题只填一个关键空；重点背记卡用于区分相近结构和条件。' }] : [];
    }
    const modes = [{ id: 'mix', title: '混合检测', desc: '固定答案、自评、翻译等题型混合抽取' }];
    if (qs.some(function (q) { return q.kind === 'fixed'; })) modes.push({ id: 'fixed', title: '输入检测', desc: '只做有固定答案的题，程序自动比对' });
    if (qs.some(function (q) { return q.kind === 'self'; })) modes.push({ id: 'self', title: '自评模式', desc: '只做开放题，看参考答案自行判断' });
    if (qs.some(function (q) { return q.subtype === 'word_spell'; })) modes.push({ id: 'listen', title: '听音拼写', desc: '听发音写单词，适合英语词汇听写' });
    return modes;
  }

  function defaultCount(total) {
    if (total <= 5) return 'all';
    if (total <= 10) return 5;
    return 10;
  }

  function availableCounts(total) {
    if (total <= 5) return ['all'];
    if (total <= 10) return [5, 'all'];
    if (total <= 20) return [5, 10, 'all'];
    return [5, 10, 20, 'all'];
  }

  function countLabel(c) {
    return c === 'all' ? '全部' : String(c);
  }

  function openQuizSetup(subjectId, unitId, context) {
    const subject = getSubject(subjectId);
    const unit = getUnit(subjectId, unitId);
    if (!subject || !unit) return;
    const qs = getUnitQuestions(subjectId, unitId);
    const modes = availableModes(subjectId, qs);
    let defaultMode = modes.length ? modes[0].id : 'mix';
    if (subjectId === 'chemistry' && modes.some(function (m) { return m.id === 'blank'; })) defaultMode = 'blank';
    if (subjectId === 'biology' && modes.some(function (m) { return m.id === 'blank'; })) defaultMode = 'blank';
    setupState = {
      subjectId: subjectId,
      unitId: unitId,
      context: context || 'study',
      mode: defaultMode,
      count: defaultCount(getModeQuestions(qs, defaultMode).length),
      total: qs.length
    };
    renderSetupModal();
  }

  function renderSetupModal() {
    if (!setupState) return;
    const subject = getSubject(setupState.subjectId);
    const unit = getUnit(setupState.subjectId, setupState.unitId);
    const qs = getUnitQuestions(setupState.subjectId, setupState.unitId);
    const filtered = getModeQuestions(qs, setupState.mode);
    const total = filtered.length;
    const counts = availableCounts(total);
    if (setupState.count !== 'all' && (setupState.count > total || total === 0)) setupState.count = defaultCount(total);
    if (total === 0) setupState.count = 'all';
    const modes = availableModes(setupState.subjectId, qs);

    let countHtml = '';
    counts.forEach(function (c) {
      countHtml += '<button class="count-option ' + (setupState.count === c ? 'active' : '') + '" data-action="setup-count" data-count="' + c + '">' + (c === 'all' ? '全部 ' + total : c + ' 题') + '</button>';
    });
    let modeHtml = '';
    modes.forEach(function (m) {
      modeHtml += '<button class="option-card ' + (setupState.mode === m.id ? 'active' : '') + '" data-action="setup-mode" data-mode="' + m.id + '"><div class="option-title">' + m.title + '</div><div class="option-desc">' + m.desc + '</div></button>';
    });
    const countDisplay = setupState.count === 'all' ? total : Math.min(setupState.count, total);
    const disabled = total === 0;
    const shortOnly = setupState.subjectId === 'chemistry' || setupState.subjectId === 'biology';
    const shortMode = setupState.mode === 'blank';
    const equationMode = setupState.mode === 'equation';
    const hasSelf = qs.some(function (q) { return q.kind === 'self'; });
    setModal(
      '<div class="modal-backdrop" data-action="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">' +
      '<div class="modal-head"><div><div class="modal-kicker">' + (setupState.context === 'direct' ? 'DIRECT CHECK' : setupState.context === 'vocabulary' ? 'VOCABULARY REVIEW' : 'RECITE → CHECK') + '</div><div class="modal-title">' + esc(unit.name) + '</div><div class="modal-sub">' + esc(subject.name) + ' · ' + esc(unit.group || '') + (setupState.context === 'direct' ? ' · 直接检测' : setupState.context === 'vocabulary' ? ' · 生词库测试' : ' · 背完再测') + '</div></div><button class="modal-close" data-action="close-modal" aria-label="关闭">×</button></div>' +
      '<div class="modal-body">' +
      '<div class="setup-block"><div class="setup-label">题量<span>共 ' + total + ' 道可用</span></div><div class="count-options">' + countHtml + '</div></div>' +
      '<div class="setup-block"><div class="setup-label">模式<span>按掌握情况自由选择</span></div><div class="option-grid">' + modeHtml + '</div></div>' +
      '<div class="setup-summary"><b>本次检测：</b>' + countDisplay + ' 题 · ' + modeLabel(setupState.mode) + '<br>' + (shortMode ? '每题只填一个关键空；答错会自动进入错题本，连续答对 2 次可自动移出。' : equationMode ? '完整写出化学方程式或电极反应式；答错会自动进入错题本。' : '答错或“有点模糊”会自动进入错题本；连续答对 2 次可自动移出（可在“数据与设置”中关闭）。') + '</div>' +
      '<div class="modal-note">提示：检测过程中按 Enter 提交，下一题会随机排列。' + (shortMode ? '短空题只填关键空，不需要抄整句。' : equationMode ? '方程式题需要写全反应物、生成物、配平与必要符号。' : (hasSelf ? '开放题先写自己的答案，再对照参考答案自评。' : '固定答案会自动比对。')) + '</div>' +
      '</div><div class="modal-foot"><button class="btn btn-ghost" data-action="close-modal">再背一会儿</button><button class="btn btn-primary" data-action="start-unit-quiz" ' + (disabled ? 'disabled' : '') + '>开始检查</button></div>' +
      '</div></div>', 'setup');
  }

  function startQuizFromSetup() {
    if (!setupState) return;
    const st = setupState;
    const filtered = getModeQuestions(getUnitQuestions(st.subjectId, st.unitId), st.mode);
    if (!filtered.length) {
      toast('当前模式没有可用题目，换一个模式试试。', 'warn');
      return;
    }
    const n = st.count === 'all' ? filtered.length : Math.min(st.count, filtered.length);
    const qs = shuffle(filtered).slice(0, n).map(cloneQuestion);
    if (st.context === 'study' && studySession) {
      recordStudyTime();
      markUnitStudied(st.subjectId, st.unitId);
      studySession = null;
    }
    const subject = getSubject(st.subjectId);
    const unit = getUnit(st.subjectId, st.unitId);
    closeModal(true);
    setupState = null;
    startQuiz(qs, {
      subjectId: st.subjectId,
      subjectName: subject.name,
      subjectColor: subject.color,
      unitId: st.unitId,
      unitName: unit.name,
      mode: st.mode,
      source: st.context === 'vocabulary' ? 'vocabulary' : 'unit'
    });
  }

  /* ---------------- Speech ---------------- */

  function pickEnglishVoice() {
    if (!('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    let v = voices.find(function (x) { return /^en[-_]US/i.test(x.lang); });
    if (!v) v = voices.find(function (x) { return /^en[-_]GB/i.test(x.lang); });
    if (!v) v = voices.find(function (x) { return /^en/i.test(x.lang); });
    return v || null;
  }

  function speakText(text, rate) {
    if (!text) return;
    if (!('speechSynthesis' in window)) {
      toast('当前浏览器不支持语音合成，请使用 Edge 浏览器。', 'warn');
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(String(text));
      u.lang = 'en-US';
      u.rate = Number(rate) || Number(state.settings.ttsRate) || 0.9;
      u.pitch = 1;
      const v = pickEnglishVoice();
      if (v) u.voice = v;
      window.speechSynthesis.speak(u);
    } catch (e) {
      toast('播放发音失败，可以改用“中译英”模式。', 'warn');
    }
  }

  function warmVoices() {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = function () { window.speechSynthesis.getVoices(); };
    }
  }

  /* ---------------- Quiz ---------------- */

  function startQuiz(questions, meta) {
    if (!questions || !questions.length) {
      toast('没有可用的题目。', 'warn');
      return;
    }
    const first = questions[0];
    quizSession = {
      questions: questions.map(cloneQuestion),
      index: 0,
      correct: 0,
      wrong: 0,
      fuzzy: 0,
      answers: [],
      startTs: Date.now(),
      finished: false,
      phase: 'answering',
      input: '',
      userAnswer: '',
      lastResult: null,
      selfRevealed: false,
      spokenIndex: -1,
      masteryAwards: 0,
      mode: meta.mode || 'mix',
      source: meta.source || 'unit',
      subjectId: meta.subjectId || null,
      subjectName: meta.subjectName || (meta.subjectId ? subjectName(meta.subjectId) : '综合复习'),
      subjectColor: meta.subjectColor || (meta.subjectId && getSubject(meta.subjectId) ? getSubject(meta.subjectId).color : '#2e5a4d'),
      unitId: meta.unitId || null,
      unitName: meta.unitName || '检测',
      unitSubjectId: meta.subjectId || null
    };
    setupState = null;
    if (window.location.hash === '#/quiz') onRoute();
    else window.location.hash = '#/quiz';
  }

  function answerPlaceholder(q) {
    if (q.kind === 'self') return '先写下你的答案（可选），再对照参考答案自评';
    if (q.subtype === 'memory_card') return q.subjectId === 'english' ? '填写这个语境中合适的英文表达' : (q.subjectId === 'chemistry' ? '填写化学式或一个关键概念' : '填写一个准确术语或短结论');
    if (q.subtype === 'key_blank') return q.normalize === 'chem' ? '填写关键空（化学式、离子或短结论）' : '填写关键空（一个词或短语）';
    if (q.normalize === 'chem') return '输入化学方程式或离子方程式，例如 2Na + 2H₂O → 2NaOH + H₂↑（离子如 SO₄²⁻）；输入时下方会显示排版预览。';
    if (q.normalize === 'en') return '输入英文单词或短语';
    return '输入你的答案（标点、空格会自动忽略）';
  }

  function quizResultBox(q, s) {
    const res = s.lastResult;
    let cls = 'correct', title = '回答正确', sub = '', icon = '✓', titleClass = 'good';
    if (res === 'wrong') {
      cls = 'wrong'; title = '答案还不对'; sub = '已自动记入错题本，之后可以在错题本重做。'; icon = '×'; titleClass = 'bad';
    } else if (res === 'fuzzy') {
      cls = 'fuzzy'; title = '有点模糊'; sub = '已按“模糊”记入错题本，下一次会再遇到它。'; icon = '≈'; titleClass = 'mid';
    } else if (q.kind === 'self') {
      title = '自评：答对';
      sub = '对照参考答案，你判断自己答对了。';
    } else if (q.subtype === 'key_blank') {
      sub = '关键空填写正确。';
    } else if (q.subtype === 'equation_write') {
      sub = '方程式默写正确。';
    } else {
      sub = '固定答案自动比对通过。';
    }
    let compare = '';
    if (q.kind === 'fixed') {
      compare = '<div class="answer-compare">' +
        '<div class="compare-row"><div class="compare-label">你的答案</div><div class="compare-text ' + (res === 'correct' ? '' : 'error') + '">' + renderPromptText(s.userAnswer || '（未作答）', q.subjectId) + '</div></div>' +
        '<div class="compare-row"><div class="compare-label">标准答案</div><div class="compare-text answer">' + renderPromptText(q.answer, q.subjectId) + '</div></div>' +
        '</div>';
    }
    const explain = q.explain ? '<div class="explain-box"><b>解析 / 提示</b><p>' + renderPromptText(q.explain, q.subjectId) + '</p></div>' : '';
    return '<div class="result-box ' + cls + '"><div class="result-head"><div class="result-icon">' + icon + '</div><div><div class="result-title ' + titleClass + '">' + esc(title) + '</div><div class="result-sub">' + esc(sub) + '</div></div></div>' + compare + explain + '</div>';
  }

  function renderQuiz() {
    if (!quizSession) {
      window.location.hash = '#/dashboard';
      return;
    }
    if (quizSession.finished) {
      renderQuizSummary();
      return;
    }
    const s = quizSession;
    const q = s.questions[s.index];
    if (!q) {
      finishQuiz();
      return;
    }
    const total = s.questions.length;
    const answered = s.answers.length;
    const pct = total ? Math.min(100, Math.round(answered / total * 100)) : 0;
    const isSelf = q.kind === 'self';
    const isListen = q.subtype === 'word_spell';
    const subj = getSubject(q.subjectId);
    const color = subj ? subj.color : '#2e5a4d';
    const soft = subj ? subj.soft : '#eef1ef';
    const labelText = q.label || (isSelf ? '自评题' : '输入检测');
    const labelClass = isListen ? 'listen' : (isSelf ? 'self' : '');
    const qSource = q.source || '';
    let promptHtml = '';
    if (isListen) {
      promptHtml = '<div class="listen-box"><button class="listen-btn" data-action="speak-q" aria-label="播放发音">♪</button><div class="listen-hint"><b>听发音，写出单词</b><br>可以重复点击喇叭，听不清就多听几次。</div></div>';
    } else {
      promptHtml = '<div class="question-prompt">' + renderPromptText(q.prompt, q.subjectId) + '</div>';
      if (q.tts && q.subtype !== 'word_cn2en') {
        promptHtml += '<button class="link-btn" data-action="speak-q">♫ 听发音</button>';
      }
    }

    let answerHtml = '';
    const inputDisabled = s.phase !== 'answering';
    if (!isDonePhase(s.phase)) {
      if (isSelf) {
        answerHtml = '<div class="quiz-answer"><div class="answer-label"><span>你的答案（可选）</span><span class="kbd-hint"><span class="kbd">Ctrl</span>+<span class="kbd">Enter</span> 看参考答案</span></div>' +
          '<textarea id="quizTextarea" class="answer-textarea" rows="3" placeholder="' + answerPlaceholder(q) + '" spellcheck="false">' + esc(s.input) + '</textarea>' +
          '<div class="answer-actions"><div class="answer-actions-left"><span class="kbd-hint">先自己想一想，再看答案</span></div><div class="answer-actions-right"><button class="btn btn-primary btn-lg" data-action="quiz-reveal">显示参考答案</button></div></div></div>';
      } else {
        const inputId = (q.subjectId === 'english') ? 'quizInput' : 'quizTextarea';
        const field = (q.subjectId === 'english') ?
          '<input id="quizInput" class="answer-input" type="text" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="' + answerPlaceholder(q) + '" value="' + esc(s.input) + '">' :
          '<textarea id="quizTextarea" class="answer-textarea" rows="2" placeholder="' + answerPlaceholder(q) + '" spellcheck="false">' + esc(s.input) + '</textarea>';
        const mathPreview = q.subjectId === 'chemistry' ? '<div class="math-input-preview"><span>公式预览</span><div id="mathInputPreview">' + (s.input ? renderPromptText(s.input, q.subjectId) : '<span class="math-preview-empty">填写后显示规范下标 / 上标</span>') + '</div></div>' : '';
        answerHtml = '<div class="quiz-answer"><div class="answer-label"><span>你的答案</span><span class="kbd-hint"><span class="kbd">Enter</span> 提交</span></div>' + field + mathPreview +
          '<div class="answer-actions"><div class="answer-actions-left"><button class="link-btn" data-action="quiz-skip">不会，直接看答案</button></div><div class="answer-actions-right"><button class="btn btn-primary btn-lg" data-action="quiz-submit">提交答案</button></div></div></div>';
      }
    } else {
      const inputId = (q.subjectId === 'english' && q.kind === 'fixed') ? 'quizInput' : 'quizTextarea';
      if (q.kind === 'fixed') {
        const field = (q.subjectId === 'english') ?
          '<input id="quizInput" class="answer-input" type="text" disabled value="' + esc(s.userAnswer || s.input || '') + '">' :
          '<textarea id="quizTextarea" class="answer-textarea" rows="2" disabled>' + esc(s.userAnswer || s.input || '') + '</textarea>';
        answerHtml = '<div class="quiz-answer"><div class="answer-label"><span>你的答案</span><span class="kbd-hint">已提交</span></div>' + field + '</div>';
      } else {
        answerHtml = '<div class="quiz-answer"><div class="answer-label"><span>你的答案（可选）</span><span class="kbd-hint">自评模式</span></div><textarea id="quizTextarea" class="answer-textarea" rows="2" disabled>' + esc(s.userAnswer || '') + '</textarea></div>';
      }
    }

    let reference = '';
    if (isSelf && (s.phase === 'revealed' || s.phase === 'self-result')) {
      reference = '<div class="reference-box"><div class="ref-label">参考答案 / 要点</div><div class="reference-text">' + renderPromptText(q.answer, q.subjectId) + '</div></div>';
    }
    let resultHtml = '';
    if (s.phase === 'result' || s.phase === 'self-result') resultHtml = quizResultBox(q, s);

    let selfActions = '';
    if (isSelf && s.phase === 'revealed') {
      selfActions = '<div class="self-actions"><div class="self-actions-title">对照参考答案，你答得怎么样？</div><div class="self-buttons">' +
        '<button class="self-btn good" data-action="quiz-self" data-result="correct"><b>答对了</b><span>要点完整、表达准确</span></button>' +
        '<button class="self-btn mid" data-action="quiz-self" data-result="fuzzy"><b>有点模糊</b><span>想起来了但不完整 / 不确定</span></button>' +
        '<button class="self-btn bad" data-action="quiz-self" data-result="wrong"><b>没答出来</b><span>基本不会 / 答错了</span></button>' +
        '</div><div class="kbd-hint" style="margin-top:8px">按 <span class="kbd">1</span> 答对 · <span class="kbd">2</span> 模糊 · <span class="kbd">3</span> 没答出来</div></div>';
    }
    let foot = '';
    if (s.phase === 'result' || s.phase === 'self-result') {
      foot = '<div class="quiz-foot"><button class="btn btn-primary btn-lg" data-action="quiz-next">' + (s.index + 1 >= total ? '查看结果' : '下一题 →') + '</button></div>';
    }

    const html = '<div class="quiz-wrap">' +
      '<div class="quiz-head"><button class="btn btn-ghost btn-sm quiz-exit" data-action="quiz-exit">← 退出</button>' +
      '<div class="quiz-head-title"><span class="badge" style="background:' + esc(soft) + ';color:' + esc(color) + '">' + esc(q.subjectName || s.subjectName) + '</span><span class="name">' + esc(s.unitName) + '</span></div>' +
      '<span class="badge badge-soft">' + esc(modeLabel(s.mode)) + '</span></div>' +
      '<div class="quiz-progress-wrap"><div class="quiz-progress"><div class="quiz-progress-bar" style="width:' + pct + '%"></div></div><span class="question-counter">第 ' + (s.index + 1) + ' / ' + total + ' 题</span></div>' +
      '<div class="quiz-card"><div class="quiz-meta"><div><span class="question-label ' + labelClass + '">' + esc(labelText) + '</span></div><span class="q-source">' + (qSource ? '来源：' + esc(qSource) : '') + '</span></div>' +
      promptHtml + answerHtml + reference + selfActions + resultHtml + foot + '</div>' +
      '<div style="margin-top:12px;display:flex;justify-content:space-between;gap:12px;color:var(--muted-2);font-size:10px"><span>答错或答模糊自动进入错题本</span><span>本轮已答 ' + s.answers.length + ' / ' + total + ' 题</span></div>' +
      '</div>';
    setView(html);
    focusQuizControl();
    maybeAutoSpeak(q);
  }

  function isDonePhase(phase) {
    return phase === 'result' || phase === 'revealed' || phase === 'self-result';
  }

  function focusQuizControl() {
    if (!quizSession || quizSession.finished) return;
    const s = quizSession;
    window.requestAnimationFrame(function () {
      if (!quizSession || quizSession !== s) return;
      if (s.phase === 'answering') {
        const el = document.getElementById('quizInput') || document.getElementById('quizTextarea');
        if (el) {
          el.focus();
          try {
            const len = el.value.length;
            el.setSelectionRange(len, len);
          } catch (e) {}
        }
      } else if (s.phase === 'revealed') {
        const b = document.querySelector('.self-btn');
        if (b) b.focus();
      } else {
        const b = document.querySelector('[data-action="quiz-next"]');
        if (b) b.focus();
      }
    });
  }

  function maybeAutoSpeak(q) {
    if (!quizSession || quizSession.finished) return;
    const s = quizSession;
    if (s.phase !== 'answering') return;
    if (!q.tts) return;
    if (q.subtype !== 'word_spell' && q.subtype !== 'word_en2cn') return;
    if (s.spokenIndex === s.index) return;
    s.spokenIndex = s.index;
    window.setTimeout(function () {
      if (!quizSession || quizSession !== s) return;
      speakText(q.ttsText || q.tts, state.settings.ttsRate);
    }, 280);
  }

  function submitFixedQuiz(skip) {
    const s = quizSession;
    if (!s || s.finished || s.phase !== 'answering') return;
    const q = s.questions[s.index];
    if (!q || q.kind !== 'fixed') return;
    const input = String(s.input || '').trim();
    if (!skip && !input) {
      toast('请先输入答案；不会的话可以点“不会，直接看答案”。', 'info');
      return;
    }
    const result = (!skip && isCorrect(q, input)) ? 'correct' : 'wrong';
    finishQuestion(q, result, skip ? '' : input);
  }

  function revealSelfQuiz() {
    const s = quizSession;
    if (!s || s.finished || s.phase !== 'answering') return;
    const q = s.questions[s.index];
    if (!q || q.kind !== 'self') return;
    s.phase = 'revealed';
    s.selfRevealed = true;
    renderQuiz();
  }

  function evaluateSelfQuiz(result) {
    const s = quizSession;
    if (!s || s.finished || s.phase !== 'revealed') return;
    const q = s.questions[s.index];
    if (!q || q.kind !== 'self') return;
    finishQuestion(q, result, s.input || '');
  }

  function finishQuestion(q, result, userAnswer) {
    const s = quizSession;
    if (!s || s.finished) return;
    if (s.answers.length > s.index) return;
    const today = todayKey();
    const now = new Date().toISOString();
    const day = ensureDay(today);
    const qid = q.id;

    let entry = state.questions[qid];
    if (!entry) entry = { attempts: 0, correct: 0, wrong: 0, fuzzy: 0, box: 0, due: null, lastResult: null, lastAt: null };
    entry.subjectId = q.subjectId;
    entry.unitId = q.unitId;
    if (q.subjectId === 'english') {
      const word = String(q.id || '').split('|')[1] || '';
      entry.alphaUnitId = englishWordUnitMap.get(word.toLowerCase()) || entry.alphaUnitId || q.unitId;
      entry.frequencyUnitId = englishFrequencyUnitMap.get(word.toLowerCase()) || entry.frequencyUnitId || q.unitId;
    }
    entry.attempts = (Number(entry.attempts) || 0) + 1;
    if (result === 'correct') {
      entry.correct = (Number(entry.correct) || 0) + 1;
      entry.box = Math.min((Number(entry.box) || 0) + 1, 6);
      entry.due = addDays(today, CN_INTERVALS[entry.box - 1]);
    } else if (result === 'fuzzy') {
      entry.fuzzy = (Number(entry.fuzzy) || 0) + 1;
      entry.box = 1;
      entry.due = addDays(today, 1);
    } else {
      entry.wrong = (Number(entry.wrong) || 0) + 1;
      entry.box = 0;
      entry.due = today;
    }
    entry.lastResult = result;
    entry.lastAt = now;
    state.questions[qid] = entry;

    day.attempts++;
    if (result === 'correct') day.correct++;
    else if (result === 'fuzzy') day.fuzzy++;
    else day.wrong++;
    if (q.subjectId) {
      const bs = day.bySubject[q.subjectId] || { attempts: 0, correct: 0, wrong: 0, fuzzy: 0 };
      bs.attempts++;
      if (result === 'correct') bs.correct++;
      else if (result === 'fuzzy') bs.fuzzy++;
      else bs.wrong++;
      day.bySubject[q.subjectId] = bs;
    }

    const snapshot = {
      qid: q.id,
      kind: q.kind,
      prompt: q.prompt,
      answer: q.answer,
      accept: Array.isArray(q.accept) ? q.accept.slice() : [],
      normalize: q.normalize || 'zh',
      explain: q.explain || '',
      source: q.source || '',
      label: q.label || '',
      subtype: q.subtype || '',
      focusLevel: q.focusLevel || '',
      examKind: q.examKind || '',
      memoryCardId: q.memoryCardId || '',
      tts: q.tts || null,
      ttsText: q.ttsText || '',
      subjectId: q.subjectId,
      unitId: q.unitId,
      subjectName: q.subjectName || subjectName(q.subjectId),
      unitName: q.unitName || '',
      itemTitle: q.itemTitle || ''
    };

    let masteredNow = false;
    let w = state.wrong[qid];
    if (result !== 'correct') {
      if (!w) {
        w = {
          qid: qid,
          wrongCount: 0,
          fuzzyCount: 0,
          correctStreak: 0,
          mastered: false,
          firstWrongAt: now,
          lastWrongAt: now
        };
        state.wrong[qid] = w;
      }
      Object.assign(w, snapshot);
      w.wrongCount = Number(w.wrongCount) || 0;
      w.fuzzyCount = Number(w.fuzzyCount) || 0;
      if (result === 'wrong') w.wrongCount++;
      else w.fuzzyCount++;
      w.correctStreak = 0;
      w.mastered = false;
      w.masteredAt = null;
      w.lastWrongAt = now;
      w.lastResult = result;
      w.lastUserAnswer = userAnswer || '';
    } else if (w) {
      if (!w.mastered) {
        w.correctStreak = (Number(w.correctStreak) || 0) + 1;
        if (state.settings.autoMaster && w.correctStreak >= 2) {
          w.mastered = true;
          w.masteredAt = now;
          masteredNow = true;
        }
      }
    }

    s.answers.push({
      qid: q.id,
      result: result,
      userAnswer: userAnswer || '',
      prompt: q.prompt,
      answer: q.answer,
      q: q
    });
    if (result === 'correct') s.correct++;
    else if (result === 'fuzzy') s.fuzzy++;
    else s.wrong++;
    if (masteredNow) s.masteryAwards++;
    s.userAnswer = userAnswer || '';
    s.lastResult = result;
    s.phase = q.kind === 'fixed' ? 'result' : 'self-result';
    s.input = '';

    if (masteredNow) toast('连续答对 2 次，已自动移出错题本。', 'success');
    saveState();
    refreshMeta();
    renderQuiz();
  }

  function nextQuizQuestion() {
    const s = quizSession;
    if (!s || s.finished || s.phase === 'answering') return;
    if (s.index + 1 >= s.questions.length) {
      finishQuiz();
      return;
    }
    s.index++;
    s.phase = 'answering';
    s.input = '';
    s.userAnswer = '';
    s.lastResult = null;
    s.selfRevealed = false;
    s.spokenIndex = -1;
    renderQuiz();
  }

  function finishQuiz(partial) {
    const s = quizSession;
    if (!s || s.finished) return;
    s.finished = true;
    const total = s.answers.length;
    if (total > 0 && !partial) {
      const session = {
        id: 's' + Date.now() + '-' + Math.floor(Math.random() * 10000),
        date: new Date().toISOString(),
        subjectId: s.subjectId,
        subjectName: s.subjectName,
        unitId: s.unitId,
        unitName: s.unitName,
        total: total,
        correct: s.correct,
        wrong: s.wrong,
        fuzzy: s.fuzzy,
        seconds: Math.max(1, Math.round((Date.now() - s.startTs) / 1000)),
        mode: s.mode,
        source: s.source,
        accuracy: percent(s.correct, total)
      };
      state.sessions.unshift(session);
      if (state.sessions.length > 200) state.sessions.length = 200;
      saveState();
    }
    refreshMeta();
    renderQuiz();
  }

  function renderQuizSummary() {
    const s = quizSession;
    if (!s) return;
    const total = s.answers.length;
    const acc = percent(s.correct, total);
    const duration = Math.max(1, Math.round((Date.now() - s.startTs) / 1000));
    const wrongAnswers = s.answers.filter(function (a) { return a.result !== 'correct'; });
    const r = 44;
    const c = 2 * Math.PI * r;
    const offset = c * (1 - acc / 100);
    const title = acc === 100 ? '这一组全部正确' : acc >= 80 ? '掌握得不错' : acc >= 60 ? '还有一些漏洞' : '建议回去再背一遍';
    const desc = acc === 100 ? '可以换一个模式再练，或者去背下一单元。' : '错题和“模糊”的题都收进了错题本，重做时连续答对 2 次会自动移出。';
    const ring = '<div class="summary-ring"><svg viewBox="0 0 110 110" aria-hidden="true"><circle class="bg" cx="55" cy="55" r="' + r + '"></circle><circle class="fg" cx="55" cy="55" r="' + r + '" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + offset.toFixed(1) + '"></circle></svg><div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center"><div class="summary-score-text">' + acc + '<small>%</small></div></div></div>';
    const wrongList = wrongAnswers.length ?
      '<div class="summary-list-title">本轮需要回炉的 ' + wrongAnswers.length + ' 题</div><div class="summary-list">' + wrongAnswers.map(function (a) {
        const sid = a.q && a.q.subjectId;
        return '<div class="summary-item"><div class="summary-q">' + (a.result === 'fuzzy' ? '【模糊】' : '【错误】') + renderPromptText(a.prompt, sid) + '</div><div class="summary-a"><b>参考答案：</b>' + renderPromptText(a.answer, sid) + '</div></div>';
      }).join('') + '</div>' :
      '<div class="summary-empty">本轮没有错题。继续保持先背再测的节奏。</div>';
    const subject = getSubject(s.subjectId);
    const canAgain = s.source === 'unit' && s.unitId && getUnit(s.subjectId, s.unitId);
    let actions = '';
    if (wrongAnswers.length) {
      actions += '<button class="btn btn-primary btn-lg" data-action="summary-retry-wrong">重做本轮错题（' + wrongAnswers.length + '）</button>';
    }
    if (canAgain) actions += '<button class="btn btn-soft" data-action="summary-again">再练一组</button>';
    if (s.source === 'focus') actions += '<a class="btn btn-ghost" href="#/focus" data-nav>返回重点专练</a>';
    else if (s.source === 'vocabulary') actions += '<a class="btn btn-ghost" href="#/vocabulary" data-nav>返回生词库</a>';
    else if (s.subjectId) actions += '<a class="btn btn-ghost" href="#/subject/' + encodeURIComponent(s.subjectId) + '" data-nav>返回单元列表</a>';
    if (s.source === 'wrong') actions += '<a class="btn btn-ghost" href="#/wrong" data-nav>返回错题本</a>';
    else actions += '<a class="btn btn-ghost" href="#/wrong" data-nav>打开错题本</a>';
    actions += '<a class="btn btn-ghost" href="#/dashboard" data-nav>回到总览</a>';
    const html = '<div class="quiz-summary"><div class="summary-card">' +
      '<div class="summary-top"><div class="summary-title-wrap"><div class="summary-eyebrow">ROUND COMPLETE</div><div class="summary-title">' + esc(title) + '</div><div class="summary-desc">' + esc((s.subjectName || '检测') + ' · ' + s.unitName) + ' · ' + esc(formatDateTime(new Date().toISOString())) + '</div><div class="summary-desc">' + esc(desc) + (s.masteryAwards ? ' 本轮自动移出 ' + s.masteryAwards + ' 道。' : '') + '</div></div>' +
      '<div class="summary-score">' + ring + '<div><div class="summary-score-label">正确率</div><div class="summary-score-text">' + s.correct + ' / ' + total + '</div><div class="summary-score-label" style="margin-top:4px">' + esc(modeLabel(s.mode)) + '</div></div></div></div>' +
      '<div class="summary-stats"><div class="summary-stat"><b>' + s.correct + '</b><span>答对</span></div><div class="summary-stat"><b>' + s.wrong + '</b><span>错误</span></div><div class="summary-stat"><b>' + s.fuzzy + '</b><span>模糊</span></div><div class="summary-stat"><b>' + formatTime(duration) + '</b><span>用时</span></div></div>' +
      wrongList + '<div class="summary-actions">' + actions + '</div></div></div>';
    setView(html);
  }

  function quizExit() {
    const s = quizSession;
    if (!s) return;
    if (s.finished) {
      window.location.hash = '#/dashboard';
      return;
    }
    openConfirm({
      title: '退出本轮检测？',
      message: '已作答的题目和错题记录会保留，但本轮不会生成完整的结果统计。',
      confirmLabel: '退出检测',
      cancelLabel: '继续答题',
      kicker: 'LEAVE QUIZ'
    }, function () {
      const source = s.source;
      const subjectId = s.subjectId;
      quizSession = null;
      closeModal(true);
      if (source === 'focus') window.location.hash = '#/focus';
      else if (source === 'vocabulary') window.location.hash = '#/vocabulary';
       else if (source === 'wrong') window.location.hash = '#/wrong';
      else if (source === 'due') window.location.hash = '#/dashboard';
      else if (subjectId) window.location.hash = '#/subject/' + encodeURIComponent(subjectId);
      else window.location.hash = '#/dashboard';
    });
  }

  function summaryRetryWrong() {
    const s = quizSession;
    if (!s) return;
    const qs = s.answers.filter(function (a) { return a.result !== 'correct'; }).map(function (a) { return a.q; });
    if (!qs.length) return;
    const subjectId = s.subjectId;
    startQuiz(qs, {
      subjectId: subjectId,
      subjectName: subjectId ? subjectName(subjectId) : '综合复习',
      subjectColor: s.subjectColor,
      unitId: s.unitId,
      unitName: '本轮错题',
      mode: 'retry',
      source: 'retry'
    });
  }

  function summaryAgain() {
    const s = quizSession;
    if (!s || s.source !== 'unit' || !s.unitId) return;
    const all = getModeQuestions(getUnitQuestions(s.subjectId, s.unitId), s.mode);
    if (!all.length) return;
    const n = Math.min(s.questions.length, all.length);
    startQuiz(shuffle(all).slice(0, n), {
      subjectId: s.subjectId,
      subjectName: s.subjectName,
      subjectColor: s.subjectColor,
      unitId: s.unitId,
      unitName: s.unitName,
      mode: s.mode,
      source: 'unit'
    });
  }

  function startDueReview() {
    const due = dueEntries();
    if (!due.length) {
      toast('今天没有到期复习。可以挑一个单元背新内容。', 'info');
      return;
    }
    if (due.length > 40) toast('到期复习题较多，本次先安排前 40 题；完成后可再次点击“今日复习”。', 'info', 5000);
    const selected = due.slice(0, 40);
    const qs = [];
    selected.forEach(function (ref) {
      const q = resolveQuestionRef(ref) || (state.wrong[ref.qid] && questionFromWrong(state.wrong[ref.qid]));
      if (q && q.prompt && q.answer) qs.push(cloneQuestion(q));
    });
    if (!qs.length) {
      toast('到期题目暂时无法读取，请重新启动背记站再试。', 'warn');
      return;
    }
    const subjectIds = unique(qs.map(function (q) { return q.subjectId; }).filter(Boolean));
    const sid = subjectIds.length === 1 ? subjectIds[0] : null;
    startQuiz(qs, {
      subjectId: sid,
      subjectName: sid ? subjectName(sid) : '今日复习',
      subjectColor: sid && getSubject(sid) ? getSubject(sid).color : '#c7a15a',
      unitId: null,
      unitName: '到期复习',
      mode: 'due',
      source: 'due'
    });
  }

  function startWrongReview(entries, label) {
    if (!entries || !entries.length) {
      toast('没有可重做的错题。', 'info');
      return;
    }
    const batchSize = 40;
    const chosen = entries.slice(0, batchSize);
    if (entries.length > batchSize) toast('待攻克共 ' + entries.length + ' 道，本轮先做排序靠前的 ' + batchSize + ' 道；答完可再继续。错题不会丢失。', 'info', 6500);
    const qs = chosen.map(questionFromWrong);
    const subjectIds = unique(qs.map(function (q) { return q.subjectId; }).filter(Boolean));
    const sid = subjectIds.length === 1 ? subjectIds[0] : null;
    startQuiz(qs, {
      subjectId: sid,
      subjectName: sid ? subjectName(sid) : '错题重做',
      subjectColor: sid && getSubject(sid) ? getSubject(sid).color : '#c2553f',
      unitId: null,
      unitName: label || '错题重做',
      mode: 'wrong',
      source: 'wrong'
    });
  }

  /* ---------------- Wrong book ---------------- */

  function currentWrongRedoEntries() {
    const status = uiState.wrong.status;
    if (status === 'mastered') return [];
    const filter = uiState.wrong.subject;
    const sort = uiState.wrong.sort;
    const entries = Object.keys(state.wrong).map(function (qid) {
      return Object.assign({ qid: qid }, state.wrong[qid]);
    }).filter(function (w) {
      return w && w.qid && !w.mastered && (filter === 'all' || w.subjectId === filter);
    });
    entries.sort(function (a, b) {
      if (sort === 'count') return ((b.wrongCount || 0) + (b.fuzzyCount || 0)) - ((a.wrongCount || 0) + (a.fuzzyCount || 0));
      if (sort === 'old') return String(a.lastWrongAt || '').localeCompare(String(b.lastWrongAt || ''));
      return String(b.lastWrongAt || '').localeCompare(String(a.lastWrongAt || ''));
    });
    return entries;
  }

  function wrongKindLabel(w) {
    if (w.label) return w.label;
    if (w.kind === 'self') return '自评题';
    return '输入检测';
  }

  function getVocabularyEntries() {
    return Object.keys(state.vocabulary || {}).map(function (itemId) {
      const saved = state.vocabulary[itemId] || {};
      const item = englishItemMap.get(itemId);
      return { id: itemId, saved: saved, item: item ? Object.assign({}, saved, item) : saved };
    }).filter(function (entry) { return entry.item && entry.item.word; }).sort(function (a, b) {
      return String(b.saved.addedAt || '').localeCompare(String(a.saved.addedAt || '')) || String(a.item.word).localeCompare(String(b.item.word));
    });
  }

  function getVocabularyReviewUnit() {
    const entries = getVocabularyEntries();
    return {
      id: 'en-vocab-review',
      name: '我的生词库',
      title: '我的生词库',
      group: '个人生词',
      desc: '从复习时收藏的生词中随机抽题；每词可做英译中、中译英和听音拼写。',
      items: entries.map(function (entry) { return entry.item; })
    };
  }

  function openVocabularyQuiz() {
    const unit = getVocabularyReviewUnit();
    if (!unit.items.length) {
      toast('生词库还没有单词。先到英语词卡里点“加入生词”。', 'info');
      return;
    }
    const key = unitKey('english', unit.id);
    unitQuestionCache.delete(key);
    unitQuestionCountCache.delete(key);
    openQuizSetup('english', unit.id, 'vocabulary');
  }

  function renderVocabularyBook() {
    const entries = getVocabularyEntries();
    const totalQuestions = entries.length * 3;
    let cards = '';
    entries.forEach(function (entry) {
      const item = entry.item;
      const meanings = (item.translations || []).map(function (t) {
        return '<div class="meaning-row"><span class="pos-tag">' + esc(t.type || '') + '</span><span>' + esc(t.translation || '') + '</span></div>';
      }).join('');
      const phrases = (item.phrases || []).slice(0, 3).map(function (p) {
        return '<div class="phrase-row"><b>' + esc(p.phrase || '') + '</b> — ' + esc(p.translation || '') + '</div>';
      }).join('');
      const phonetic = item.phonetic ? '<div class="word-phonetic"><span>' + (item.phoneticSource && item.phoneticSource.indexOf('dictionaryapi') >= 0 ? 'IPA补充' : '美音IPA') + '</span><b>' + esc(item.phonetic) + '</b></div>' : '<div class="word-phonetic missing"><span>音标</span><b>此词条暂无可靠匹配，点击发音可听读</b></div>';
      cards += '<article class="vocabulary-card word-card"><div class="word-top"><div class="word-identity"><div class="word-text">' + esc(item.word) + '</div>' + phonetic + '</div><div class="word-actions"><button class="word-speak" data-action="speak" data-text="' + esc(item.word) + '">▶ 发音</button><button class="vocab-toggle saved" data-action="toggle-vocabulary" data-word-id="' + esc(entry.id) + '" aria-pressed="true">✓ 移出</button></div></div>' +
        '<div class="meaning-list">' + meanings + '</div>' + (phrases ? '<div class="phrase-list">' + phrases + '</div>' : '') +
        '<div class="vocabulary-card-foot"><span>加入于 ' + esc(entry.saved.addedAt ? formatDateTime(entry.saved.addedAt) : '—') + '</span></div></article>';
    });
    const empty = '<div class="empty-state"><div class="empty-icon">✦</div><b>还没有收藏生词</b><p>背诵时遇到不熟悉的词，点英语词卡上的“＋ 生词”；之后可在这里集中复习和测试。</p><a class="btn btn-primary" href="#/subject/english" data-nav>去英语词卡</a></div>';
    const html = '<div class="vocabulary-page"><div class="page-head"><div><div class="eyebrow">PERSONAL VOCABULARY</div><h1 class="page-title-lg">我的生词库</h1><p class="page-desc">背诵时收藏不熟悉的词，集中回顾词义与搭配，再用三种题型进行检测。</p></div><div class="vocabulary-actions"><span class="badge badge-blue">' + entries.length + ' 个生词</span><button class="btn btn-primary btn-lg" data-action="vocabulary-test" ' + (entries.length ? '' : 'disabled') + '>开始测试 · ' + totalQuestions + ' 道可用</button></div></div>' +
      (entries.length ? '<div class="vocabulary-note">每个词会生成英译中（自评）、中译英和听音拼写；每轮最多可抽20道。移出后该词仍保留在英语原词表中。</div><div class="vocabulary-list">' + cards + '</div>' : empty) + '</div>';
    setView(html);
  }

  function renderWrongBook() {
    const all = Object.keys(state.wrong).map(function (qid) { return Object.assign({ qid: qid }, state.wrong[qid]); }).filter(function (w) { return w && w.qid; });
    const active = all.filter(function (w) { return !w.mastered; });
    const mastered = all.filter(function (w) { return w.mastered; });
    const status = uiState.wrong.status;
    const subjectFilter = uiState.wrong.subject;
    const sort = uiState.wrong.sort;
    let list = status === 'active' ? active : status === 'mastered' ? mastered : all;
    if (subjectFilter !== 'all') list = list.filter(function (w) { return w.subjectId === subjectFilter; });
    list.sort(function (a, b) {
      if (sort === 'count') return ((b.wrongCount || 0) + (b.fuzzyCount || 0)) - ((a.wrongCount || 0) + (a.fuzzyCount || 0));
      if (sort === 'old') return String(a.lastWrongAt || '').localeCompare(String(b.lastWrongAt || ''));
      return String(b.lastWrongAt || '').localeCompare(String(a.lastWrongAt || ''));
    });

    let subjectOptions = '<option value="all">全部科目</option>';
    SUBJECTS.forEach(function (s) {
      subjectOptions += '<option value="' + esc(s.id) + '" ' + (subjectFilter === s.id ? 'selected' : '') + '>' + esc(s.name) + '</option>';
    });
    const statusChips = [
      ['active', '待攻克', active.length],
      ['mastered', '已掌握', mastered.length],
      ['all', '全部', all.length]
    ].map(function (x) {
      return '<button class="chip ' + (status === x[0] ? 'active' : '') + '" data-action="wrong-status" data-status="' + x[0] + '">' + x[1] + ' <span class="chip-count">' + x[2] + '</span></button>';
    }).join('');

    let cards = '';
    list.forEach(function (w) {
      const subj = getSubject(w.subjectId);
      const color = subj ? subj.color : '#2e5a4d';
      const soft = subj ? subj.soft : '#eef1ef';
      const mistakes = (Number(w.wrongCount) || 0) + (Number(w.fuzzyCount) || 0);
      cards += '<div class="wrong-card ' + (w.mastered ? 'mastered' : '') + '">' +
        '<div class="wrong-card-head"><div><div class="wrong-card-labels"><span class="badge" style="background:' + esc(soft) + ';color:' + esc(color) + '">' + esc(w.subjectName || subjectName(w.subjectId)) + '</span><span class="badge badge-soft">' + esc(wrongKindLabel(w)) + '</span>' + (w.mastered ? '<span class="badge badge-green">已掌握</span>' : '<span class="badge badge-red">待攻克</span>') + '</div>' +
        '<div class="wrong-card-title">' + esc(w.unitName || '') + (w.itemTitle && w.itemTitle !== w.unitName ? ' · ' + esc(w.itemTitle) : '') + '</div>' +
        '<div class="wrong-meta">错误 / 模糊共 ' + mistakes + ' 次 · 最近 ' + esc(formatDateTime(w.lastWrongAt)) + (w.correctStreak ? ' · 已连续答对 ' + w.correctStreak + ' 次' : '') + '</div></div></div>' +
        '<div class="wrong-prompt">' + renderPromptText(w.prompt || '', w.subjectId) + '</div>' +
        '<details class="wrong-answer"><summary>先闭卷回忆，再展开答案与辨析</summary><div><b>参考答案：</b>' + renderPromptText(w.answer || '', w.subjectId) + '</div>' + (w.explain ? '<div class="wrong-explain">' + renderPromptText(w.explain, w.subjectId) + '</div>' : '') + '</details>' +
        '<div class="wrong-stats"><span>错误 <b>' + (w.wrongCount || 0) + '</b> 次</span><span>模糊 <b>' + (w.fuzzyCount || 0) + '</b> 次</span><span>首次记录 <b>' + esc(formatDateTime(w.firstWrongAt)) + '</b></span></div>' +
        '<div class="wrong-actions"><button class="btn btn-primary" data-action="wrong-redo-one" data-qid="' + esc(w.qid) + '">重做这道</button>' +
        (w.mastered ? '<button class="btn btn-ghost" data-action="wrong-reopen" data-qid="' + esc(w.qid) + '">重新加入错题本</button>' : '<button class="btn btn-ghost" data-action="wrong-master" data-qid="' + esc(w.qid) + '">标记已掌握</button>') +
        '</div></div>';
    });
    if (!cards) {
      const title = status === 'mastered' ? '还没有已经攻克的错题' : status === 'all' ? '错题本还是空的' : '没有待攻克的错题';
      const desc = status === 'mastered' ? '在错误状态下连续答对 2 次，或手动标记“已掌握”后，会出现在这里。' : '检测中答错或答“有点模糊”的题会自动收进错题本。先去背一轮，再来这里回炉吧。';
      cards = '<div class="empty-state"><div class="empty-icon">✓</div><b>' + title + '</b><p>' + desc + '</p><a class="btn btn-soft" href="#/dashboard" data-nav>去选一科</a></div>';
    }
    const activeFiltered = active.filter(function (w) { return subjectFilter === 'all' || w.subjectId === subjectFilter; });
    const redoBatchCount = status === 'mastered' ? 0 : activeFiltered.length;
    const html = '<div class="page-head"><div><div class="eyebrow">WRONG BOOK</div><div class="page-title-lg">错题本</div><div class="page-desc">错题和“有点模糊”的题会自动收集。重做前先遮住答案回忆，完成后再看辨析；连续答对 2 次自动移出。所有记录都留在本机。</div></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn btn-ghost" href="#/stats" data-nav>学习统计</a>' + (redoBatchCount ? '<button class="btn btn-primary" data-action="wrong-redo-all">按当前排序重做待攻克错题（' + redoBatchCount + '）</button>' : '') + '</div></div>' +
      '<div class="wrong-layout"><div class="card card-pad"><div class="wrong-toolbar"><div class="wrong-toolbar-left"><div class="chip-row">' + statusChips + '</div></div><div class="wrong-toolbar-right"><select class="select" id="wrongSubject" aria-label="按科目筛选">' + subjectOptions + '</select><select class="select" id="wrongSort" aria-label="排序方式"><option value="recent" ' + (sort === 'recent' ? 'selected' : '') + '>最近错误优先</option><option value="count" ' + (sort === 'count' ? 'selected' : '') + '>错误次数优先</option><option value="old" ' + (sort === 'old' ? 'selected' : '') + '>最久没做优先</option></select></div></div>' +
      '<div class="wrong-count-line" style="margin-top:12px">当前显示 ' + list.length + ' 道 · 待攻克 ' + active.length + ' 道 · 已掌握 ' + mastered.length + ' 道</div></div>' +
      '<div class="wrong-list">' + cards + '</div></div>';
    setView(html);
    refreshMeta();
  }

  /* ---------------- Stats ---------------- */

  function renderStats() {
    const gs = globalStats();
    const subjectBars = SUBJECTS.map(function (s) {
      const sp = subjectProgress(s.id);
      const bar = percent(sp.attemptedQuestions, sp.totalQuestions);
      return '<div class="subject-bar-row" style="--dot:' + esc(s.color) + '"><div class="subject-bar-label"><span class="left"><span class="subject-bar-dot" style="--dot:' + esc(s.color) + '"></span>' + esc(s.name) + '</span><span class="subject-bar-value">已练 ' + sp.attemptedQuestions + ' / ' + sp.totalQuestions + ' · 正确率 ' + sp.accuracy + '%</span></div>' +
        '<div class="subject-bar-track"><div class="subject-bar-fill" style="width:' + bar + '%"></div></div>' +
        '<div class="subject-bar-foot"><span>已背 ' + sp.studiedUnits + ' / ' + sp.totalUnits + ' 单元</span><span>错题 ' + sp.wrongActive + '</span></div></div>';
    }).join('');

    const days = [];
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const start = new Date(todayStart);
    start.setDate(start.getDate() - (todayStart.getDay() + 77));
    for (let i = 0; i < 84; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const key = dateKey(d);
      const attempts = state.daily[key] ? (Number(state.daily[key].attempts) || 0) : 0;
      days.push({ key: key, date: d, attempts: attempts, future: d.getTime() > todayStart.getTime() });
    }
    const heat = days.map(function (x) {
      const lvl = !x.attempts ? '' : x.attempts < 10 ? 'l1' : x.attempts < 25 ? 'l2' : x.attempts < 50 ? 'l3' : 'l4';
      return '<div class="heat-cell ' + lvl + (x.future ? ' future' : '') + '" title="' + x.key + ' · ' + x.attempts + ' 题"></div>';
    }).join('');

    const weakMap = {};
    Object.keys(state.wrong).forEach(function (qid) {
      const w = state.wrong[qid];
      if (!w || w.mastered) return;
      const k = (w.subjectId || '') + '|' + (w.unitId || '');
      if (!weakMap[k]) weakMap[k] = { count: 0, subjectName: w.subjectName || subjectName(w.subjectId), unitName: w.unitName || '未命名单元' };
      weakMap[k].count++;
    });
    const weak = Object.keys(weakMap).map(function (k) { return weakMap[k]; }).sort(function (a, b) { return b.count - a.count; }).slice(0, 6);
    const weakHtml = weak.length ? '<div class="weak-list">' + weak.map(function (w) {
      return '<div class="weak-item"><div class="weak-main"><div class="weak-name">' + esc(w.subjectName) + ' · ' + esc(w.unitName) + '</div><div class="weak-meta">待攻克错题 / 模糊题</div></div><div class="weak-count">' + w.count + '<small> 题</small></div></div>';
    }).join('') + '</div>' : '<div class="empty-state" style="padding:24px 14px"><div class="empty-icon">✓</div><b>没有待攻克的薄弱单元</b><p>继续保持。</p></div>';

    const recent = (state.sessions || []).slice(0, 8).map(function (ss) {
      const acc = percent(ss.correct, ss.total);
      const tone = acc >= 85 ? 'good' : acc >= 60 ? 'mid' : 'bad';
      return '<div class="recent-item"><span class="recent-dot" style="--accent:' + esc((getSubject(ss.subjectId) || {}).color || '#c7a15a') + '"></span><div class="recent-main"><div class="recent-title">' + esc(ss.subjectName || '') + ' · ' + esc(ss.unitName || '') + '</div><div class="recent-meta">' + esc(formatDateTime(ss.date)) + ' · ' + esc(modeLabel(ss.mode)) + ' · ' + esc(formatTime(ss.seconds)) + '</div></div><div class="recent-score ' + tone + '">' + acc + '%</div></div>';
    }).join('');
    const recentHtml = recent ? '<div class="recent-list">' + recent + '</div>' : '<div class="empty-state" style="padding:26px 16px"><b>还没有检测记录</b><p>完成第一组检测后，这里会出现历史。</p></div>';

    const html = '<div class="page-head"><div><div class="eyebrow">LEARNING ANALYTICS</div><div class="page-title-lg">学习统计</div><div class="page-desc">这些数据全部来自本机进度文件，用来回答三个问题：背了多少、记得多牢、哪些题还需要回炉。</div></div><a class="btn btn-ghost" href="#/wrong" data-nav>查看错题本</a></div>' +
      '<div class="stats-grid"><div class="stat-big"><div class="label">累计答题</div><div class="value">' + gs.attempts + '<small> 题</small></div><div class="sub">正确 ' + gs.correct + ' 题</div></div>' +
      '<div class="stat-big"><div class="label">累计正确率</div><div class="value">' + gs.accuracy + '<small>%</small></div><div class="sub">包含自评与固定答案</div></div>' +
      '<div class="stat-big"><div class="label">已攻克错题</div><div class="value">' + gs.masteredWrong + '<small> 题</small></div><div class="sub">待攻克 ' + gs.activeWrong + ' 题</div></div>' +
      '<div class="stat-big"><div class="label">累计学习时长</div><div class="value" style="font-size:23px">' + formatMinutes(gs.studySeconds) + '</div><div class="sub">连续学习 ' + gs.streak + ' 天</div></div></div>' +
      '<div class="stats-two-col"><div class="stats-card"><div class="stats-card-title">四科掌握进度</div><div class="stats-card-sub">“已练”按尝试过的不同题目数统计；正确率按累计作答次数统计。</div><div class="subject-bars">' + subjectBars + '</div></div>' +
      '<div class="stats-card"><div class="stats-card-title">最近 12 周学习热力</div><div class="stats-card-sub">颜色越深，当天完成的检测题越多。</div><div class="heatmap-wrap"><div class="heatmap">' + heat + '</div><div class="heat-days"><span>12 周前</span><span>今天</span></div></div><div class="heat-legend"><span>少</span><span class="heat-cell"></span><span class="heat-cell l1"></span><span class="heat-cell l2"></span><span class="heat-cell l3"></span><span class="heat-cell l4"></span><span>多</span></div></div></div>' +
      '<div class="stats-two-col" style="margin-top:16px"><div class="stats-card"><div class="stats-card-title">最需要回炉的单元</div><div class="stats-card-sub">按待攻克错题数量排序。</div>' + weakHtml + '</div>' +
      '<div class="stats-card"><div class="stats-card-title">最近检测</div><div class="stats-card-sub">最近 8 组检测记录。</div>' + recentHtml + '</div></div>';
    setView(html);
  }

  /* ---------------- Settings ---------------- */

  function isHostedWebMode() {
    const host = String(window.location.hostname || '').toLowerCase();
    return window.location.protocol === 'https:' && host !== 'localhost' && host !== '127.0.0.1';
  }

  function renderSettings() {
    const isServer = storageMode === 'server';
    const isHostedWeb = isHostedWebMode();
    const gs = globalStats();
    const settings = state.settings;
    const goalOptions = [10, 15, 20, 30, 50].map(function (n) {
      return '<option value="' + n + '" ' + (Number(settings.dailyGoal) === n ? 'selected' : '') + '>' + n + ' 题</option>';
    }).join('');
    const sourceGroups = {};
    (BANK.sources || []).forEach(function (src) {
      const group = src.use || '其他资料';
      if (!sourceGroups[group]) sourceGroups[group] = [];
      sourceGroups[group].push(src);
    });
    const sourceGroupNames = Object.keys(sourceGroups).sort(function (a, b) {
      const rank = function (x) { return x.indexOf('陕西') >= 0 || x.indexOf('政策') >= 0 ? 0 : x.indexOf('教材') >= 0 ? 1 : x.indexOf('高频') >= 0 ? 2 : 3; };
      return rank(a) - rank(b) || a.localeCompare(b, 'zh-CN');
    });
    const sourcesHtml = sourceGroupNames.map(function (group) {
      const rows = sourceGroups[group].map(function (src) {
        return '<div class="source-item"><div class="source-name">' + esc(src.name) + '</div>' + (src.url ? '<a class="source-url" href="' + esc(src.url) + '" target="_blank" rel="noopener">查看来源 ↗</a>' : '') +
          '<div class="source-meta">' + esc(src.license || '') + '</div></div>';
      }).join('');
      return '<details class="source-group"><summary><b>' + esc(group) + '</b><span>' + sourceGroups[group].length + ' 条来源</span></summary><div class="source-group-list">' + rows + '</div></details>';
    }).join('');

    const html = '<div class="page-head"><div><div class="eyebrow">LOCAL FIRST</div><div class="page-title-lg">数据与设置</div><div class="page-desc">' + (isServer ? '所有学习数据保存在本机 D:\\gkbs\\data\\progress.json，不登录、不上传。' : isHostedWeb ? '网页模式下数据只保存在当前浏览器，不上传或跨设备同步；清理浏览数据前请下载备份。' : '当前未连接本地服务，学习记录暂存在浏览器缓存中。') + '</div></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-primary" data-action="settings-save-now">立即保存</button><a class="btn btn-ghost" href="#/dashboard" data-nav>回到总览</a></div></div>' +
      '<div class="settings-grid">' +
      '<div class="settings-card" style="grid-column:1/-1"><div class="settings-card-title">本地存储</div><div class="settings-card-sub">' + (isServer ? '本应用断网可用，进度写入本机D盘JSON。' : isHostedWeb ? 'GitHub Pages网页模式：进度只写入当前浏览器的localStorage，GitHub看不到也不会同步。请定期下载备份JSON。' : '未连接本地服务时，进度暂存在当前浏览器；启动Windows版后会写入本机JSON。') + '</div>' +
      '<div class="data-status"><div class="data-status-item ' + (isServer ? 'online' : 'offline') + '"><span>当前存储方式</span><b>' + (isServer ? '本地服务 · 正常' : isHostedWeb ? '网页模式 · 当前浏览器' : '浏览器缓存 · 未连接本地服务') + '</b></div>' +
      '<div class="data-status-item"><span>进度文件</span><b>' + (isServer ? 'D:\\gkbs\\data\\progress.json' : isHostedWeb ? '当前域名的浏览器localStorage' : '请用启动脚本重新打开') + '</b></div>' +
      '<div class="data-status-item"><span>最后保存</span><b>' + esc(formatDateTime(state.updatedAt)) + '</b></div>' +
      '<div class="data-status-item"><span>当前数据规模</span><b>' + gs.attempts + ' 次答题 · ' + gs.activeWrong + ' 道待攻克错题</b></div></div>' +
      '<div class="settings-actions"><button class="btn btn-soft" data-action="settings-backup">' + (isServer ? '生成备份到 D 盘' : '下载备份 JSON') + '</button><button class="btn btn-ghost" data-action="settings-download">下载备份 JSON</button>' + (isServer ? '<button class="btn btn-ghost" data-action="settings-open-folder">打开数据文件夹</button>' : '') + '<button class="btn btn-ghost" data-action="settings-import">导入进度</button><input type="file" id="importFile" accept=".json,application/json" class="hidden"></div>' +
      '<div class="modal-note">' + (isServer ? '自动备份：服务端每天第一次写入前，会在D盘data\\backups留存一份当日快照。所有进度文件都是普通JSON。' : isHostedWeb ? 'GitHub Pages不会在服务器上保存或备份你的学习数据；请定期点击“下载备份JSON”保存到自己的设备。' : '浏览器缓存模式没有服务器自动备份；请定期下载备份JSON。') + '</div></div>' +
      '<div class="settings-card"><div class="settings-card-title">学习偏好</div><div class="settings-card-sub">这些设置会影响每日目标、错题自动移出和背诵时的默认行为。</div>' +
      '<div class="settings-row"><div><div class="settings-label">每日目标</div><div class="settings-help">只影响首页的今日进度环，不会强制限制你多练。</div></div><div class="settings-control"><select class="select" id="settingDailyGoal">' + goalOptions + '</select></div></div>' +
      '<div class="settings-row"><div><div class="settings-label">连续答对 2 次自动移出错题本</div><div class="settings-help">关闭后，错题会一直保留在“待攻克”，需要你手动标记已掌握。</div></div><div class="settings-control"><label class="switch"><input type="checkbox" id="settingAutoMaster" ' + (settings.autoMaster ? 'checked' : '') + '><span class="switch-slider"></span></label></div></div>' +
      '<div class="settings-row"><div><div class="settings-label">背诵时默认开启“遮挡回忆”</div><div class="settings-help">下次打开任意背诵单元时，默认先遮住内容，点击卡片再显示。</div></div><div class="settings-control"><label class="switch"><input type="checkbox" id="settingRecallDefault" ' + (settings.recallDefault ? 'checked' : '') + '><span class="switch-slider"></span></label></div></div>' +
      '<div class="settings-row"><div><div class="settings-label">英语语音语速</div><div class="settings-help">用于“听音拼写”和单词发音。如果电脑没有英文语音，听写模式仍可改用中译英。</div></div><div class="settings-control"><input class="range" type="range" id="settingTtsRate" min="0.6" max="1.2" step="0.05" value="' + Number(settings.ttsRate).toFixed(2) + '"><span class="range-value" id="ttsRateValue">' + Number(settings.ttsRate).toFixed(2) + '×</span></div></div>' +
      '<div class="settings-row"><div><div class="settings-label">重新查看使用引导</div><div class="settings-help">再看一遍“先背 → 检测 → 错题回炉”的说明。</div></div><div class="settings-control"><button class="btn btn-soft btn-sm" data-action="settings-onboard">打开引导</button></div></div></div>' +
      '<div class="settings-card"><div class="settings-card-title">数据安全</div><div class="settings-card-sub">你可以把进度 JSON 复制到 U 盘或另一台电脑，再通过“导入进度”恢复。</div>' +
      '<div class="about-text">' + (isServer ? '<p><b>进度文件：</b>D:\\gkbs\\data\\progress.json</p><p><b>自动备份：</b>D:\\gkbs\\data\\backups\\</p><p><b>题库文件：</b>D:\\gkbs\\app\\data\\bank.js</p>' : isHostedWeb ? '<p><b>进度保存：</b>当前浏览器localStorage；网页模式不读取或写入GitHub服务器上的个人进度。</p>' : '<p><b>进度保存：</b>当前浏览器缓存。</p>') + '<p><b>题库与源文件：</b>见仓库 app/data 和 source-data 目录。</p></div>' +
      '<div class="danger-zone"><div class="danger-title">危险操作</div><div class="settings-actions"><button class="btn btn-danger" data-action="settings-reset">重置全部学习进度</button>' + (isServer ? '<button class="btn btn-danger" data-action="settings-stop-service">停止本地服务</button>' : '') + '</div></div>' +
      (isServer ? '<div class="modal-note">“停止本地服务”只关闭后台服务，不会删除任何数据。之后需要重新双击启动脚本。</div>' : isHostedWeb ? '<div class="modal-note">网页版没有本地服务进程；重置操作只清除此浏览器中的数据。</div>' : '') + '</div>' +
      '<div class="settings-card" style="grid-column:1/-1"><div class="settings-card-title">资料来源与适用范围</div><div class="settings-card-sub">按陕西官方学业水平考试办法，化学/生物选择性考试范围为必修+选择性必修。语文页面的60篇是课标分组形成的优先背记组，不是单独发布的陕西排他性必考目录；开放题还可能联系课内外积累。下方来源已按用途折叠，重点卡上的题干和辨析为重新编写。</div>' +
      '<div class="source-list">' + sourcesHtml + '</div>' +
      '<div class="modal-note">详细许可与署名见 <a class="link-btn" href="licenses/THIRD_PARTY_NOTICES.md" target="_blank" rel="noopener">licenses/THIRD_PARTY_NOTICES.md</a>。题库用于个人学习；如用于公开分发，请保留原项目的署名与许可声明。</div></div>' +
      '<div class="settings-card"><div class="settings-card-title">这个站点是怎么设计出来的</div><div class="settings-card-sub">借鉴成熟学习产品的有效做法，而不是复制界面。</div>' +
      '<div class="about-text"><p><b>一条背记循环：</b>先读懂原文/概念 → 遮住答案主动回忆 → 做一题短测 → 查看辨析并纠错 → 到期后换一道提示再回忆。记忆卡故意把答案收起来，先想再展开。</p><p><b>反馈不只判对错：</b>固定答案立即指出标准答案和辨析；开放题先自评，再看参考要点。错题与模糊题保留为后续回忆材料。</p><p><b>间隔安排：</b>系统当前按 1、2、4、7、15、30 天的内部日程重新安排；这是本应用的复习规则，不是陕西考试院或某个研究承诺的最佳间隔。到期后尽量先回忆，再查看答案。</p><p><b>公式排版：</b>离线支持常用 LaTeX：数学块可用 $...$ 或 \\( ... \\)，支持上下标、分式、根号和常见希腊字母；化学式会自动把数字和电荷排成下标/上标。化学输入框下方会实时显示排版预览，提交比对仍使用原始规范答案。</p><p><b>资料边界：</b>官方文件用于确定考试制度/范围；真题评析是具体实例；教辅用于组织练习角度。应用显示的主次只是背记路线，不是考频预测。</p><p><b>本地优先：</b>没有账号、没有云同步，学习记录写入 D 盘 JSON。</p></div></div>' +
      '<div class="settings-card"><div class="settings-card-title">键盘快捷键</div><div class="settings-card-sub">熟练后可以更接近“听写”的节奏。</div><div class="shortcut-list">' +
      '<div class="shortcut-row"><span>提交固定答案</span><span class="keys"><span class="kbd">Enter</span></span></div>' +
      '<div class="shortcut-row"><span>自评模式看参考答案</span><span class="keys"><span class="kbd">Ctrl</span>+<span class="kbd">Enter</span></span></div>' +
      '<div class="shortcut-row"><span>自评：答对 / 模糊 / 没答出来</span><span class="keys"><span class="kbd">1</span><span class="kbd">2</span><span class="kbd">3</span></span></div>' +
      '<div class="shortcut-row"><span>进入下一题（结果页）</span><span class="keys"><span class="kbd">Enter</span></span></div>' +
      '<div class="shortcut-row"><span>关闭弹窗</span><span class="keys"><span class="kbd">Esc</span></span></div>' +
      '</div></div>' +
      '</div>';
    setView(html);
  }

  function downloadState() {
    if (storageMode === 'server') {
      window.location.href = '/api/export';
      return;
    }
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    const d = new Date();
    a.href = URL.createObjectURL(blob);
    a.download = 'gkbs-progress-' + dateKey(d).replace(/-/g, '') + '.json';
    document.body.appendChild(a);
    a.click();
    window.setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  async function backupToDisk() {
    if (storageMode !== 'server') {
      downloadState();
      return;
    }
    try {
      const res = await fetch('/api/backup', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || ('HTTP ' + res.status));
      toast('已生成备份：' + (data.path || 'D:\\gkbs\\data\\backups'), 'success', 5000);
    } catch (e) {
      toast('生成备份失败：' + e.message, 'error');
    }
  }

  function handleImportFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        if (!parsed || typeof parsed !== 'object' || (!parsed.questions && !parsed.settings && !parsed.version)) {
          throw new Error('不是背记站的进度文件');
        }
        modalImport = parsed;
        const qCount = parsed.questions ? Object.keys(parsed.questions).length : 0;
        const wCount = parsed.wrong ? Object.keys(parsed.wrong).length : 0;
        openConfirm({
          title: '导入并覆盖当前进度？',
          message: '文件：' + file.name + '\n包含 ' + qCount + ' 条答题记录、' + wCount + ' 条错题记录。\n导入后会替换当前进度，建议先点击“下载备份 JSON”留底。',
          confirmLabel: '导入并覆盖',
          cancelLabel: '取消',
          kicker: 'IMPORT PROGRESS'
        }, function () {
          state = normalizeState(modalImport);
          modalImport = null;
          unitAttemptedCache = { stamp: 0, map: null };
          saveState(true);
          closeModal(true);
          if (window.location.hash === '#/dashboard') onRoute();
          else window.location.hash = '#/dashboard';
          toast('进度已导入。', 'success');
        });
      } catch (e) {
        toast('导入失败：' + e.message, 'error');
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  let modalImport = null;

  /* ---------------- Event handlers ---------------- */

  function onDocumentClick(e) {
    const backdrop = e.target.closest ? e.target.closest('.modal-backdrop') : null;
    if (backdrop && e.target === backdrop) {
      if (modalState && modalState.type !== 'onboard') closeModal();
      return;
    }

    const nav = e.target.closest ? e.target.closest('a[data-nav]') : null;
    if (nav) {
      if (quizSession && !quizSession.finished) {
        e.preventDefault();
        const href = nav.getAttribute('href');
        openConfirm({
          title: '离开本轮检测？',
          message: '本轮还没有完成。已答题目和错题会保留，但不会得到完整的本轮结果。',
          confirmLabel: '离开检测',
          cancelLabel: '继续答题',
          kicker: 'LEAVE QUIZ'
        }, function () {
          quizSession = null;
          closeModal(true);
          if (href) window.location.hash = href;
        });
        return;
      }
      closeSidebar();
      return;
    }

    if (e.target.closest && e.target.closest('.memory-deck')) return;
    const revealItem = e.target.closest ? e.target.closest('.study-item[data-action="reveal-card"]') : null;
    if (revealItem && studySession && studySession.recall && !e.target.closest('button, a, summary, input, textarea, select, label')) {
      if (!revealItem.classList.contains('revealed')) revealItem.classList.add('revealed');
      return;
    }

    const el = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!el) return;
    if (el.classList.contains('modal-backdrop')) return;
    const action = el.getAttribute('data-action');
    switch (action) {
      case 'open-sidebar':
        openSidebar();
        break;
      case 'close-sidebar':
        closeSidebar();
        break;
      case 'jump-subjects':
        if (document.getElementById('subjects')) {
          document.getElementById('subjects').scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
          window.location.hash = '#/dashboard';
        }
        break;
      case 'start-due':
        startDueReview();
        break;
      case 'start-focus':
        startFocusQuiz(el.getAttribute('data-subject'), el.getAttribute('data-level') || 'primary');
        break;
      case 'subject-group': {
        const sid = el.getAttribute('data-subject');
        uiState.subjectGroup[sid] = el.getAttribute('data-group') || 'all';
        uiState.subjectLimit[sid] = 24;
        if (currentRouteName === 'subject' && currentSubjectId === sid) renderSubject(sid);
        refreshMeta();
        break;
      }
      case 'subject-more': {
        const sid = el.getAttribute('data-subject');
        uiState.subjectLimit[sid] = (uiState.subjectLimit[sid] || 24) + 24;
        if (currentRouteName === 'subject' && currentSubjectId === sid) renderSubject(sid);
        break;
      }
      case 'direct-quiz': {
        const sid = el.getAttribute('data-subject');
        const uid = el.getAttribute('data-unit');
        if (!state.studied[unitKey(sid, uid)]) {
          toast('先完成这一单元的背诵，再直接检测。', 'info');
          break;
        }
        openQuizSetup(sid, uid, 'direct');
        break;
      }
      case 'toggle-recall':
        if (studySession) {
          studySession.recall = !studySession.recall;
          renderStudy(studySession.subjectId, studySession.unitId);
          refreshMeta();
        }
        break;
      case 'open-quiz-setup':
        if (studySession) openQuizSetup(studySession.subjectId, studySession.unitId, 'study');
        break;
      case 'speak':
        speakText(el.getAttribute('data-text'));
        break;
      case 'vocabulary-test':
        openVocabularyQuiz();
        break;
      case 'toggle-vocabulary': {
        const itemId = el.getAttribute('data-word-id') || '';
        const item = englishItemMap.get(itemId);
        if (!item) {
          toast('没有找到这个英语词条，请返回英语列表刷新。', 'warn');
          break;
        }
        let saved = false;
        if (state.vocabulary[itemId]) {
          delete state.vocabulary[itemId];
          toast('已从生词库移出：' + item.word, 'info');
        } else {
          state.vocabulary[itemId] = {
            itemId: itemId,
            word: item.word,
            phonetic: item.phonetic || '',
            phoneticDialect: item.phoneticDialect || '',
            translations: item.translations || [],
            phrases: item.phrases || [],
            sourceUnitId: englishWordUnitMap.get(String(item.word).toLowerCase()) || '',
            addedAt: new Date().toISOString()
          };
          saved = true;
          toast('已加入生词库：' + item.word, 'success');
        }
        const reviewKey = unitKey('english', 'en-vocab-review');
        unitQuestionCache.delete(reviewKey);
        unitQuestionCountCache.delete(reviewKey);
        saveState();
        refreshMeta();
        if (currentRouteName === 'vocabulary') {
          renderVocabularyBook();
        } else {
          el.classList.toggle('saved', saved);
          el.setAttribute('aria-pressed', saved ? 'true' : 'false');
          el.innerHTML = saved ? '✓ 已加入' : '＋ 生词';
        }
        break;
      }
      case 'speak-q':
        if (quizSession && !quizSession.finished) {
          const cq = quizSession.questions[quizSession.index];
          if (cq) speakText(cq.ttsText || cq.tts);
        }
        break;
      case 'setup-mode':
        if (setupState) {
          setupState.mode = el.getAttribute('data-mode') || 'mix';
          const total = getModeQuestions(getUnitQuestions(setupState.subjectId, setupState.unitId), setupState.mode).length;
          if (setupState.count !== 'all' && setupState.count > total) setupState.count = defaultCount(total);
          renderSetupModal();
        }
        break;
      case 'setup-count':
        if (setupState) {
          const val = el.getAttribute('data-count');
          setupState.count = val === 'all' ? 'all' : Number(val);
          renderSetupModal();
        }
        break;
      case 'start-unit-quiz':
        startQuizFromSetup();
        break;
      case 'close-modal':
        closeModal();
        break;
      case 'modal-backdrop':
        break;
      case 'onboard-done':
        markOnboarded();
        break;
      case 'confirm-ok': {
        const fn = pendingConfirm;
        pendingConfirm = null;
        closeModal(true);
        if (fn) fn();
        break;
      }
      case 'quiz-submit':
        submitFixedQuiz(false);
        break;
      case 'quiz-skip':
        submitFixedQuiz(true);
        break;
      case 'quiz-reveal':
        revealSelfQuiz();
        break;
      case 'quiz-self':
        evaluateSelfQuiz(el.getAttribute('data-result'));
        break;
      case 'quiz-next':
        nextQuizQuestion();
        break;
      case 'quiz-exit':
        quizExit();
        break;
      case 'summary-retry-wrong':
        summaryRetryWrong();
        break;
      case 'summary-again':
        summaryAgain();
        break;
      case 'wrong-status':
        uiState.wrong.status = el.getAttribute('data-status') || 'active';
        renderWrongBook();
        break;
      case 'wrong-redo-all': {
        startWrongReview(currentWrongRedoEntries(), '按当前排序重做');
        break;
      }
      case 'wrong-redo-one': {
        const qid = el.getAttribute('data-qid');
        const w = state.wrong[qid];
        if (w) startWrongReview([Object.assign({ qid: qid }, w)], '错题重做');
        break;
      }
      case 'wrong-master': {
        const qid = el.getAttribute('data-qid');
        const w = state.wrong[qid];
        if (w) {
          w.mastered = true;
          w.masteredAt = new Date().toISOString();
          w.correctStreak = Math.max(2, Number(w.correctStreak) || 0);
          saveState();
          renderWrongBook();
          refreshMeta();
          toast('已标记为掌握。', 'success');
        }
        break;
      }
      case 'wrong-reopen': {
        const qid = el.getAttribute('data-qid');
        const w = state.wrong[qid];
        if (w) {
          w.mastered = false;
          w.masteredAt = null;
          w.correctStreak = 0;
          saveState();
          renderWrongBook();
          refreshMeta();
          toast('已重新加入错题本。', 'info');
        }
        break;
      }
      case 'settings-save-now':
        saveState(true).then(function () { toast('已请求保存。', 'success'); });
        break;
      case 'settings-backup':
        backupToDisk();
        break;
      case 'settings-download':
        downloadState();
        break;
      case 'settings-open-folder':
        fetch('/api/open-folder', { method: 'POST' }).then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          toast('已打开 D:\\gkbs\\data 文件夹。', 'success');
        }).catch(function () {
          toast('无法打开文件夹，请手动前往 D:\\gkbs\\data。', 'warn');
        });
        break;
      case 'settings-import':
        { const inp = document.getElementById('importFile'); if (inp) inp.click(); }
        break;
      case 'settings-reset':
        openConfirm({
          title: '重置全部学习进度？',
          message: '这会清空答题记录、错题本、已背标记、学习统计和检测历史。题库本身不会受影响。\n\n此操作不可恢复，建议先下载一份备份 JSON。',
          confirmLabel: '确认清空',
          cancelLabel: '保留进度',
          kicker: 'RESET ALL PROGRESS'
        }, function () {
          state = defaultState();
          state.settings.onboarded = true;
          unitAttemptedCache = { stamp: 0, map: null };
          saveState(true);
          closeModal(true);
          if (window.location.hash === '#/dashboard') onRoute();
          else window.location.hash = '#/dashboard';
          toast('学习进度已重置。', 'success');
        });
        break;
      case 'settings-stop-service':
        openConfirm({
          title: '停止本地服务？',
          message: '停止后，D:\\gkbs\\data\\progress.json 将暂时无法继续写入；当前页面还保留在浏览器里。\n\n数据不会被删除。重新使用时双击“启动高考背记站.bat”。',
          confirmLabel: '停止服务',
          cancelLabel: '继续使用',
          kicker: 'STOP LOCAL SERVER'
        }, function () {
          fetch('/api/shutdown', { method: 'POST' }).then(function () {
            storageMode = 'local';
            setSaveStatus('offline');
            renderSettings();
            refreshMeta();
            toast('本地服务已停止。重新使用请双击启动脚本。', 'warn', 6000);
          }).catch(function () {
            toast('停止失败，请直接关闭启动脚本对应的后台进程。', 'error');
          });
        });
        break;
      case 'settings-onboard':
        onboardShownThisLoad = true;
        showOnboarding();
        break;
      default:
        break;
    }
  }

  function applySubjectSearch(target) {
    const sid = currentSubjectId;
    if (!target || !sid || currentRouteName !== 'subject') return;
    uiState.subjectSearch[sid] = target.value;
    uiState.subjectLimit[sid] = 24;
    uiState.focusSearch = sid;
    window.clearTimeout(subjectSearchTimers[sid]);
    subjectSearchTimers[sid] = window.setTimeout(function () {
      if (currentRouteName === 'subject' && currentSubjectId === sid) renderSubject(sid);
    }, 120);
  }

  function onDocumentCompositionEnd(e) {
    const target = e.target;
    if (target && target.id === 'subjectSearch') applySubjectSearch(target);
  }

  function onDocumentInput(e) {
    const target = e.target;
    if (!target || !target.id) return;
    if (target.id === 'subjectSearch') {
      if (e.isComposing) {
        // Keep the in-progress value for the input element, but wait for
        // compositionend so the final committed Chinese text is filtered once.
        const sid = currentSubjectId;
        if (sid && currentRouteName === 'subject') uiState.subjectSearch[sid] = target.value;
        return;
      }
      applySubjectSearch(target);
      return;
    }
    if (target.id === 'quizInput' || target.id === 'quizTextarea') {
      if (quizSession) quizSession.input = target.value;
      const activeQuestion = quizSession && quizSession.questions[quizSession.index];
      const preview = document.getElementById('mathInputPreview');
      if (preview && activeQuestion && activeQuestion.subjectId === 'chemistry') {
        preview.innerHTML = String(target.value || '').trim() ? renderPromptText(target.value, activeQuestion.subjectId) : '<span class="math-preview-empty">填写后显示规范下标 / 上标</span>';
      }
      return;
    }
    if (target.id === 'settingTtsRate') {
      const v = document.getElementById('ttsRateValue');
      if (v) v.textContent = Number(target.value).toFixed(2) + '×';
    }
  }

  function onDocumentChange(e) {
    const target = e.target;
    if (!target) return;
    switch (target.id) {
      case 'subjectSearch':
        applySubjectSearch(target);
        break;
      case 'wrongSubject':
        uiState.wrong.subject = target.value;
        renderWrongBook();
        break;
      case 'wrongSort':
        uiState.wrong.sort = target.value;
        renderWrongBook();
        break;
      case 'settingDailyGoal':
        state.settings.dailyGoal = Number(target.value) || 20;
        saveState();
        refreshMeta();
        toast('每日目标已设为 ' + state.settings.dailyGoal + ' 题。', 'success');
        break;
      case 'settingAutoMaster':
        state.settings.autoMaster = !!target.checked;
        saveState();
        toast(state.settings.autoMaster ? '已开启：连续答对 2 次自动移出错题本。' : '已关闭自动移出，错题需要手动标记。', 'info');
        break;
      case 'settingRecallDefault':
        state.settings.recallDefault = !!target.checked;
        saveState();
        break;
      case 'settingTtsRate': {
        state.settings.ttsRate = Math.min(1.2, Math.max(0.6, Number(target.value) || 0.9));
        saveState();
        const v = document.getElementById('ttsRateValue');
        if (v) v.textContent = state.settings.ttsRate.toFixed(2) + '×';
        break;
      }
      case 'importFile':
        if (target.files && target.files[0]) handleImportFile(target.files[0]);
        target.value = '';
        break;
      default:
        break;
    }
  }

  function onDocumentKeydown(e) {
    if (e.key === 'Escape') {
      if (modalState && modalState.type !== 'onboard') {
        closeModal();
        return;
      }
      closeSidebar();
      return;
    }
    if (!quizSession || quizSession.finished || currentRouteName !== 'quiz') return;
    if (modalState) return;
    const s = quizSession;
    const q = s.questions[s.index];
    if (!q) return;
    if (e.isComposing || e.repeat) return;
    const inField = e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || '');
    // Let focused buttons and links keep their native keyboard behaviour.
    if (e.target && e.target.closest && e.target.closest('button, a, select, [contenteditable="true"]')) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      if (s.phase === 'answering') {
        if (q.kind === 'fixed' && !(e.ctrlKey || e.metaKey || e.altKey)) {
          e.preventDefault();
          submitFixedQuiz(false);
        } else if (q.kind === 'self' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          revealSelfQuiz();
        }
      } else if (s.phase === 'result' || s.phase === 'self-result') {
        e.preventDefault();
        nextQuizQuestion();
      }
      return;
    }
    if (s.phase === 'revealed' && ['1', '2', '3'].indexOf(e.key) >= 0) {
      if (inField) return;
      e.preventDefault();
      evaluateSelfQuiz(e.key === '1' ? 'correct' : (e.key === '2' ? 'fuzzy' : 'wrong'));
    }
  }

  function markOnboarded() {
    state.settings.onboarded = true;
    saveState();
    closeModal(true);
    refreshMeta();
  }

  /* ---------------- Init ---------------- */

  function bindEvents() {
    document.addEventListener('click', onDocumentClick);
    document.addEventListener('input', onDocumentInput);
    document.addEventListener('compositionend', onDocumentCompositionEnd);
    document.addEventListener('change', onDocumentChange);
    document.addEventListener('keydown', onDocumentKeydown);
    window.addEventListener('hashchange', onRoute);
    window.addEventListener('beforeunload', function (e) {
      if (quizSession && !quizSession.finished) {
        e.preventDefault();
        e.returnValue = '';
        return '';
      }
    });
    window.addEventListener('pagehide', function () {
      if (storageMode === 'server') {
        try {
          fetch('/api/state', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(state),
            keepalive: true
          });
        } catch (e) {}
      }
    });
  }

  function init() {
    renderShell();
    bindEvents();
    warmVoices();
    hydrateState().then(function () {
      if (!window.location.hash) history.replaceState(null, '', '#/dashboard');
      onRoute();
      window.GKBS_APP = {
        bank: BANK,
        get state() { return state; },
        get quiz() { return quizSession; },
        get study() { return studySession; },
        get storageMode() { return storageMode; },
        route: onRoute,
        openSetup: openQuizSetup,
        startQuiz: startQuiz
      };
    });
  }

  init();

})();
