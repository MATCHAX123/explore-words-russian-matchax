'use strict';
/**
 * Slovo · Russian Word Research · 服务器
 * 零依赖 Node.js >=18（仅可选 pg 用于 PostgreSQL）。
 * 密钥只读环境变量：GEMINI_API_KEY / ADMIN_PASSWORD / DATABASE_URL。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./src/store');
const gemini = require('./src/gemini');
const { researchPrompt, reviewPrompt, expandPrompt } = require('./src/prompt');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 64 * 1024;
const startedAt = Date.now();
const adminSessions = new Map(); // token -> expiresAt

/* ---------- 工具 ---------- */

function sendJson(res, status, obj, extraHeaders) {
  const body = JSON.stringify(obj);
  res.writeHead(status, Object.assign(
    { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    extraHeaders || {}
  ));
  res.end(body);
}

function sendError(res, status, code, message) {
  sendJson(res, status, { ok: false, error: { code, message } });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        tooLarge = true;
        chunks.length = 0;
        if (size > MAX_BODY * 16) req.destroy(); // 极端滥用直接断开
        return; // 继续排空请求体，以便正常返回 413
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        return reject(Object.assign(new Error('请求体过大'), { status: 413, code: 'BODY_TOO_LARGE' }));
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (_) {
        reject(Object.assign(new Error('请求体不是合法 JSON'), { status: 400, code: 'BAD_JSON' }));
      }
    });
    req.on('error', reject);
  });
}

/**
 * 单词校验：只接受一个俄语词。
 * 允许西里尔字母、ё、组合重音符（U+0301，须跟在字母后）、词内连字符（两端须有字母）。
 * 拒绝多词、句子、其他语言、数字与标点。
 */
const WORD_RE = /^[А-Яа-яЁё]\u0301?(?:[А-Яа-яЁё]\u0301?)*(?:-[А-Яа-яЁё]\u0301?(?:[А-Яа-яЁё]\u0301?)*)*$/;

function validateWord(input) {
  if (typeof input !== 'string' || !input.trim()) {
    return { ok: false, code: 'WORD_EMPTY', message: '请输入一个俄语单词。' };
  }
  const word = input.trim();
  if (/\s/.test(word)) {
    return { ok: false, code: 'WORD_MULTIPLE', message: '只接受一个俄语单词，不能输入词组或句子。' };
  }
  if (/[.!?。！？,，;；:：…]/.test(word)) {
    return { ok: false, code: 'WORD_SENTENCE', message: '不能输入句子或带标点的内容，只输入一个俄语单词。' };
  }
  if (/[A-Za-z0-9]/.test(word)) {
    return { ok: false, code: 'WORD_NOT_RUSSIAN', message: '只接受俄语西里尔字母，不能包含拉丁字母或数字。' };
  }
  if (word.length > 40) {
    return { ok: false, code: 'WORD_TOO_LONG', message: '单词过长，请确认输入的是单个俄语单词。' };
  }
  if (!WORD_RE.test(word)) {
    return { ok: false, code: 'WORD_INVALID', message: '输入不合法：只接受西里尔字母、ё、重音符号和词内连字符（如 когда\u0301-нибудь）。' };
  }
  const normalized = word.replace(/\u0301/g, '').toLowerCase();
  return { ok: true, word, normalized };
}

function countItems(research) {
  if (!research) return 0;
  let n = 0;
  const sections = research.sections || {};
  for (const k of Object.keys(sections)) n += (sections[k].items || []).length;
  const boards = research.boards || {};
  for (const k of Object.keys(boards)) n += (boards[k] || []).length;
  n += (research.relations || []).length + (research.rules || []).length;
  return n;
}

function summarize(record) {
  const r = record.research || {};
  return {
    word: record.word,
    normalized: record.normalized,
    stress: r.stress || record.word,
    stressStatus: r.stressStatus || 'unverified',
    pos: r.pos || '',
    meaning: r.meaning || '',
    version: record.version,
    itemCount: countItems(r),
    reviewCount: (record.reviews || []).length,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function collectTitles(research) {
  const titles = [];
  const sections = (research && research.sections) || {};
  for (const k of Object.keys(sections)) {
    for (const item of sections[k].items || []) if (item.title) titles.push(item.title);
  }
  const boards = (research && research.boards) || {};
  for (const k of Object.keys(boards)) {
    for (const item of boards[k] || []) if (item.title) titles.push(item.title);
  }
  for (const rule of (research && research.rules) || []) if (rule.name) titles.push('规律：' + rule.name);
  return titles;
}

/** 把 expand 的增量合并进已有研究：按标题去重，追加不覆盖，升版本。 */
function mergeExpansion(record, delta) {
  const research = record.research;
  const existing = new Set(collectTitles(research).map((t) => t.toLowerCase()));
  let added = 0;
  const pushItems = (target, items) => {
    for (const item of items || []) {
      const key = String(item.title || '').toLowerCase();
      if (!key || existing.has(key)) continue;
      existing.add(key);
      target.push(item);
      added += 1;
    }
  };
  research.sections = research.sections || {};
  for (const k of ['A', 'B', 'C', 'D', 'E', 'F']) {
    research.sections[k] = research.sections[k] || { title: k, summary: '', items: [] };
    research.sections[k].items = research.sections[k].items || [];
    pushItems(research.sections[k].items, delta.sections && delta.sections[k] && delta.sections[k].items);
  }
  research.boards = research.boards || {};
  for (const k of ['family', 'meaningNetwork', 'collocations', 'context', 'transfer']) {
    research.boards[k] = research.boards[k] || [];
    pushItems(research.boards[k], delta.boards && delta.boards[k]);
  }
  const mergeByKey = (field, items, keyFn) => {
    research[field] = research[field] || [];
    const seen = new Set(research[field].map((x) => keyFn(x).toLowerCase()));
    for (const item of items || []) {
      const key = keyFn(item).toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      research[field].push(item);
      added += 1;
    }
  };
  mergeByKey('relations', delta.relations, (x) => `${x.from}|${x.to}|${x.type}`);
  mergeByKey('rules', delta.rules, (x) => x.name || '');
  mergeByKey('transferTests', delta.transferTests, (x) => `${x.word}|${x.rule}`);
  mergeByKey('guidedQuestions', delta.guidedQuestions, (x) => x.question || '');
  mergeByKey('pending', (delta.pending || []).map((t) => ({ t })), (x) => x.t);
  research.pending = research.pending.map((x) => (typeof x === 'string' ? x : x.t));
  mergeByKey('excluded', (delta.excluded || []).map((t) => ({ t })), (x) => x.t);
  research.excluded = research.excluded.map((x) => (typeof x === 'string' ? x : x.t));
  if (Array.isArray(delta.frontier) && delta.frontier.length) research.frontier = delta.frontier;
  record.version += 1;
  record.updatedAt = new Date().toISOString();
  return added;
}


/* ---------- 会员（个人微信收款码 + 手动开通） ---------- */

const MEMBERSHIP_PRICE = 30; // 元/月
const MEMBERSHIP_DAYS = 30;
const FREE_DAILY_RESEARCH_LIMIT = 3; // 非会员每天免费新研究次数（已研究词条查看不受限）
const QR_PATH = path.join(PUBLIC_DIR, 'wechat-pay-qr.png');

function qrConfigured() {
  try { return fs.existsSync(QR_PATH); } catch (_) { return false; }
}

function membershipInfo(db) {
  const expiresAt = (db.profile && db.profile.membershipExpiresAt) || null;
  const isMember = Boolean(expiresAt && new Date(expiresAt).getTime() > Date.now());
  const today = new Date().toISOString().slice(0, 10);
  const usage = db.usage && db.usage.date === today ? db.usage : { date: today, researchCount: 0 };
  return {
    isMember,
    membershipExpiresAt: expiresAt,
    price: MEMBERSHIP_PRICE,
    days: MEMBERSHIP_DAYS,
    qrConfigured: qrConfigured(),
    freeDailyLimit: FREE_DAILY_RESEARCH_LIMIT,
    usedToday: usage.researchCount || 0,
    remainingToday: isMember ? null : Math.max(0, FREE_DAILY_RESEARCH_LIMIT - (usage.researchCount || 0)),
  };
}

function recordResearchUsage(db) {
  const today = new Date().toISOString().slice(0, 10);
  if (!db.usage || db.usage.date !== today) db.usage = { date: today, researchCount: 0 };
  db.usage.researchCount = (db.usage.researchCount || 0) + 1;
}

/* ---------- 管理员 ---------- */

function adminConfigured() {
  return Boolean(process.env.ADMIN_PASSWORD);
}

function checkAdmin(req) {
  const token = req.headers['x-admin-token'];
  if (!token) return false;
  const exp = adminSessions.get(token);
  if (!exp || exp < Date.now()) {
    adminSessions.delete(token);
    return false;
  }
  return true;
}

function requireAdmin(req, res) {
  if (!adminConfigured()) {
    sendError(res, 503, 'ADMIN_NOT_CONFIGURED',
      '管理员后台尚未配置：请在服务器环境变量里设置 ADMIN_PASSWORD 后重启服务。未设置前后台禁用。');
    return false;
  }
  if (!checkAdmin(req)) {
    sendError(res, 401, 'ADMIN_UNAUTHORIZED', '管理员登录已失效，请重新登录。');
    return false;
  }
  return true;
}

/* ---------- API ---------- */

async function handleApi(req, res, url) {
  const db = store.getDb();
  const pathName = url.pathname;

  if (req.method === 'GET' && pathName === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      service: 'explore-words-russian-matchax',
      geminiConfigured: gemini.isConfigured(),
      geminiModel: gemini.getModel(),
      adminConfigured: adminConfigured(),
      database: store.getMode(),
      words: Object.keys(db.words).length,
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      time: new Date().toISOString(),
    });
  }

  if (req.method === 'POST' && pathName === '/api/research') {
    const body = await readBody(req);
    const v = validateWord(body.word);
    if (!v.ok) return sendError(res, 400, v.code, v.message);
    const existing = db.words[v.normalized];
    if (existing && !body.force) {
      return sendJson(res, 200, { ok: true, cached: true, record: existing });
    }
    const member = membershipInfo(db);
    if (!member.isMember && member.remainingToday <= 0) {
      return sendError(res, 403, 'FREE_LIMIT_REACHED',
        `免费版每天可新研究 ${FREE_DAILY_RESEARCH_LIMIT} 个词，今天的次数已用完。已研究词条仍可正常查看；开通会员（${MEMBERSHIP_PRICE} 元/月）后不限次数。`);
    }
    const research = await gemini.generateJson(researchPrompt(v.word));
    if (!member.isMember) recordResearchUsage(db);
    const now = new Date().toISOString();
    const record = existing || {
      word: v.word, normalized: v.normalized, version: 1,
      createdAt: now, reviews: [], stressRevisions: [],
    };
    record.word = v.word;
    record.research = research;
    record.updatedAt = now;
    if (existing) record.version += 1;
    db.words[v.normalized] = record;
    store.audit('research', v.normalized);
    await store.save();
    return sendJson(res, 200, { ok: true, cached: false, record });
  }

  if (req.method === 'POST' && pathName === '/api/review') {
    const body = await readBody(req);
    const v = validateWord(body.word);
    if (!v.ok) return sendError(res, 400, v.code, v.message);
    const record = db.words[v.normalized];
    if (!record) return sendError(res, 404, 'WORD_NOT_RESEARCHED', '这个词还没有研究记录，请先研究再审查。');
    const review = await gemini.generateJson(reviewPrompt(record.word, record.research));
    record.reviews = record.reviews || [];
    record.reviews.unshift(Object.assign({ at: new Date().toISOString() }, review));
    record.updatedAt = new Date().toISOString();
    store.audit('review', v.normalized);
    await store.save();
    return sendJson(res, 200, { ok: true, review: record.reviews[0], record });
  }

  if (req.method === 'POST' && pathName === '/api/expand') {
    const body = await readBody(req);
    const v = validateWord(body.word);
    if (!v.ok) return sendError(res, 400, v.code, v.message);
    const record = db.words[v.normalized];
    if (!record) return sendError(res, 404, 'WORD_NOT_RESEARCHED', '这个词还没有研究记录，请先研究再继续探索。');
    const delta = await gemini.generateJson(
      expandPrompt(record.word, collectTitles(record.research), record.research.frontier)
    );
    const added = mergeExpansion(record, delta);
    store.audit('expand', `${v.normalized} +${added}`);
    await store.save();
    return sendJson(res, 200, { ok: true, added, record });
  }

  if (req.method === 'GET' && pathName === '/api/library') {
    const words = Object.values(db.words)
      .map(summarize)
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    return sendJson(res, 200, { ok: true, words, profile: db.profile || {} });
  }

  if (req.method === 'GET' && pathName === '/api/word') {
    const v = validateWord(url.searchParams.get('word') || '');
    if (!v.ok) return sendError(res, 400, v.code, v.message);
    const record = db.words[v.normalized];
    if (!record) return sendError(res, 404, 'WORD_NOT_FOUND', '记忆库里还没有这个词。');
    return sendJson(res, 200, { ok: true, record });
  }

  if (req.method === 'GET' && pathName === '/api/export') {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'explore-words-russian-matchax',
      words: db.words,
      profile: db.profile || {},
      orders: db.orders || [],
    };
    const bodyText = JSON.stringify(payload, null, 2);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="explore-words-russian-matchax-export.json"',
      'Cache-Control': 'no-store',
    });
    return res.end(bodyText);
  }

  if (req.method === 'GET' && pathName === '/api/profile') {
    return sendJson(res, 200, { ok: true, profile: db.profile || {}, membership: membershipInfo(db) });
  }

  if (req.method === 'POST' && pathName === '/api/profile') {
    const body = await readBody(req);
    const allowed = ['displayName', 'level', 'goal', 'preferences', 'answeredQuestions'];
    db.profile = db.profile || {};
    for (const key of allowed) {
      if (body[key] !== undefined) {
        db.profile[key] = key === 'answeredQuestions'
          ? Math.max(0, Number(body[key]) || 0)
          : String(body[key]).slice(0, 500);
      }
    }
    db.profile.updatedAt = new Date().toISOString();
    await store.save();
    return sendJson(res, 200, { ok: true, profile: db.profile });
  }

  if (req.method === 'GET' && pathName === '/api/membership/status') {
    const latest = (db.orders || []).find((o) => o.status !== 'simulated') || null;
    return sendJson(res, 200, { ok: true, membership: membershipInfo(db), latestOrder: latest });
  }

  if (req.method === 'POST' && pathName === '/api/membership/order') {
    const body = await readBody(req);
    if (body.plan && body.plan !== 'monthly') {
      return sendError(res, 400, 'PLAN_INVALID', '目前只有月付方案（30 元/月）。');
    }
    const contact = String(body.contact || (db.profile && db.profile.displayName) || '').trim().slice(0, 100);
    if (!contact) {
      return sendError(res, 400, 'CONTACT_REQUIRED', '请填写联系方式（微信昵称或邮箱），方便管理员核对开通。');
    }
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const order = {
      id: 'SLOVO-' + stamp + '-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
      plan: 'monthly',
      planName: '月付',
      amount: MEMBERSHIP_PRICE,
      currency: 'CNY',
      method: 'wechat-personal-qr',
      contact,
      status: 'pending',
      proofNote: '',
      createdAt: new Date().toISOString(),
      submittedAt: null,
      reviewedAt: null,
    };
    db.orders = db.orders || [];
    db.orders.unshift(order);
    store.audit('membership-order-created', order.id);
    await store.save();
    return sendJson(res, 200, { ok: true, order, membership: membershipInfo(db) });
  }

  if (req.method === 'POST' && pathName === '/api/membership/order/submit') {
    const body = await readBody(req);
    const order = (db.orders || []).find((o) => o.id === String(body.orderId || ''));
    if (!order) return sendError(res, 404, 'ORDER_NOT_FOUND', '订单不存在，请重新下单。');
    if (order.status === 'approved') return sendError(res, 400, 'ORDER_APPROVED', '该订单已开通会员，无需重复提交。');
    if (order.status === 'rejected') return sendError(res, 400, 'ORDER_REJECTED', '该订单已被拒绝，请重新下单。');
    const proofNote = String(body.proofNote || '').trim().slice(0, 500);
    if (!proofNote) {
      return sendError(res, 400, 'PROOF_REQUIRED', '请填写付款凭证说明（微信昵称、付款时间等），方便管理员核对。');
    }
    order.proofNote = proofNote;
    order.status = 'submitted';
    order.submittedAt = new Date().toISOString();
    store.audit('membership-order-submitted', order.id);
    await store.save();
    return sendJson(res, 200, { ok: true, order, membership: membershipInfo(db) });
  }

  /* ----- 管理员 ----- */

  if (req.method === 'POST' && pathName === '/api/admin/login') {
    if (!adminConfigured()) {
      return sendError(res, 503, 'ADMIN_NOT_CONFIGURED',
        '管理员后台尚未配置：请在服务器环境变量里设置 ADMIN_PASSWORD 后重启服务。未设置前后台禁用。');
    }
    const body = await readBody(req);
    const given = Buffer.from(String(body.password || ''));
    const expected = Buffer.from(process.env.ADMIN_PASSWORD);
    const match = given.length === expected.length && crypto.timingSafeEqual(given, expected);
    if (!match) return sendError(res, 401, 'ADMIN_BAD_PASSWORD', '管理员口令不正确。');
    const token = crypto.randomBytes(24).toString('hex');
    adminSessions.set(token, Date.now() + 8 * 60 * 60 * 1000);
    store.audit('admin-login', '');
    await store.save();
    return sendJson(res, 200, { ok: true, token });
  }

  if (pathName.startsWith('/api/admin/')) {
    if (!requireAdmin(req, res)) return;

    if (req.method === 'GET' && pathName === '/api/admin/stats') {
      return sendJson(res, 200, {
        ok: true,
        stats: {
          words: Object.keys(db.words).length,
          orders: (db.orders || []).length,
          pendingOrders: (db.orders || []).filter((o) => o.status === 'pending' || o.status === 'submitted').length,
          membership: membershipInfo(db),
          reviews: Object.values(db.words).reduce((n, w) => n + (w.reviews || []).length, 0),
          database: store.getMode(),
          geminiConfigured: gemini.isConfigured(),
          geminiModel: gemini.getModel(),
          uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
          audit: (db.audit || []).slice(0, 50),
        },
      });
    }


    if (req.method === 'GET' && pathName === '/api/admin/orders') {
      return sendJson(res, 200, { ok: true, orders: db.orders || [], membership: membershipInfo(db) });
    }

    if (req.method === 'POST' && (pathName === '/api/admin/orders/confirm' || pathName === '/api/admin/orders/reject')) {
      const body = await readBody(req);
      const order = (db.orders || []).find((o) => o.id === String(body.orderId || ''));
      if (!order) return sendError(res, 404, 'ORDER_NOT_FOUND', '订单不存在。');
      if (order.status === 'approved') return sendError(res, 400, 'ORDER_APPROVED', '该订单已开通，不能重复处理。');
      if (order.status === 'rejected') return sendError(res, 400, 'ORDER_REJECTED', '该订单已拒绝，不能重复处理。');
      order.reviewedAt = new Date().toISOString();
      if (pathName.endsWith('/confirm')) {
        db.profile = db.profile || {};
        const now = Date.now();
        const current = db.profile.membershipExpiresAt ? new Date(db.profile.membershipExpiresAt).getTime() : 0;
        const base = Math.max(now, current); // 未过期续费叠加
        db.profile.membershipExpiresAt = new Date(base + MEMBERSHIP_DAYS * 24 * 60 * 60 * 1000).toISOString();
        order.status = 'approved';
        order.membershipExpiresAt = db.profile.membershipExpiresAt;
        store.audit('membership-order-approved', order.id);
      } else {
        order.status = 'rejected';
        order.rejectReason = String(body.reason || '').slice(0, 300);
        store.audit('membership-order-rejected', order.id);
      }
      await store.save();
      return sendJson(res, 200, { ok: true, order, membership: membershipInfo(db) });
    }

    if (req.method === 'GET' && pathName === '/api/admin/words') {
      const words = Object.values(db.words).map((record) => Object.assign(summarize(record), {
        stressRevisions: record.stressRevisions || [],
      }));
      return sendJson(res, 200, { ok: true, words });
    }

    if (req.method === 'POST' && pathName === '/api/admin/words/delete') {
      const body = await readBody(req);
      const v = validateWord(body.word);
      if (!v.ok) return sendError(res, 400, v.code, v.message);
      if (!db.words[v.normalized]) return sendError(res, 404, 'WORD_NOT_FOUND', '记忆库里没有这个词。');
      delete db.words[v.normalized];
      store.audit('admin-delete-word', v.normalized);
      await store.save();
      return sendJson(res, 200, { ok: true, deleted: v.normalized });
    }

    if (req.method === 'POST' && pathName === '/api/admin/stress') {
      const body = await readBody(req);
      const v = validateWord(body.word);
      if (!v.ok) return sendError(res, 400, v.code, v.message);
      const record = db.words[v.normalized];
      if (!record) return sendError(res, 404, 'WORD_NOT_FOUND', '记忆库里没有这个词，无法修订重音。');
      const stress = String(body.stress || '').trim().slice(0, 60);
      if (!stress) return sendError(res, 400, 'STRESS_EMPTY', '请填写修订后的重音词形。');
      record.stressRevisions = record.stressRevisions || [];
      record.stressRevisions.unshift({
        stress,
        note: String(body.note || '').slice(0, 300),
        previous: (record.research && record.research.stress) || '',
        at: new Date().toISOString(),
        status: '人工修订标记（待权威词典复核）',
      });
      if (record.research) {
        record.research.stress = stress;
        record.research.stressStatus = 'unverified';
      }
      record.updatedAt = new Date().toISOString();
      store.audit('admin-stress-revision', v.normalized);
      await store.save();
      return sendJson(res, 200, { ok: true, record });
    }
  }

  return sendError(res, 404, 'NOT_FOUND', '接口不存在。');
}

/* ---------- 静态文件 ---------- */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function serveStatic(req, res, url) {
  let filePath = url.pathname === '/' ? '/index.html' : url.pathname;
  filePath = path.normalize(path.join(PUBLIC_DIR, filePath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403); return res.end('Forbidden');
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      // 单页应用兜底
      return fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (err2, index) => {
        if (err2) { res.writeHead(500); return res.end('Server error'); }
        res.writeHead(200, { 'Content-Type': MIME['.html'] });
        res.end(index);
      });
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

/* ---------- CORS（手机 App 跨源调用） ---------- */
/*
 * 只允许 App 与本地开发来源，不放宽到任意来源。
 * 本 API 不用 cookie 凭据（管理员走 Authorization 头），
 * 因此不发送 Access-Control-Allow-Credentials。
 * Capacitor 来源：iOS 为 capacitor://localhost，Android 为 https://localhost。
 */
const CORS_ALLOWED_ORIGINS = new Set([
  'capacitor://localhost',
  'ionic://localhost',
  'https://localhost',
  'http://localhost',
  'https://explorewordsrussianmatchax.onrender.com',
]);

function corsOriginAllowed(origin) {
  if (!origin) return false;
  if (CORS_ALLOWED_ORIGINS.has(origin)) return true;
  // 本地开发任意端口：http://localhost:xxxx / http://127.0.0.1:xxxx
  return /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);
}

/** 给 /api/* 响应加 CORS 头；返回 true 表示已处理 OPTIONS 预检。 */
function applyCors(req, res) {
  const origin = req.headers.origin;
  if (!corsOriginAllowed(origin)) return false;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-admin-token');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.writeHead(204);
    res.end();
    return true;
  }
  return false;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      if (applyCors(req, res)) return;
      await handleApi(req, res, url);
    } else {
      serveStatic(req, res, url);
    }
  } catch (err) {
    if (err instanceof gemini.GeminiError) {
      return sendError(res, err.status, err.code, err.message);
    }
    if (err.status && err.code) return sendError(res, err.status, err.code, err.message);
    console.error('[server] 未处理错误：', err);
    if (!res.headersSent) sendError(res, 500, 'INTERNAL', '服务器内部错误，请稍后重试。');
  }
});

store.init().then(() => {
  server.listen(PORT, () => {
    console.log(`Slovo 已启动：http://localhost:${PORT}`);
    console.log(`Gemini：${gemini.isConfigured() ? '已配置（' + gemini.getModel() + '）' : '未配置 GEMINI_API_KEY，研究接口将返回明确错误'}`);
    console.log(`后台：${adminConfigured() ? '已配置 ADMIN_PASSWORD' : '未配置 ADMIN_PASSWORD，后台禁用'}`);
    console.log(`数据库：${store.getMode()}`);
  });
});
