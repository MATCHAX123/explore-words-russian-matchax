'use strict';
/* Slovo 前端：零依赖单页应用。所有数据来自 /api/*，不硬编码研究结果。 */

/*
 * API 地址：网页版（Render 域名 / 本地开发）用相对路径，行为与原来一致；
 * Capacitor 手机 App 内（window.Capacitor 存在，或 capacitor:/file: 协议）
 * 没有同源后端，改连 Render 线上后端。API Key 只在服务器上，App 内不含任何密钥。
 */
const API_BASE = (() => {
  const inApp = typeof window !== 'undefined' && (
    Boolean(window.Capacitor) ||
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'file:'
  );
  return inApp ? 'https://explorewordsrussianmatchax.onrender.com' : '';
})();

const $ = (sel) => document.querySelector(sel);
const state = {
  record: null,
  board: 'family',
  selectedItem: null,
  library: [],
  profile: {},
  adminToken: sessionStorage.getItem('adminToken') || '',
  plan: 'monthly',
  currentOrder: null,
  answered: new Set(),
};

const BOARDS = [
  { key: 'family', label: '词汇家族', desc: '同根词、派生链与构词模式：这个词如何产生其他词，其他词如何形成。' },
  { key: 'meaningNetwork', label: '意义网络', desc: '多义分支、同义/近义/反义、上下义与语义场，严格区分同义与相关。' },
  { key: 'collocations', label: '搭配网络', desc: '与哪些词组合、为什么能组合、语法要求与语义限制。' },
  { key: 'context', label: '语境表达', desc: '短语、句型、句子扩展与语体转换，解释结构关系而不只罗列例句。' },
  { key: 'transfer', label: '跨词迁移', desc: '把归纳出的规律迁移到其他俄语词上验证，看清适用范围与例外。' },
  { key: 'systems', label: 'A–F 六大系统', desc: '形态 / 构词 / 语义 / 语法 / 搭配 / 表达的完整研究。' },
  { key: 'rules', label: '规律卡', desc: '从具体现象归纳的可迁移规律：条件、范围、例外与验证结果。' },
  { key: 'relations', label: '关系网络', desc: '知识元素之间的真实关系：类型、方向、条件与可靠性。' },
  { key: 'review', label: '质量审查', desc: '独立十项检查与 A–G 审查报告，不维护错误结论。' },
  { key: 'summary', label: '总结与前沿', desc: '本次新知识、待验证与排除清单、尚未探索的研究方向。' },
];

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

async function api(path, options) {
  const res = await fetch(API_BASE + path, Object.assign(
    { headers: { 'Content-Type': 'application/json' } }, options || {}
  ));
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    const err = new Error((data.error && data.error.message) || '请求失败，请重试。');
    err.code = data.error && data.error.code;
    throw err;
  }
  return data;
}

/* ---------- 视图切换 ---------- */

function showView(name) {
  for (const view of document.querySelectorAll('.view')) view.classList.add('hidden');
  const el = $('#view-' + name);
  if (el) el.classList.remove('hidden');
  window.scrollTo({ top: 0 });
  if (name === 'library') loadLibrary();
  if (name === 'profile') loadProfile();
  if (name === 'admin' && state.adminToken) loadAdmin();
}

document.addEventListener('click', (event) => {
  const nav = event.target.closest('[data-nav]');
  if (nav) showView(nav.dataset.nav);
});

/* ---------- 引擎状态 ---------- */

async function loadHealth() {
  try {
    const health = await api('/api/health');
    if (!health.geminiConfigured) {
      const banner = $('#engine-banner');
      banner.textContent = '研究引擎尚未配置：服务器还没有设置 GEMINI_API_KEY。配置方法见项目 README（Render 在后台 Environment 里填写）。在配置之前，研究功能会返回明确提示，不会生成假结果。';
      banner.classList.remove('hidden');
    }
    return health;
  } catch (_) {
    return null;
  }
}

/* ---------- 单词校验（前端先行，服务器再验一次） ---------- */

function validateWordClient(word) {
  const value = String(word || '').trim();
  if (!value) return '请输入一个俄语单词。';
  if (/\s/.test(value)) return '只接受一个俄语单词，不能输入词组或句子。';
  if (/[.!?。！？,，;；:：…]/.test(value)) return '不能输入句子或带标点的内容，只输入一个俄语单词。';
  if (/[A-Za-z0-9]/.test(value)) return '只接受俄语西里尔字母，不能包含拉丁字母或数字。';
  const re = /^[А-Яа-яЁё]\u0301?(?:[А-Яа-яЁё]\u0301?)*(?:-[А-Яа-яЁё]\u0301?(?:[А-Яа-яЁё]\u0301?)*)*$/;
  if (!re.test(value)) return '输入不合法：只接受西里尔字母、ё、重音符号和词内连字符。';
  return '';
}

/* ---------- 研究 ---------- */

const PROGRESS_STEPS = [
  '全域扫描：A–F 六大系统…',
  '识别直接关联与词汇关系…',
  '递归扩展新节点…',
  '提取可迁移规律…',
  '跨词迁移验证…',
  '整理引导题与未探索前沿…',
];

async function runResearch(word, force) {
  const errorEl = $('#search-error');
  const progress = $('#research-progress');
  const fill = $('#progress-fill');
  const text = $('#progress-text');
  const btn = $('#search-btn');
  errorEl.textContent = '';
  progress.classList.remove('hidden');
  btn.disabled = true;
  let step = 0;
  fill.style.width = '10%';
  text.textContent = PROGRESS_STEPS[0];
  const timer = setInterval(() => {
    step = Math.min(step + 1, PROGRESS_STEPS.length - 1);
    fill.style.width = String(12 + step * 15) + '%';
    text.textContent = PROGRESS_STEPS[step];
  }, 2600);
  try {
    const data = await api('/api/research', {
      method: 'POST',
      body: JSON.stringify({ word, force: Boolean(force) }),
    });
    fill.style.width = '100%';
    text.textContent = data.cached ? '已从记忆库打开这个词的研究。' : '研究完成，已保存到记忆库。';
    openRecord(data.record);
  } catch (err) {
    errorEl.textContent = err.message;
    text.textContent = '研究未完成。';
  } finally {
    clearInterval(timer);
    btn.disabled = false;
    setTimeout(() => progress.classList.add('hidden'), 1600);
  }
}

$('#search-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const word = $('#search-input').value;
  const problem = validateWordClient(word);
  if (problem) {
    $('#search-error').textContent = problem;
    return;
  }
  runResearch(word.trim(), false);
});

/* ---------- 工作台渲染 ---------- */

function badges(item) {
  const parts = [];
  if (item.level) parts.push(`<span class="badge">${esc(item.level)}</span>`);
  if (item.scope) parts.push(`<span class="badge">${esc(item.scope)}</span>`);
  if (item.reliability) {
    parts.push(`<span class="badge ${esc(String(item.reliability).toLowerCase())}">${esc(item.reliability)}</span>`);
  }
  if (item.evidenceType) parts.push(`<span class="badge">${esc(item.evidenceType)}</span>`);
  return parts.join('');
}

function examplesHtml(examples) {
  if (!Array.isArray(examples) || !examples.length) return '';
  return '<div class="examples">' + examples.map((ex) =>
    `<div><span class="ru">${esc(ex.ru)}</span> <span class="zh">${esc(ex.zh)}</span></div>`
  ).join('') + '</div>';
}

function itemHtml(item, index) {
  return `<div class="knowledge-item" data-item-index="${index}" tabindex="0">
    <h4>${esc(item.title || '知识点')}</h4>
    <div>${badges(item)}</div>
    <p>${esc(item.body || '')}</p>
    ${examplesHtml(item.examples)}
  </div>`;
}

function boardItems(boardKey) {
  const research = (state.record && state.record.research) || {};
  if (BOARDS.slice(0, 5).some((b) => b.key === boardKey)) {
    return (research.boards && research.boards[boardKey]) || [];
  }
  return [];
}

function boardCount(boardKey) {
  const research = (state.record && state.record.research) || {};
  if (boardKey === 'systems') {
    return Object.values(research.sections || {}).reduce((n, s) => n + (s.items || []).length, 0);
  }
  if (boardKey === 'rules') return (research.rules || []).length;
  if (boardKey === 'relations') return (research.relations || []).length;
  if (boardKey === 'review') return (state.record.reviews || []).length;
  if (boardKey === 'summary') return (research.frontier || []).length;
  return boardItems(boardKey).length;
}

function openRecord(record) {
  state.record = record;
  state.board = 'family';
  state.selectedItem = null;
  renderWorkbench();
  showView('workbench');
}

function renderWorkbench() {
  const record = state.record;
  if (!record) return;
  const r = record.research || {};
  const stressBadge = r.stressStatus === 'verified'
    ? '<span class="badge r1">重音已确认</span>'
    : '<span class="badge warn">重音待核验</span>';
  $('#word-head').innerHTML = `
    <h2 class="word-title">${esc(r.stress || record.word)}</h2>
    <div class="word-meta">
      ${stressBadge}<span class="badge">v${esc(record.version)}</span><br>
      ${esc(r.pos || '')}<br>
      <strong>${esc(r.meaning || '')}</strong><br>
      ${esc(r.dictionaryForm || '')}<br>
      ${esc(r.grammarSummary || '')}
    </div>`;
  $('#board-nav').innerHTML = BOARDS.map((board) => `
    <button type="button" data-board="${board.key}" class="${state.board === board.key ? 'active' : ''}">
      <span>${board.label}</span><span class="count">${boardCount(board.key)}</span>
    </button>`).join('');
  for (const btn of document.querySelectorAll('[data-board]')) {
    btn.addEventListener('click', () => {
      state.board = btn.dataset.board;
      state.selectedItem = null;
      renderWorkbench();
    });
  }
  renderBoard();
  renderDetail();
}

function renderBoard() {
  const research = state.record.research || {};
  const board = BOARDS.find((b) => b.key === state.board) || BOARDS[0];
  let html = `<div class="board-head"><h2>${esc(board.label)}</h2><p>${esc(board.desc)}</p></div>`;

  if (BOARDS.slice(0, 5).some((b) => b.key === board.key)) {
    const items = boardItems(board.key);
    html += items.length
      ? items.map(itemHtml).join('')
      : '<p class="empty-note">这一板块暂时没有内容。点左侧「继续探索」让 AI 沿未探索前沿补充。</p>';
    if (board.key === 'transfer' && (research.transferTests || []).length) {
      html += '<h3>迁移验证记录</h3>' + research.transferTests.map((t) => `
        <div class="knowledge-item"><h4>${esc(t.word)} · ${esc(t.rule)}</h4>
        <div><span class="badge ${esc(String(t.reliability || '').toLowerCase())}">${esc(t.reliability || '')}</span></div>
        <p>${esc(t.result)}</p></div>`).join('');
    }
  } else if (board.key === 'systems') {
    for (const key of ['A', 'B', 'C', 'D', 'E', 'F']) {
      const section = (research.sections || {})[key] || { title: key, summary: '', items: [] };
      html += `<h3>${esc(section.title || key)}</h3>`;
      if (section.summary) html += `<p class="muted">${esc(section.summary)}</p>`;
      html += (section.items || []).length
        ? section.items.map((item, i) => itemHtml(item, key + '-' + i)).join('')
        : '<p class="empty-note">本系统暂无条目。</p>';
    }
    if ((research.crossSystem || []).length) {
      html += '<h3>跨系统关系</h3><ul class="plain-list">' +
        research.crossSystem.map((t) => `<li>${esc(t)}</li>`).join('') + '</ul>';
    }
  } else if (board.key === 'rules') {
    const rules = research.rules || [];
    html += rules.length ? rules.map((rule) => `
      <div class="knowledge-item">
        <h4>${esc(rule.name)}</h4>
        <div><span class="badge">${esc(rule.scope || '')}</span>
        <span class="badge ${esc(String(rule.reliability || '').toLowerCase())}">${esc(rule.reliability || '')}</span></div>
        <dl class="rule-fields">
          <dt>定义</dt><dd>${esc(rule.definition)}</dd>
          ${rule.structure ? `<dt>结构表达</dt><dd>${esc(rule.structure)}</dd>` : ''}
          <dt>适用条件</dt><dd>${esc(rule.conditions)}</dd>
          <dt>不适用情况</dt><dd>${esc(rule.notApplicable)}</dd>
          <dt>例外与反例</dt><dd>${esc(rule.exceptions)}</dd>
          <dt>能否迁移</dt><dd>${esc(rule.transferable)}</dd>
          <dt>迁移验证结果</dt><dd>${esc(rule.transferResult)}</dd>
        </dl>
        ${examplesHtml(rule.examples)}
      </div>`).join('')
      : '<p class="empty-note">还没有提取出规律。点「继续探索」或「运行质量审查」推进。</p>';
  } else if (board.key === 'relations') {
    const relations = research.relations || [];
    html += relations.length ? relations.map((rel) => `
      <div class="knowledge-item">
        <h4>${esc(rel.from)} → ${esc(rel.to)}</h4>
        <div><span class="badge">${esc(rel.type)}</span><span class="badge">${esc(rel.scope || '')}</span>
        <span class="badge ${esc(String(rel.reliability || '').toLowerCase())}">${esc(rel.reliability || '')}</span></div>
        <p>方向：${esc(rel.direction)}<br>成立条件：${esc(rel.condition)}</p>
      </div>`).join('')
      : '<p class="empty-note">还没有建立关系。</p>';
  } else if (board.key === 'review') {
    const reviews = state.record.reviews || [];
    if (!reviews.length) {
      html += '<p class="empty-note">还没有审查报告。点左侧「运行质量审查」，AI 会独立检查十个方面并给出 A–G 报告。</p>';
    } else {
      const review = reviews[0];
      html += `<p class="muted">最新审查：${esc(new Date(review.at).toLocaleString())}（共 ${reviews.length} 次）</p>`;
      html += (review.checks || []).map((check) => `
        <div class="review-check"><strong>${esc(check.index)}. ${esc(check.question)}</strong>
        <span class="badge ${check.verdict === '通过' ? 'r1' : check.verdict === '严重问题' ? 'x' : 'v'}">${esc(check.verdict)}</span>
        <p>${esc(check.detail)}</p></div>`).join('');
      const groups = [
        ['A 已经做得正确的部分', review.correct], ['B 研究中存在的错误', review.errors],
        ['C 遗漏的重要知识', review.missing], ['D 分类和逻辑调整', review.adjustments],
        ['E 需要进一步验证', review.toVerify], ['F 值得新增的研究维度', review.newDimensions],
        ['G 研究方法优化', review.methodImprovements], ['理论改进建议', review.theorySuggestions],
      ];
      for (const [title, list] of groups) {
        if (Array.isArray(list) && list.length) {
          html += `<h3>${esc(title)}</h3><ul class="plain-list">` +
            list.map((t) => `<li>${esc(t)}</li>`).join('') + '</ul>';
        }
      }
    }
  } else if (board.key === 'summary') {
    const summary = research.summary || {};
    const groups = [
      ['发现的新知识', summary.newKnowledge], ['建立的语言关系', summary.relations],
      ['归纳的规律', summary.rules], ['可迁移的规律', summary.transferable],
      ['需要进一步研究', summary.openQuestions],
      ['未探索前沿', research.frontier], ['待验证清单（V）', research.pending],
      ['排除清单（X）', research.excluded],
    ];
    for (const [title, list] of groups) {
      if (Array.isArray(list) && list.length) {
        html += `<h3>${esc(title)}</h3><ul class="plain-list">` +
          list.map((t) => `<li>${esc(t)}</li>`).join('') + '</ul>';
      }
    }
    if (!html.includes('<ul')) html += '<p class="empty-note">暂无总结内容。</p>';
  }

  $('#board-content').innerHTML = html;
  bindItemClicks();
}

function currentItemsFlat() {
  const research = state.record.research || {};
  if (BOARDS.slice(0, 5).some((b) => b.key === state.board)) return boardItems(state.board);
  if (state.board === 'systems') {
    const flat = [];
    for (const key of ['A', 'B', 'C', 'D', 'E', 'F']) {
      for (const item of ((research.sections || {})[key] || {}).items || []) flat.push(item);
    }
    return flat;
  }
  return [];
}

function bindItemClicks() {
  const items = currentItemsFlat();
  for (const el of document.querySelectorAll('#board-content .knowledge-item[data-item-index]')) {
    const pick = () => {
      const raw = el.dataset.itemIndex;
      let item = null;
      if (/^\d+$/.test(raw)) item = items[Number(raw)];
      else {
        const [sectionKey, idx] = raw.split('-');
        item = (((state.record.research.sections || {})[sectionKey] || {}).items || [])[Number(idx)];
      }
      if (item) {
        state.selectedItem = item;
        for (const other of document.querySelectorAll('.knowledge-item')) other.classList.remove('selected');
        el.classList.add('selected');
        renderDetail();
      }
    };
    el.addEventListener('click', pick);
    el.addEventListener('keydown', (event) => { if (event.key === 'Enter') pick(); });
  }
}

function renderDetail() {
  const research = (state.record && state.record.research) || {};
  const item = state.selectedItem;
  let html = '<h3>知识点解释</h3>';
  if (item) {
    html += `<h4>${esc(item.title || '')}</h4><div>${badges(item)}</div>
      <p class="detail-body">${esc(item.body || '')}</p>${examplesHtml(item.examples)}`;
  } else {
    html += '<p class="muted">点中栏任意知识点，这里显示解释、可靠性与证据类型。</p>';
  }
  const relations = research.relations || [];
  if (relations.length) {
    html += '<h3 style="margin-top:20px">关联关系</h3><ul class="plain-list">' +
      relations.slice(0, 8).map((rel) =>
        `<li>${esc(rel.from)} → ${esc(rel.to)}（${esc(rel.type)} · ${esc(rel.reliability || '')}）</li>`
      ).join('') + '</ul>';
  }
  const questions = research.guidedQuestions || [];
  if (questions.length) {
    html += '<div class="guided"><h4>AI 引导思考</h4>';
    questions.forEach((q, qi) => {
      const qid = state.record.normalized + ':' + qi + ':' + q.question;
      html += `<p class="q"><span class="badge">${esc(q.type || '思考')}</span><br>${esc(q.question)}</p>`;
      (q.options || []).forEach((option, oi) => {
        const answered = state.answered.has(qid);
        const cls = answered ? (oi === q.answerIndex ? 'option correct' : 'option wrong') : 'option';
        html += `<button type="button" class="${cls}" data-q="${esc(qid)}" data-qi="${qi}" data-oi="${oi}">${esc(option)}</button>`;
      });
      if (state.answered.has(qid)) html += `<p class="explain">${esc(q.explanation || '')}</p>`;
    });
    html += '</div>';
  }
  if ((research.frontier || []).length) {
    html += '<h3 style="margin-top:20px">后续探索方向</h3><ul class="plain-list">' +
      research.frontier.map((t) => `<li>${esc(t)}</li>`).join('') + '</ul>';
  }
  $('#detail-panel').innerHTML = html;
  for (const btn of document.querySelectorAll('#detail-panel .option')) {
    btn.addEventListener('click', async () => {
      const qid = btn.dataset.q;
      if (state.answered.has(qid)) return;
      state.answered.add(qid);
      renderDetail();
      try {
        const profile = await api('/api/profile');
        await api('/api/profile', {
          method: 'POST',
          body: JSON.stringify({ answeredQuestions: (profile.profile.answeredQuestions || 0) + 1 }),
        });
      } catch (_) { /* 答题记录失败不打断阅读 */ }
    });
  }
}

/* ---------- 工作台动作 ---------- */

async function workbenchAction(path, busyText, doneText) {
  const status = $('#workbench-status');
  const buttons = ['#btn-expand', '#btn-review', '#btn-reresearch'].map((s) => $(s));
  buttons.forEach((b) => { b.disabled = true; });
  status.textContent = busyText;
  try {
    const data = await api(path, {
      method: 'POST',
      body: JSON.stringify({ word: state.record.word, force: path === '/api/research' }),
    });
    if (data.record) state.record = data.record;
    if (path === '/api/review') state.board = 'review';
    status.textContent = typeof doneText === 'function' ? doneText(data) : doneText;
    renderWorkbench();
  } catch (err) {
    status.textContent = err.message;
  } finally {
    buttons.forEach((b) => { b.disabled = false; });
  }
}

$('#btn-expand').addEventListener('click', () =>
  workbenchAction('/api/expand', '正在沿未探索前沿继续探索…',
    (data) => `探索完成：新增 ${data.added} 条，已升到 v${data.record.version}（追加去重，旧内容保留）。`));
$('#btn-review').addEventListener('click', () =>
  workbenchAction('/api/review', '正在独立审查十个方面…', '审查完成，报告在「质量审查」板块。'));
$('#btn-reresearch').addEventListener('click', () =>
  workbenchAction('/api/research', '正在重新研究这个词…', '重新研究完成。'));

/* ---------- 记忆库 ---------- */

async function loadLibrary() {
  const list = $('#library-list');
  list.innerHTML = '<p class="empty-note">加载中…</p>';
  try {
    const data = await api('/api/library');
    state.library = data.words;
    state.profile = data.profile || {};
    renderLibrary($('#library-search').value || '');
  } catch (err) {
    list.innerHTML = `<p class="empty-note">${esc(err.message)}</p>`;
  }
}

function renderLibrary(keyword) {
  const list = $('#library-list');
  const words = state.library.filter((w) =>
    !keyword || w.word.includes(keyword) || (w.meaning || '').includes(keyword));
  if (!words.length) {
    list.innerHTML = '<p class="empty-note">记忆库还是空的。回首页输入一个俄语词，研究结果会自动保存到这里。</p>';
    return;
  }
  list.innerHTML = words.map((w) => `
    <div class="card library-card" data-word="${esc(w.word)}" tabindex="0">
      <h3>${esc(w.stress || w.word)}</h3>
      <p>${esc(w.pos || '')} · ${esc(w.meaning || '')}</p>
      <p><span class="badge">v${esc(w.version)}</span><span class="badge">${esc(w.itemCount)} 条知识</span>
      <span class="badge ${w.stressStatus === 'verified' ? 'r1' : 'warn'}">${w.stressStatus === 'verified' ? '重音已确认' : '重音待核验'}</span></p>
      <p>更新：${esc(new Date(w.updatedAt).toLocaleString())}</p>
    </div>`).join('');
  for (const card of list.querySelectorAll('.library-card')) {
    const open = async () => {
      try {
        const data = await api('/api/word?word=' + encodeURIComponent(card.dataset.word));
        openRecord(data.record);
      } catch (err) {
        alert(err.message);
      }
    };
    card.addEventListener('click', open);
    card.addEventListener('keydown', (event) => { if (event.key === 'Enter') open(); });
  }
}

$('#library-search').addEventListener('input', (event) => renderLibrary(event.target.value));

/* ---------- 个人主页 ---------- */

async function loadProfile() {
  try {
    const [profileData, libraryData] = await Promise.all([api('/api/profile'), api('/api/library')]);
    state.profile = profileData.profile || {};
    state.library = libraryData.words;
    const form = $('#profile-form');
    form.displayName.value = state.profile.displayName || '';
    form.level.value = state.profile.level || '';
    form.goal.value = state.profile.goal || '';
    form.preferences.value = state.profile.preferences || '';
    const totalItems = state.library.reduce((n, w) => n + (w.itemCount || 0), 0);
    $('#profile-stats').innerHTML = `
      <div class="stat-row"><span>已研究词汇</span><strong>${state.library.length}</strong></div>
      <div class="stat-row"><span>积累知识点</span><strong>${totalItems}</strong></div>
      <div class="stat-row"><span>已答引导题</span><strong>${state.profile.answeredQuestions || 0}</strong></div>
      <div class="stat-row"><span>最近研究</span><strong>${state.library[0] ? esc(state.library[0].word) : '暂无'}</strong></div>`;
    refreshMembership();
  } catch (err) {
    $('#profile-status').textContent = err.message;
  }
}

$('#profile-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  try {
    await api('/api/profile', {
      method: 'POST',
      body: JSON.stringify({
        displayName: form.displayName.value,
        level: form.level.value,
        goal: form.goal.value,
        preferences: form.preferences.value,
      }),
    });
    $('#profile-status').textContent = '资料已保存。';
  } catch (err) {
    $('#profile-status').textContent = err.message;
  }
});

/* ---------- 会员（微信收款码 + 手动开通） ---------- */

function membershipText(m) {
  if (!m) return '';
  if (m.isMember) return `会员有效期至 ${new Date(m.membershipExpiresAt).toLocaleDateString()}，研究不限次数。`;
  return `免费版：今天还可新研究 ${m.remainingToday} 个词（每天 ${m.freeDailyLimit} 个），已研究词条不限查看。`;
}

async function refreshMembership() {
  try {
    const data = await api('/api/membership/status');
    $('#profile-membership').textContent = membershipText(data.membership);
    $('#membership-status-line').textContent = data.membership.isMember
      ? membershipText(data.membership) + ' 续费再付 30 元可叠加 30 天。'
      : '月付 30 元：微信扫码付款后提交凭证，管理员核对后手动开通 30 天。' + membershipText(data.membership);
    if (data.latestOrder && (data.latestOrder.status === 'pending' || data.latestOrder.status === 'submitted')) {
      showPayStep(data.latestOrder, data.membership.qrConfigured);
    }
    return data;
  } catch (_) { return null; }
}

function showPayStep(order, qrConfigured) {
  state.currentOrder = order;
  $('#order-step-create').classList.add('hidden');
  $('#order-step-pay').classList.remove('hidden');
  $('#order-id').textContent = order.id;
  $('#qr-box').innerHTML = qrConfigured
    ? '<img src="wechat-pay-qr.png" alt="微信收款码" class="qr-img">'
    : '<p class="qr-missing">收款码待配置：管理员尚未上传微信收款码，请稍后再试或联系管理员。</p>';
  if (order.status === 'submitted') {
    $('#order-status').textContent = '凭证已提交，等待管理员核对开通。开通后这里和个人主页会显示会员到期日。';
  }
}

function openMembership() {
  $('#membership-modal').classList.remove('hidden');
  refreshMembership();
}
function closeMembership() { $('#membership-modal').classList.add('hidden'); }
$('#open-membership').addEventListener('click', openMembership);
$('#profile-open-membership').addEventListener('click', openMembership);
$('#close-membership').addEventListener('click', closeMembership);
$('#membership-backdrop').addEventListener('click', closeMembership);
$('#confirm-order').addEventListener('click', async () => {
  const status = $('#order-status');
  status.textContent = '正在生成订单…';
  try {
    const data = await api('/api/membership/order', {
      method: 'POST',
      body: JSON.stringify({ plan: 'monthly', contact: $('#order-contact').value.trim() }),
    });
    showPayStep(data.order, data.membership.qrConfigured);
    status.textContent = '订单已生成，请扫码付款 30 元，备注写订单号，然后提交凭证说明。';
  } catch (err) {
    status.textContent = err.message;
  }
});
$('#submit-proof').addEventListener('click', async () => {
  const status = $('#order-status');
  if (!state.currentOrder) { status.textContent = '请先生成订单。'; return; }
  status.textContent = '正在提交凭证…';
  try {
    const data = await api('/api/membership/order/submit', {
      method: 'POST',
      body: JSON.stringify({ orderId: state.currentOrder.id, proofNote: $('#order-proof').value.trim() }),
    });
    state.currentOrder = data.order;
    status.textContent = '凭证已提交，等待管理员核对开通。开通后个人主页会显示会员到期日。';
  } catch (err) {
    status.textContent = err.message;
  }
});

/* ---------- 管理员后台 ---------- */

function adminApi(path, options) {
  return api(path, Object.assign({}, options, {
    headers: { 'Content-Type': 'application/json', 'x-admin-token': state.adminToken },
  }));
}

$('#admin-login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = $('#admin-login-status');
  try {
    const data = await api('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password: event.target.password.value }),
    });
    state.adminToken = data.token;
    sessionStorage.setItem('adminToken', data.token);
    status.textContent = '登录成功。';
    loadAdmin();
  } catch (err) {
    status.textContent = err.message;
  }
});

async function loadAdmin() {
  try {
    const [statsData, wordsData, ordersData] = await Promise.all([
      adminApi('/api/admin/stats'), adminApi('/api/admin/words'), adminApi('/api/admin/orders'),
    ]);
    const s = statsData.stats;
    $('#admin-panel').classList.remove('hidden');
    $('#admin-stats').innerHTML = [
      [s.words, '词条'], [s.reviews, '审查报告'], [s.pendingOrders || 0, '待处理订单'],
      [s.database, '数据库模式'], [s.geminiConfigured ? s.geminiModel : '未配置', 'Gemini'],
      [Math.floor(s.uptimeSeconds / 60) + ' 分钟', '运行时长'],
    ].map(([value, label]) =>
      `<div class="admin-stat"><strong>${esc(value)}</strong><span>${esc(label)}</span></div>`).join('');
    $('#admin-words').innerHTML = wordsData.words.length ? wordsData.words.map((w) => `
      <div class="admin-word">
        <h4>${esc(w.stress || w.word)} <span class="badge">v${esc(w.version)}</span>
        <span class="badge ${w.stressStatus === 'verified' ? 'r1' : 'warn'}">${w.stressStatus === 'verified' ? '重音已确认' : '重音待核验'}</span></h4>
        <p class="muted">${esc(w.pos || '')} · ${esc(w.meaning || '')} · ${esc(w.itemCount)} 条知识 · 审查 ${esc(w.reviewCount)} 次</p>
        ${(w.stressRevisions || []).map((rev) =>
          `<p class="muted">重音修订：${esc(rev.previous)} → ${esc(rev.stress)}（${esc(rev.status)}，${esc(new Date(rev.at).toLocaleString())}）${rev.note ? '备注：' + esc(rev.note) : ''}</p>`).join('')}
        <div class="row">
          <input type="text" placeholder="修订后的重音词形，如 рабо\u0301тать" data-stress-input="${esc(w.word)}">
          <button type="button" class="ghost-btn" data-stress-save="${esc(w.word)}">标记重音修订</button>
          <button type="button" class="danger-btn" data-delete-word="${esc(w.word)}">删除词条</button>
        </div>
      </div>`).join('')
      : '<p class="empty-note">还没有词条。用户研究后会出现在这里。</p>';

    const statusName = { pending: '待付款', submitted: '待核对', approved: '已开通', rejected: '已拒绝', simulated: '旧模拟订单' };
    $('#admin-orders').innerHTML = ordersData.orders.length ? ordersData.orders.map((o) => `
      <div class="admin-word">
        <h4>${esc(o.id)} <span class="badge">${esc(statusName[o.status] || o.status)}</span></h4>
        <p class="muted">金额 ${esc(o.amount != null ? o.amount + ' 元' : '—')} · 联系方式 ${esc(o.contact || '—')} · 下单 ${esc(new Date(o.createdAt).toLocaleString())}${o.submittedAt ? ' · 提交凭证 ' + esc(new Date(o.submittedAt).toLocaleString()) : ''}</p>
        ${o.proofNote ? `<p class="muted">凭证说明：${esc(o.proofNote)}</p>` : ''}
        ${o.status === 'approved' ? `<p class="muted">会员到期：${esc(new Date(o.membershipExpiresAt).toLocaleDateString())}</p>` : ''}
        ${(o.status === 'pending' || o.status === 'submitted') ? `<div class="row">
          <button type="button" class="primary-btn" data-order-confirm="${esc(o.id)}">确认开通 30 天</button>
          <button type="button" class="danger-btn" data-order-reject="${esc(o.id)}">拒绝</button>
        </div>` : ''}
      </div>`).join('')
      : '<p class="empty-note">还没有会员订单。</p>';
    for (const btn of document.querySelectorAll('[data-order-confirm]')) {
      btn.addEventListener('click', async () => {
        if (!confirm(`确认已收到订单 ${btn.dataset.orderConfirm} 的 30 元付款并开通会员 30 天？`)) return;
        try {
          await adminApi('/api/admin/orders/confirm', { method: 'POST', body: JSON.stringify({ orderId: btn.dataset.orderConfirm }) });
          loadAdmin(); refreshMembership();
        } catch (err) { alert(err.message); }
      });
    }
    for (const btn of document.querySelectorAll('[data-order-reject]')) {
      btn.addEventListener('click', async () => {
        if (!confirm(`确定拒绝订单 ${btn.dataset.orderReject}？`)) return;
        try {
          await adminApi('/api/admin/orders/reject', { method: 'POST', body: JSON.stringify({ orderId: btn.dataset.orderReject }) });
          loadAdmin();
        } catch (err) { alert(err.message); }
      });
    }
    $('#admin-audit').innerHTML = (s.audit || []).map((entry) =>
      `<div>${esc(new Date(entry.at).toLocaleString())} · ${esc(entry.action)} ${esc(entry.detail)}</div>`
    ).join('') || '暂无日志。';

    for (const btn of document.querySelectorAll('[data-delete-word]')) {
      btn.addEventListener('click', async () => {
        if (!confirm(`确定删除词条「${btn.dataset.deleteWord}」？此操作不可恢复。`)) return;
        try {
          await adminApi('/api/admin/words/delete', {
            method: 'POST', body: JSON.stringify({ word: btn.dataset.deleteWord }),
          });
          loadAdmin();
        } catch (err) { alert(err.message); }
      });
    }
    for (const btn of document.querySelectorAll('[data-stress-save]')) {
      btn.addEventListener('click', async () => {
        const input = document.querySelector(`[data-stress-input="${CSS.escape(btn.dataset.stressSave)}"]`);
        try {
          await adminApi('/api/admin/stress', {
            method: 'POST',
            body: JSON.stringify({ word: btn.dataset.stressSave, stress: input.value }),
          });
          loadAdmin();
        } catch (err) { alert(err.message); }
      });
    }
  } catch (err) {
    $('#admin-login-status').textContent = err.message;
    if (err.code === 'ADMIN_UNAUTHORIZED') {
      state.adminToken = '';
      sessionStorage.removeItem('adminToken');
      $('#admin-panel').classList.add('hidden');
    }
  }
}

/* ---------- 开屏：娃娃蹦出 → Я 亮起 → 缓慢进入（点击跳过） ---------- */
(function initSplash() {
  const splash = document.getElementById('splash');
  if (!splash || splash.classList.contains('hidden')) return;
  try { sessionStorage.setItem('slovo-splash-seen', '1'); } catch (e) { /* 忽略 */ }
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let done = false;
  const leave = (fast) => {
    if (done) return;
    done = true;
    if (fast) splash.classList.add('skip');
    splash.classList.add('leaving');
    setTimeout(() => splash.remove(), fast ? 450 : 850);
  };
  splash.addEventListener('click', () => leave(true));
  // 动画约 2.35s 演完（蹦出 0.95 + Я 亮起 + 品牌淡入 + 停留），再 0.8s 缓慢淡出
  setTimeout(() => leave(false), reduced ? 1100 : 2350);
})();

/* ---------- 启动 ---------- */
// 导出链接在 App 内也要指向线上后端（网页版 API_BASE 为空，href 不变）
for (const link of document.querySelectorAll('a[href="/api/export"]')) {
  link.href = API_BASE + '/api/export';
}
loadHealth();
showView('home');
