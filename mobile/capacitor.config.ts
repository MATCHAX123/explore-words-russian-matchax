import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.matchax.explorewordsrussian',
  appName: 'Slovo',
  webDir: 'www',
  // App 内页面来源：iOS 为 capacitor://localhost，Android 为 https://localhost，
  // 与 server.js 的 CORS 白名单对应。后端地址写在 public/app.js 的 API_BASE 里，
  // App 包内不含 GEMINI_API_KEY 等任何密钥。
};

export default config;
