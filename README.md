# Slovo · Russian Word Research

（原名「俄语炼词 · Explore Words Russian Matchax」，2026-12-25 更名为 Slovo。）

专业俄语语言知识研究平台。核心理念：**单词是研究入口，不是研究边界。**
输入一个俄语词，AI 按 A–F 六大系统（形态 / 构词 / 语义 / 语法 / 搭配 / 表达）、
L0–L4 五个层级、W/C/G 三种范围、R1/R2/V/X 可靠性做深度研究，提取可迁移规律，
做跨词迁移验证，并运行独立质量审查。知识最大化，但准确性优先：不确定的重音和关系
会标注「待核验 / V」，不会编造。

这是可独立部署的商用导出代码库：Node.js 零依赖（仅可选 `pg` 用于 PostgreSQL），
AI 引擎为 Google Gemini，目标部署为 GitHub + Render 免费档，
目标网址 `https://explorewordsrussianmatchax.onrender.com`（服务名未被占用时）。

---

## 一、项目结构

```
explore-words-russian-matchax/
├─ server.js            服务器：静态文件 + 全部 API + 单词校验 + 管理员鉴权
├─ src/
│  ├─ prompt.js         研究 / 审查 / 继续探索的提示词与 JSON 结构定义
│  ├─ gemini.js         Gemini REST 调用（Key 只读环境变量）
│  └─ store.js          数据存储：PostgreSQL（DATABASE_URL）或 data/db.json 文件
├─ public/
│  ├─ index.html        页面结构（首页 / 工作台 / 记忆库 / 个人主页 / 后台 / 会员窗口）
│  ├─ app.js            前端逻辑（零依赖单页应用）
│  └─ styles.css        深绿 + 暖白纸感样式，三栏工作台，移动端折叠
├─ render.yaml          Render Blueprint（一键建服务）
├─ package.json
├─ .env.example         环境变量模板（不要把真实值写进仓库）
└─ .gitignore           已忽略 node_modules/、.env、data/
```

数据模型（存在一个 JSON 文档里，Postgres 时放 `kv_store` 表）：
`words`（词条：研究结果、版本、审查报告、重音修订记录）、`profile`（个人资料）、
`orders`（会员模拟订单）、`audit`（操作日志）。

---

## 二、本地运行（Windows）

前置：已安装 Node.js >= 18（在终端运行 `node -v` 能看到版本号）。

1. 解压本项目到一个文件夹，例如 `D:\explore-words-russian-matchax`。
2. 打开终端并进入该文件夹。两种方式任选：
   - 在文件夹空白处按住 Shift 点右键 →「在此处打开 PowerShell / 终端」；
   - 或打开 PowerShell，运行 `cd D:\explore-words-russian-matchax`（换成你的路径）。
     先确认当前目录对不对：运行 `dir`，应该能看到 `server.js` 和 `package.json`。
3. （可选）安装 PostgreSQL 驱动。只有要用 `DATABASE_URL` 时才需要：
   ```
   npm install
   ```
   > 如果 PowerShell 报「无法加载文件 npm.ps1，因为在此系统上禁止运行脚本」，
   > 这是 PowerShell 执行策略问题。改用 `npm.cmd install`，或者用「命令提示符（cmd）」运行。
   > 不要为了这个去改系统安全策略。
4. 设置环境变量并启动。**Key 绝不要写进代码、绝不要发到聊天里**，只放在终端环境变量里。

   PowerShell：
   ```powershell
   $env:GEMINI_API_KEY="你的GeminiKey"
   $env:ADMIN_PASSWORD="你自己设的管理员口令"
   node server.js
   ```
   cmd：
   ```bat
   set GEMINI_API_KEY=你的GeminiKey
   set ADMIN_PASSWORD=你自己设的管理员口令
   node server.js
   ```
   不设置 `GEMINI_API_KEY` 也能启动：首页、记忆库、个人主页、会员模拟、后台都能用，
   只是研究接口会返回明确提示「尚未配置 Gemini API Key」，不会生成假结果。
5. 浏览器打开 `http://localhost:3000`。
   - 如果报 `EADDRINUSE`，说明 3000 端口被占用：换个端口启动，
     PowerShell 先运行 `$env:PORT="3001"` 再 `node server.js`，然后打开 `http://localhost:3001`。
   - 停止服务：在终端按 `Ctrl + C`。

本地数据保存在 `data/db.json`（首次保存时自动创建，已被 `.gitignore` 忽略）。

### 获取 Gemini API Key

1. 打开 Google AI Studio（`https://aistudio.google.com`），用 Google 账号登录。
2. 进入「Get API key / API 密钥」页面，创建一个 API Key。
3. 把 Key 只填到环境变量（本地终端或 Render 后台），**不要发到任何聊天、不要写进代码、不要提交到 GitHub**。
4. 默认模型是 `gemini-3.5-flash`（见 `GEMINI_MODEL`）。如果官方下线该模型或你的账号可用其他模型，
   改环境变量 `GEMINI_MODEL` 即可，不用改代码。注意免费配额有速率与用量上限，超限时接口会返回明确提示。

---

## 三、推送到 GitHub

1. 在 GitHub 新建一个空仓库，名字建议 `explore-words-russian-matchax`。
   **不要**勾选自动生成 README/.gitignore（本地已有，避免冲突）。
2. 在项目文件夹终端里依次运行（把 `<你的GitHub用户名>` 换成你自己的）：
   ```
   git init
   git add .
   git commit -m "Slovo 第一版：可部署到 Render 的独立代码库"
   git branch -M main
   git remote add origin https://github.com/<你的GitHub用户名>/explore-words-russian-matchax.git
   git push -u origin main
   ```
   推送时按提示登录 GitHub（浏览器授权或 Personal Access Token，不要用账号密码硬填）。
3. 推送后在 GitHub 仓库页确认：能看到 `server.js`、`render.yaml`、`public/` 等文件，
   且**没有** `.env`、`data/`、`node_modules/`。如果误推了真实 Key，立刻去 AI Studio 作废该 Key 并重新生成。

以后更新代码：改完后 `git add .` → `git commit -m "说明"` → `git push`，
Render 会自动重新部署（Blueprint 默认开启自动部署）。

---

## 四、部署到 Render（Blueprint）

1. 打开 Render（`https://render.com`），用 GitHub 账号登录并授权访问上面的仓库。
2. 点 **New → Blueprint**，选择仓库 `explore-words-russian-matchax`。
   Render 会读取仓库根目录的 `render.yaml`，自动创建名为 `explorewordsrussianmatchax`
   的免费 Web 服务（构建 `npm install --omit=dev`，启动 `npm start`，健康检查 `/api/health`）。
3. 创建过程中 / 创建后，在服务页面 **Environment** 里填写环境变量：

   | 变量 | 必填 | 说明 |
   |---|---|---|
   | `GEMINI_API_KEY` | 是 | 你的 Gemini Key，只填在这里 |
   | `GEMINI_MODEL` | 否 | 默认 `gemini-3.5-flash`，可改 |
   | `ADMIN_PASSWORD` | 用后台必填 | 你自己设的管理员口令；不填则后台禁用 |
   | `DATABASE_URL` | 正式版必须 | PostgreSQL 连接串，见下一节 |
   | `PORT` | 不要填 | Render 自动注入 |

4. 等部署状态变成 **Live**，打开 `https://explorewordsrussianmatchax.onrender.com`
   （如果服务名已被别人占用，Render 会给带后缀的网址，以后台显示为准；以后可绑自定义域名）。
5. 打开 `https://<你的网址>/api/health` 自检：`geminiConfigured` 应为 `true`，
   `adminConfigured` 应为 `true`，`database` 显示当前存储模式。

### 数据库：为什么正式版必须接 PostgreSQL

- 不设 `DATABASE_URL` 时，数据存在服务本地的 `data/db.json`。
  **Render 免费文件系统不持久**：服务重启、重新部署、休眠唤醒后，文件可能被清空，
  记忆库会丢。这只适合临时试运行。
- 正式版：在 Render 新建 **PostgreSQL**（或用其他免费 Postgres 服务），
  把它的连接串填到 Web 服务的 `DATABASE_URL` 环境变量，重新部署。
  程序会自动建表并切换到 Postgres 存储，`/api/health` 里 `database` 会变成 `postgres`。
- 注意：各平台免费数据库有容量、连接数与存续期限制（例如免费库可能到期被删），
  以平台当前政策为准。重要数据请定期用站内「记忆库 → 导出 JSON」备份。

### 免费档的真实限制（先说清，不夸大）

- 免费 Web 服务闲置一段时间会**休眠**，下次访问要等冷启动（通常几十秒），不是网站坏了。
- 免费档 CPU/内存有限，AI 研究本身也要等 Gemini 返回，深度研究可能需要几十秒。
- Gemini 免费配额有速率与每日用量上限，超限会返回明确错误；商用要评估付费配额成本。
- 免费服务没有持久磁盘（见上），也没有高可用保障。正式商用建议升级付费实例 + 付费数据库。

---

## 五、功能与接口

页面：极简单词搜索首页（只接受一个俄语词：西里尔字母、ё、重音符号、词内连字符，
拒绝多词/句子/其他语言）→ 三栏研究工作台（左导航 / 中内容 / 右解释与引导题，移动端折叠）
→ 五大板块（词汇家族、意义网络、搭配网络、语境表达、跨词迁移）+ A–F 六大系统、
规律卡、关系网络、质量审查、总结与前沿 → 记忆库（搜索、打开、导出 JSON）→
个人主页（资料保存、研究进度）→ 磨砂玻璃会员窗口（模拟订单，明确不扣款）→
管理员后台（口令登录、统计、词条列表/删除、重音修订标记、日志）。

| 接口 | 说明 |
|---|---|
| `GET /api/health` | 健康检查与配置状态（不泄露任何密钥） |
| `POST /api/research` | `{word, force?}` 研究一个词并保存；已研究过直接返回缓存 |
| `POST /api/review` | `{word}` 独立十项质量审查（A–G 报告）并保存 |
| `POST /api/expand` | `{word}` 继续探索：追加去重、升版本 |
| `GET /api/library` | 记忆库词条摘要列表 |
| `GET /api/word?word=...` | 打开某个词的完整研究 |
| `GET /api/export` | 导出全部数据 JSON（下载） |
| `GET/POST /api/profile` | 个人资料读取/保存 |
| `POST /api/membership/order` | 会员模拟订单（不扣款） |
| `POST /api/admin/login` | 管理员登录（`ADMIN_PASSWORD`） |
| `GET /api/admin/stats` | 后台统计与日志（需管理员令牌） |
| `GET /api/admin/words` | 后台词条列表（需管理员令牌） |
| `POST /api/admin/words/delete` | 删除词条（需管理员令牌） |
| `POST /api/admin/stress` | 重音修订标记（需管理员令牌） |

安全措施：密钥只读环境变量；管理员口令不硬编码、未配置时后台禁用；
输入校验与 64KB 请求体上限；错误信息不包含 Key；静态文件防路径穿越。

---

## 六、验收清单

- [ ] `node server.js` 能启动，打开首页只显示一个单词搜索框
- [ ] 输入 `hello`、`два слова`、`Привет.` 都被拒绝并给出中文提示
- [ ] 输入 `когда-нибудь` 这类带连字符的词能通过校验
- [ ] 未配置 `GEMINI_API_KEY` 时研究返回明确错误，不出现假研究
- [ ] 配置 Key 后研究一个词（如 `работать`），五大板块与 A–F 都有真实内容
- [ ] 每条知识有 L0–L4 / W-C-G / R1-R2-V-X 标注；重音不确定时标「重音待核验」
- [ ] 「继续探索」后版本号上升、内容追加且不重复
- [ ] 「运行质量审查」生成十项检查与 A–G 报告
- [ ] 记忆库能搜索、重新打开词条、导出 JSON
- [ ] 个人主页资料保存后刷新仍在
- [ ] 会员窗口月付/年付可切换，确认订单明确提示模拟、不扣款
- [ ] 未设 `ADMIN_PASSWORD` 时后台明确提示未配置；设置后能登录、看统计、删词条、标记重音修订
- [ ] 手机宽度下三栏折叠为单列，导航可横向滑动
- [ ] 部署 Render 后 `/api/health` 正常，环境变量在后台填写、仓库里没有真实密钥
- [ ] 接入 `DATABASE_URL` 后重新部署，记忆库数据不丢失

---

## 七、已实现 / 原型 / 未完成

**已实现（真实可运行）**
- 单俄语词校验（前后端双重）、Gemini 结构化 JSON 研究（A–F / L0–L4 / W-C-G / R1-R2-V-X、
  规律卡、关系、跨词迁移、引导题、前沿、待验证/排除清单）
- 独立质量审查（十项 + A–G）、继续探索追加去重升版本、研究缓存
- 三栏工作台、五大板块、记忆库搜索/导出、个人主页保存
- 管理员后台（统计、词条删除、重音修订标记、日志）、健康检查
- PostgreSQL / 文件双模式存储、Render Blueprint、环境变量安全规范

**原型（界面与流程可用，非正式能力）**
- 会员付费：磨砂玻璃窗口与模拟订单完整可交互，但真实支付未接入、价格待定，不扣款
- 个人主页：单用户资料与进度统计，尚无注册登录与多用户隔离
- 重音系统：AI 标注 + 不确定标待核验 + 后台人工修订标记，尚无权威词典硬校验

**未完成（商用前必须补）**
- 多用户账号体系（注册/登录/权限/数据隔离）与用量限制（防 Gemini 成本失控）
- 真实支付（Stripe / 支付宝 / 微信等）与会员权益的服务端校验
- 权威俄语词典/语料库接入：重音、构词、搭配的硬校验与证据引用
- 关系型数据表拆分（当前为 JSON 文档存储）、任务队列与流式输出、缓存与限流
- 自定义域名、监控告警、备份策略、隐私政策与服务条款

---

## 八、常见问题

- **PowerShell 不让运行 npm**：用 `npm.cmd` 或改用 cmd，见本地运行第 3 步。
- **端口被占用（EADDRINUSE）**：换 `PORT` 再启动，或关掉占用 3000 的程序。
- **研究报 Gemini HTTP 400**：多半是 `GEMINI_MODEL` 模型名不可用，换成你账号可用的模型名。
- **研究报 401/403**：Key 无效或无权限，去 AI Studio 核对后更新环境变量并重启/重新部署。
- **研究报 429**：达到 Gemini 配额/速率限制，等一会儿或升级配额。
- **Render 上数据不见了**：大概率没接 `DATABASE_URL`，免费文件系统不持久，见数据库一节。
- **打开网址要等很久**：免费档休眠冷启动，属正常现象；商用请升级付费实例。
