/**
 * 把网站前端 ../public 同步到 App 的 www/ 目录。
 *
 * 路径处理方式（脚本替换，不改网页版源码）：
 * index.html 里 /styles.css、/app.js 是绝对路径，在网站上没问题，
 * 但在 App 的本地文件环境里会指向根目录而失效，所以复制时改成相对路径。
 * /api/export 链接保留原样，app.js 启动时会按 API_BASE 改写到线上后端。
 */
import { cpSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const mobileDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = join(mobileDir, '..', 'public');
const wwwDir = join(mobileDir, 'www');

rmSync(wwwDir, { recursive: true, force: true });
mkdirSync(wwwDir, { recursive: true });
cpSync(publicDir, wwwDir, { recursive: true });

const indexPath = join(wwwDir, 'index.html');
let html = readFileSync(indexPath, 'utf8');
html = html
  .replaceAll('href="/styles.css"', 'href="styles.css"')
  .replaceAll('src="/app.js"', 'src="app.js"');
writeFileSync(indexPath, html);

console.log('已同步 ../public → mobile/www（index.html 静态资源已改相对路径）');
