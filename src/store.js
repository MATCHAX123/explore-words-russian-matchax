'use strict';
/**
 * 数据存储层。
 * - 设置了 DATABASE_URL 且安装了 pg 时：用 PostgreSQL（单表 kv_store 存 JSON 文档），正式版必须走这条。
 * - 否则：用 data/db.json 文件存储。注意 Render 免费文件系统不持久，重启/重新部署后数据会丢。
 */
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'db.json');
const KV_KEY = 'main';

function emptyDb() {
  return { words: {}, profile: {}, orders: [], audit: [] };
}

let mode = 'file';
let pool = null;
let cache = null;
let saveQueue = Promise.resolve();

async function init() {
  const url = process.env.DATABASE_URL;
  if (url) {
    try {
      const { Pool } = require('pg');
      pool = new Pool({
        connectionString: url,
        ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false },
      });
      await pool.query(
        'CREATE TABLE IF NOT EXISTS kv_store (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT now())'
      );
      const res = await pool.query('SELECT data FROM kv_store WHERE id = $1', [KV_KEY]);
      cache = res.rows.length ? res.rows[0].data : emptyDb();
      mode = 'postgres';
      console.log('[store] PostgreSQL 已连接');
      return;
    } catch (err) {
      console.error('[store] PostgreSQL 连接失败，退回文件存储：', err.message);
      pool = null;
      mode = 'file';
    }
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(DATA_FILE)) {
      cache = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    } else {
      cache = emptyDb();
    }
  } catch (err) {
    console.error('[store] 读取 data/db.json 失败，使用空库：', err.message);
    cache = emptyDb();
  }
  if (!cache.words) cache = Object.assign(emptyDb(), cache);
  console.log('[store] 文件存储 data/db.json（Render 免费文件系统不持久，正式版请设置 DATABASE_URL）');
}

function getDb() {
  if (!cache) cache = emptyDb();
  return cache;
}

function getMode() {
  return mode;
}

/** 串行化保存，避免并发写坏文件。 */
function save() {
  const snapshot = JSON.stringify(cache);
  saveQueue = saveQueue.then(async () => {
    if (mode === 'postgres' && pool) {
      await pool.query(
        'INSERT INTO kv_store (id, data, updated_at) VALUES ($1, $2::jsonb, now()) ' +
          'ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()',
        [KV_KEY, snapshot]
      );
    } else {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = DATA_FILE + '.tmp';
      fs.writeFileSync(tmp, snapshot, 'utf8');
      fs.renameSync(tmp, DATA_FILE);
    }
  }).catch((err) => console.error('[store] 保存失败：', err.message));
  return saveQueue;
}

function audit(action, detail) {
  const db = getDb();
  db.audit.unshift({ at: new Date().toISOString(), action, detail: String(detail || '').slice(0, 300) });
  db.audit = db.audit.slice(0, 200);
}

module.exports = { init, getDb, getMode, save, audit };
