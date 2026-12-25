'use strict';
/**
 * Google Gemini REST 调用。API Key 只从环境变量 GEMINI_API_KEY 读取，
 * 绝不写进代码、绝不返回给前端、错误信息里绝不包含 Key。
 */

const DEFAULT_MODEL = 'gemini-3.5-flash';

function getModel() {
  return process.env.GEMINI_MODEL || DEFAULT_MODEL;
}

function isConfigured() {
  return Boolean(process.env.GEMINI_API_KEY);
}

class GeminiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.code = code;
    this.status = status || 502;
  }
}

function parseJsonLoose(text) {
  if (!text) throw new GeminiError('GEMINI_EMPTY', 'Gemini 返回了空内容，请重试。');
  try {
    return JSON.parse(text);
  } catch (_) {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch (_) { /* fall through */ }
    }
    throw new GeminiError('GEMINI_BAD_JSON', 'Gemini 返回的内容不是合法 JSON，请重试一次。');
  }
}

/** 发送提示词，要求结构化 JSON 输出，返回解析后的对象。 */
async function generateJson(prompt, { timeoutMs = 120000 } = {}) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    throw new GeminiError(
      'GEMINI_NOT_CONFIGURED',
      '尚未配置 Gemini API Key：请在服务器环境变量里设置 GEMINI_API_KEY（本地见 README，Render 在后台 Environment 里填）。在配置之前不会生成任何研究结果，也不会用假数据冒充。',
      503
    );
  }
  // 主模型繁忙（503）/限流（429）/下线（404）时自动切换备用模型，
  // 避免用户直接看到调用失败。顺序：环境变量模型 → 备用链（去重）。
  const models = [...new Set([getModel(), 'gemini-3.6-flash', 'gemini-flash-latest', 'gemini-3.5-flash-lite'])];
  let lastError = null;
  for (const model of models) {
    try {
      return await generateJsonWithModel(key, model, prompt, timeoutMs);
    } catch (err) {
      lastError = err;
      const retryable = err && (err.code === 'GEMINI_HTTP_503' || err.code === 'GEMINI_HTTP_429' ||
        err.code === 'GEMINI_HTTP_404' || err.code === 'GEMINI_TIMEOUT' || err.code === 'GEMINI_NETWORK');
      if (!retryable) throw err;
    }
  }
  throw lastError;
}

async function generateJsonWithModel(key, model, prompt, timeoutMs) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.3, responseMimeType: 'application/json' },
      }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new GeminiError('GEMINI_TIMEOUT', 'Gemini 研究超时，请稍后重试；已保存的研究不会丢失。', 504);
    }
    throw new GeminiError('GEMINI_NETWORK', '无法连接 Gemini 服务，请检查网络后重试。', 502);
  } finally {
    clearTimeout(timer);
  }

  const raw = await res.text();
  if (!res.ok) {
    let hint = '';
    if (res.status === 400) hint = '（请求被拒绝，可能是模型名 GEMINI_MODEL 不可用，请核对 README）';
    if (res.status === 401 || res.status === 403) hint = '（API Key 无效或无权限，请在 Google AI Studio 核对后更新环境变量）';
    if (res.status === 429) hint = '（已达到 Gemini 配额/速率限制，请稍后再试或查看用量）';
    throw new GeminiError('GEMINI_HTTP_' + res.status, `Gemini 调用失败（HTTP ${res.status}）${hint}。`, 502);
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (_) {
    throw new GeminiError('GEMINI_BAD_RESPONSE', 'Gemini 返回了无法解析的响应，请重试。');
  }
  const parts = data && data.candidates && data.candidates[0] &&
    data.candidates[0].content && data.candidates[0].content.parts;
  const text = Array.isArray(parts) ? parts.map((p) => p.text || '').join('') : '';
  return parseJsonLoose(text);
}

module.exports = { generateJson, isConfigured, getModel, GeminiError, DEFAULT_MODEL };
