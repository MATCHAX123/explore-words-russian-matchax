# Slovo · 手机 App（Capacitor）

把网站 https://explorewordsrussianmatchax.onrender.com 套上 Capacitor 壳，做成可安装的手机 App。
App 只连 Render 线上后端（地址写在 `../public/app.js` 的 `API_BASE` 里），
**包内不含 GEMINI_API_KEY 等任何密钥**，Key 仍然只在服务器环境变量里。

- App 名称：Slovo（原名「俄语炼词」，2026-12-25 更名）
- 包名（appId）：`com.matchax.explorewordsrussian`
- 图标：Q 版形象（毛茸茸深绿连帽、头顶小芽、圆眼镜，捧着长出词根树的书，
  暖白底），源图 `assets/icon.png`（1024×1024）。
  安卓各尺寸图标在构建时由 `scripts/install-android-icons.py` 从源图现场生成安装
  （含自适应图标：暖白背景 #FCE8CB + 整图缩进中央约 72% 安全区的前景）。
  换设计稿时替换 `assets/icon.png` 即可（保持 1024×1024、主体居中留边距）。

## 工程结构

仓库采用**精简结构**：只提交下面这些核心源码（共 8 个文件），
`android/`、`ios/` 原生工程和 `www/` 都不进仓库（已写进 `mobile/.gitignore`），
构建时现场生成。这样网页上传/同步仓库都轻便，原生工程也不会和 Capacitor 版本脱节。

```
mobile/                   # 以下全部进仓库
├── .gitignore
├── README.md             # 本文件
├── capacitor.config.ts   # appId / appName / webDir 配置
├── package.json          # Capacitor 9.2.1（core / cli / android / ios）
├── package-lock.json     # 锁定依赖版本，云端 npm ci 用
├── scripts/
│   ├── sync-www.mjs              # 把 ../public 同步到 www/（见下）
│   └── install-android-icons.py  # 把图标装进生成的安卓工程
└── assets/icon.png       # 图标源图（1024×1024）

# 以下不进仓库，构建时生成：
# www/      sync-www 同步生成的前端
# android/  npx cap add android 生成（云端工作流或本地）
# ios/      npx cap add ios 生成（编译需 Mac）
```

前端同步方式：`scripts/sync-www.mjs` 把 `../public` 复制到 `www/`，
并把 `index.html` 里的 `/styles.css`、`/app.js` 绝对路径替换成相对路径
（App 本地文件环境里绝对路径会失效）。网页版源码不动，网站行为不变。
`public/app.js` 会自动判断：网页版用相对路径调 API，
在 App 内改连 `https://explorewordsrussianmatchax.onrender.com`；
服务器 `server.js` 已加 CORS 白名单（`capacitor://localhost`、`https://localhost` 等）。

## 安卓：云端出 APK（推荐，不用本地装环境）

仓库带了 GitHub Actions 工作流 `.github/workflows/android-apk.yml`：

1. 把代码推到 GitHub（`mobile/`、`public/` 有改动时会自动触发，也可以手动触发）。
2. 打开 GitHub 仓库页 → **Actions** → **Build Android APK** → **Run workflow**。
3. 等构建完成（绿勾），点进这次运行，页面底部 **Artifacts** 下载 `app-debug-apk`。
4. 解压得到 `app-debug.apk`，传到安卓手机上点击安装
   （需要允许「安装未知应用」，这是 debug 包的正常提示）。

工作流用 JDK 21（Capacitor 9 的安卓工程要求 Java 21，JDK 17 编不过）+ 官方 Android SDK。
因为仓库里没有 `android/` 工程，工作流会在云端依次：`npm ci` → 同步 `www/` →
`npx cap add android` 现场生成安卓工程 → `install-android-icons.py` 装图标 →
`cap sync android` → Gradle 打 debug APK → 上传 artifact。
这套流程已在本地用精简源码完整模拟验证过（只差最后 Gradle 编译需要 Android SDK）。

## 安卓：本地运行（可选）

需要：Node.js 22+、JDK 21、Android Studio（含 Android SDK）。

```bash
cd mobile
npm install
npm run sync-www                       # 同步前端到 www/
npx cap add android                    # 首次：现场生成安卓工程（之后不用重复）
python3 scripts/install-android-icons.py  # 装图标（需要 Pillow：pip install pillow）
npx cap sync android
npm run open:android  # 用 Android Studio 打开，连接手机或模拟器运行
# 或命令行出 debug 包：
cd android && ./gradlew assembleDebug
# APK 在 android/app/build/outputs/apk/debug/app-debug.apk
```

## iPhone（iOS）路径与费用

仓库里没有现成的 `ios/` 工程（精简结构，见上），在 Mac 上用
`npx cap add ios` 现场生成即可；但编译和上架有硬门槛：

- **必须用 Mac 电脑 + Xcode** 才能编译，Windows / Linux 做不了。
- 真机长期安装、TestFlight 内测、上架 App Store，都需要
  **Apple 开发者账号，99 美元/年**。
- 没有开发者账号时，只能在 Mac 上用免费 Apple ID 签名装到自己手机，
  有效期 7 天，到期要重装。

在 Mac 上的步骤：

```bash
cd mobile
npm install
npm run sync-www
npx cap add ios    # 首次：现场生成 iOS 工程（图标需在 Xcode 里把 assets/icon.png 拖进 AppIcon）
npx cap sync ios
npm run open:ios   # 用 Xcode 打开 ios/App，选自己的签名团队后运行/打包
```

## 诚实边界（当前状态）

- ✅ 精简源码已实测可从零生成安卓工程：同步前端 → cap add android → 装图标 →
  cap sync 全流程本地模拟通过；前端 API 地址切换与服务器 CORS 预检已实测。
- ⚠️ 云端工作流出的是 **debug APK**（调试签名）：能装手机试用，
  **不能上架** Google Play 等应用商店。正式上架要生成 release 签名密钥、
  打 AAB 包，并注册开发者账号（Google Play 一次性 25 美元）。
- ⚠️ 还没有在真机上验证过（构建环境无 Android SDK / Xcode），
  第一次拿到 APK 后请在手机上实测研究功能。
- ⚠️ App 依赖线上后端：Render 免费档 15 分钟无访问会休眠，
  App 冷启动第一次研究可能要等约 1 分钟唤醒，属正常现象。
- ⚠️ 记忆库目前存服务器本地文件，正式版需接 PostgreSQL（DATABASE_URL），
  否则 Render 重启/休眠可能丢数据；请定期用「导出 JSON」备份。
