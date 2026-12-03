import { LiveTranslationStatus, SubtitleCue, TranslationSettings } from '../types';

const CACHE_STORAGE_KEY = 'mkv_sub_translation_cache_v1';
const SETTINGS_STORAGE_KEY = 'mkv_player_settings_v1';

export type TranslationConfig = TranslationSettings;

export const DEFAULT_LOOKAHEAD_SECONDS = 3;

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined';
  } catch {
    return false;
  }
}

export function loadTranslationSettings(): TranslationConfig {
  try {
    if (hasLocalStorage()) {
      const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          deeplApiKey: parsed.deeplApiKey || '',
          deeplEndpoint: parsed.deeplEndpoint === 'pro' ? 'pro' : 'free',
          useGoogleFallback: parsed.useGoogleFallback ?? true,
          lookaheadSeconds:
            typeof parsed.lookaheadSeconds === 'number' && parsed.lookaheadSeconds >= 1
              ? parsed.lookaheadSeconds
              : DEFAULT_LOOKAHEAD_SECONDS,
        };
      }
    }
  } catch (e) {
    console.error('Failed to load settings', e);
  }
  return {
    deeplApiKey: '',
    deeplEndpoint: 'free',
    useGoogleFallback: true,
    lookaheadSeconds: DEFAULT_LOOKAHEAD_SECONDS,
  };
}

export function saveTranslationSettings(config: TranslationConfig): void {
  try {
    if (hasLocalStorage()) {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(config));
    }
  } catch (e) {
    console.error('Failed to save settings', e);
  }
}

const memoryCache: Record<string, string> = {};

export function getTranslationCache(): Record<string, string> {
  try {
    if (hasLocalStorage()) {
      const raw = localStorage.getItem(CACHE_STORAGE_KEY);
      return raw ? JSON.parse(raw) : { ...memoryCache };
    }
  } catch {
    // ignore
  }
  return { ...memoryCache };
}

function saveTranslationCache(cache: Record<string, string>): void {
  Object.assign(memoryCache, cache);
  try {
    if (hasLocalStorage()) {
      localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(cache));
    }
  } catch (e) {
    console.warn('LocalStorage full or quota reached', e);
  }
}

export function getCachedTranslationCount(): number {
  return Object.keys(getTranslationCache()).length;
}

export function clearTranslationCache(): void {
  for (const k of Object.keys(memoryCache)) delete memoryCache[k];
  if (hasLocalStorage()) {
    localStorage.removeItem(CACHE_STORAGE_KEY);
  }
}

/**
 * Hydrates any already-cached Chinese translations onto cues with 0 network cost.
 */
export function hydrateCuesFromCache(cues: SubtitleCue[]): {
  cues: SubtitleCue[];
  hydratedCount: number;
} {
  const cache = getTranslationCache();
  let hydratedCount = 0;
  const next = cues.map((cue) => {
    if (cue.textZh && cue.textZh.trim().length > 0) return cue;
    const hit = cache[cue.textEn.trim()];
    if (hit) {
      hydratedCount++;
      return { ...cue, textZh: hit };
    }
    return cue;
  });
  return { cues: next, hydratedCount };
}

export class RateLimitError extends Error {
  public readonly status: number;
  public readonly retryAfterMs: number | null;
  constructor(message: string, status: number, retryAfterMs: number | null = null) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = globalThis.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const seconds = Number(headerVal);
  if (!Number.isNaN(seconds) && seconds > 0) {
    return seconds * 1000;
  }
  const dateMs = Date.parse(headerVal);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return null;
}

/**
 * Adaptive Token-Bucket + Exponential Backoff + Circuit Breaker Pacer
 *
 * Anti-Risk-Control Rules:
 * 1. DeepL (Free/Pro): Strict concurrency = 1, min spacing 700ms + jitter (<= ~1.3 req/s),
 *    coalesces up to 15 cues per request. Handles 429 with exponential backoff + Retry-After;
 *    disables DeepL for session on 456 (quota exhausted) / 401 / 403 and falls back to Google.
 * 2. Google Translate (`translate_a/single?client=gtx`): Strict concurrency = 1, adaptive pacing
 *    starting at 2000ms + human jitter (150-500ms) (~0.42 req/s, far below Google's ~100 req/window trigger).
 *    Coalesces multiple cues inside the 3s lookahead window using clean newline separation.
 *    On 429, trips progressive cooldown (15s -> 45s -> 60s) and widens pacing up to 5000ms.
 */
export class AdaptiveRiskControlPacer {
  private lastDeepLAt = 0;
  private lastGoogleAt = 0;
  private deeplBackoffMs = 0;
  private deeplDisabled = false;

  private googleMinGapMs = 2000;
  private googleConsecutive429 = 0;
  private googleCooldownUntil = 0;

  resetSession(): void {
    this.deeplDisabled = false;
    this.deeplBackoffMs = 0;
  }

  isDeepLAvailable(config: TranslationConfig): boolean {
    return Boolean(config.deeplApiKey?.trim()) && !this.deeplDisabled;
  }

  getGoogleCooldownRemainingSec(): number {
    const rem = this.googleCooldownUntil - Date.now();
    return rem > 0 ? Math.ceil(rem / 1000) : 0;
  }

  getGoogleCurrentGapMs(): number {
    return this.googleMinGapMs;
  }

  async waitDeepLSlot(signal: AbortSignal): Promise<void> {
    const baseGap = 700 + Math.floor(Math.random() * 200);
    const requiredWait = Math.max(baseGap, this.deeplBackoffMs);
    const elapsed = Date.now() - this.lastDeepLAt;
    if (elapsed < requiredWait) {
      await abortableSleep(requiredWait - elapsed, signal);
    }
    this.lastDeepLAt = Date.now();
  }

  recordDeepLSuccess(): void {
    this.deeplBackoffMs = 0;
  }

  recordDeepLError(status: number, retryAfterMs: number | null): void {
    if (status === 456 || status === 403 || status === 401) {
      this.deeplDisabled = true;
      return;
    }
    if (status === 429 || status >= 500) {
      const nextBackoff = this.deeplBackoffMs > 0 ? this.deeplBackoffMs * 2 : 1500;
      const jitter = Math.floor(Math.random() * 500);
      this.deeplBackoffMs = Math.min(30_000, Math.max(retryAfterMs ?? 0, nextBackoff + jitter));
    }
  }

  async waitGoogleSlot(signal: AbortSignal): Promise<void> {
    const cooldownRem = this.googleCooldownUntil - Date.now();
    if (cooldownRem > 0) {
      throw new RateLimitError('Google 风控保护冷却中', 429, cooldownRem);
    }
    const jitter = 150 + Math.floor(Math.random() * 350);
    const requiredGap = this.googleMinGapMs + jitter;
    const elapsed = Date.now() - this.lastGoogleAt;
    if (elapsed < requiredGap) {
      await abortableSleep(requiredGap - elapsed, signal);
    }
    this.lastGoogleAt = Date.now();
  }

  recordGoogleSuccess(): void {
    this.googleConsecutive429 = 0;
    // Gently recover spacing back toward 2000ms after sustained successes
    if (this.googleMinGapMs > 2000) {
      this.googleMinGapMs = Math.max(2000, this.googleMinGapMs - 250);
    }
  }

  recordGoogle429(retryAfterMs: number | null): void {
    this.googleConsecutive429 += 1;
    const scheduleMs =
      this.googleConsecutive429 === 1
        ? 15_000
        : this.googleConsecutive429 === 2
          ? 45_000
          : 60_000;
    this.googleMinGapMs = Math.min(5000, this.googleMinGapMs + 1000);
    const cooldown = Math.max(scheduleMs, retryAfterMs ?? 0);
    this.googleCooldownUntil = Date.now() + cooldown;
  }
}

export const sharedPacer = new AdaptiveRiskControlPacer();

async function requestDeepLBatch(
  texts: string[],
  config: TranslationConfig,
  signal: AbortSignal,
  apiBaseUrl = ''
): Promise<string[]> {
  await sharedPacer.waitDeepLSlot(signal);

  const response = await fetch(`${apiBaseUrl}/api/translate/deepl`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      texts,
      apiKey: config.deeplApiKey.trim(),
      endpoint: config.deeplEndpoint,
    }),
    signal,
  });

  if (!response.ok) {
    const retryAfter = parseRetryAfterMs(response.headers.get('retry-after'));
    const errText = await response.text();
    sharedPacer.recordDeepLError(response.status, retryAfter);
    throw new RateLimitError(
      `DeepL HTTP ${response.status}: ${errText || response.statusText}`,
      response.status,
      retryAfter
    );
  }

  const data = (await response.json()) as { translations?: Array<{ text: string }> };
  if (Array.isArray(data.translations)) {
    sharedPacer.recordDeepLSuccess();
    return data.translations.map((t) => t.text);
  }
  throw new Error('DeepL 返回数据格式异常');
}

async function fetchGoogleTranslatedText(
  joinedText: string,
  signal: AbortSignal,
  apiBaseUrl = ''
): Promise<string> {
  // In browser, try direct fetch first (uses user's residential IP instead of shared datacenter IP;
  // translate.googleapis.com serves Access-Control-Allow-Origin: *).
  const isBrowser = typeof window !== 'undefined' && !apiBaseUrl;
  if (isBrowser) {
    try {
      const directUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=${encodeURIComponent(
        joinedText
      )}`;
      const directRes = await fetch(directUrl, { signal });
      if (directRes.status === 429) {
        const retryAfter = parseRetryAfterMs(directRes.headers.get('retry-after'));
        sharedPacer.recordGoogle429(retryAfter);
        throw new RateLimitError('Google HTTP 429', 429, retryAfter);
      }
      if (directRes.ok) {
        const data = await directRes.json();
        if (Array.isArray(data) && Array.isArray(data[0])) {
          return data[0].map((item: unknown[]) => String(item?.[0] ?? '')).join('');
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      if (err instanceof RateLimitError) throw err;
      // Network/CSP issue -> fall back to server proxy below
    }
  }

  const response = await fetch(`${apiBaseUrl}/api/translate/google`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: joinedText }),
    signal,
  });

  if (!response.ok) {
    const retryAfter = parseRetryAfterMs(response.headers.get('retry-after'));
    if (response.status === 429) {
      sharedPacer.recordGoogle429(retryAfter);
    }
    const errText = await response.text();
    throw new RateLimitError(
      `Google HTTP ${response.status}: ${errText || response.statusText}`,
      response.status,
      retryAfter
    );
  }

  const data = (await response.json()) as { text?: string };
  return data.text || '';
}

async function requestGoogleCoalescedBatch(
  texts: string[],
  signal: AbortSignal,
  apiBaseUrl = ''
): Promise<string[]> {
  if (texts.length === 0) return [];

  // Normalize internal newlines inside a cue so '\n' acts as a clean, natural line boundary
  const normalizedLines = texts.map((t) => t.replace(/\r?\n+/g, ' ').trim());

  await sharedPacer.waitGoogleSlot(signal);
  const rawOut = await fetchGoogleTranslatedText(normalizedLines.join('\n'), signal, apiBaseUrl);
  sharedPacer.recordGoogleSuccess();

  if (texts.length === 1) {
    return [rawOut.trim() || texts[0]];
  }

  const splitLines = rawOut
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (splitLines.length === texts.length) {
    return splitLines;
  }

  // Fallback: translate one by one under strict rate limiter if Google merged/split lines
  const results: string[] = [];
  for (let i = 0; i < normalizedLines.length; i++) {
    await sharedPacer.waitGoogleSlot(signal);
    const singleOut = await fetchGoogleTranslatedText(normalizedLines[i], signal, apiBaseUrl);
    sharedPacer.recordGoogleSuccess();
    results.push(singleOut.trim() || texts[i]);
  }
  return results;
}

export async function translateSingleBatch(
  texts: string[],
  config: TranslationConfig,
  signal: AbortSignal,
  apiBaseUrl = ''
): Promise<{ translations: string[]; engine: 'DeepL' | 'Google' }> {
  if (sharedPacer.isDeepLAvailable(config)) {
    try {
      const translations = await requestDeepLBatch(texts, config, signal, apiBaseUrl);
      return { translations, engine: 'DeepL' };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      if (!config.useGoogleFallback) throw err;
    }
  }

  if (config.useGoogleFallback) {
    const translations = await requestGoogleCoalescedBatch(texts, signal, apiBaseUrl);
    return { translations, engine: 'Google' };
  }

  throw new Error('未配置 DeepL API Key 且未启用 Google 翻译托底');
}

/**
 * PotPlayer-Style 3-Second Lookahead Sliding Window Translation Session.
 *
 * - Translates ONLY cues inside [currentTime - 0.5s, currentTime + lookaheadSeconds] (default 3s).
 * - Immediately aborts all pending timers & HTTP requests when stop() is called (e.g. closing video).
 */
export class LiveTranslationSession {
  private abortController = new AbortController();
  private stopped = false;
  private isProcessing = false;
  private currentTime = 0;
  private cuesRef: SubtitleCue[] = [];
  private failedCueIds = new Set<number>();
  private retryCounts = new Map<number, number>();
  private inFlightCueIds = new Set<number>();
  private pendingTrigger = false;
  private retryTimer: number | null = null;

  private config: TranslationConfig;
  private apiBaseUrl: string;
  private onTranslated: (updates: Map<number, string>) => void;
  private onStatus: (status: LiveTranslationStatus) => void;

  constructor(options: {
    config: TranslationConfig;
    apiBaseUrl?: string;
    onTranslated: (updates: Map<number, string>) => void;
    onStatus: (status: LiveTranslationStatus) => void;
  }) {
    this.config = options.config;
    this.apiBaseUrl = options.apiBaseUrl || '';
    this.onTranslated = options.onTranslated;
    this.onStatus = options.onStatus;
    sharedPacer.resetSession();
  }

  updateConfig(nextConfig: TranslationConfig): void {
    this.config = nextConfig;
    sharedPacer.resetSession();
    this.failedCueIds.clear();
    this.retryCounts.clear();
  }

  updateWindow(currentTime: number, cues: SubtitleCue[]): void {
    if (this.stopped) return;
    this.currentTime = currentTime;
    this.cuesRef = cues;

    const lookahead = this.config.lookaheadSeconds || DEFAULT_LOOKAHEAD_SECONDS;
    const windowStart = Math.max(0, currentTime - 0.5);
    const windowEnd = currentTime + lookahead;

    const cache = getTranslationCache();
    const cacheHits = new Map<number, string>();
    let hasUncachedInWindow = false;

    for (const cue of cues) {
      if (cue.end < windowStart || cue.start > windowEnd) continue;
      if (cue.textZh && cue.textZh.trim().length > 0) continue;

      const cleanEn = cue.textEn.trim();
      if (cache[cleanEn]) {
        cacheHits.set(cue.id, cache[cleanEn]);
      } else if (!this.failedCueIds.has(cue.id) && !this.inFlightCueIds.has(cue.id)) {
        hasUncachedInWindow = true;
      }
    }

    if (cacheHits.size > 0) {
      this.onTranslated(cacheHits);
    }

    if (hasUncachedInWindow) {
      if (this.isProcessing) {
        this.pendingTrigger = true;
      } else {
        void this.processLookaheadWindow();
      }
    } else if (!this.isProcessing) {
      const cooldown = sharedPacer.getGoogleCooldownRemainingSec();
      if (cooldown > 0 && !sharedPacer.isDeepLAvailable(this.config)) {
        this.onStatus({
          state: 'cooldown',
          engine: 'Google',
          detail: `Google 风控保护冷却中 (${cooldown}s)`,
          cooldownRemainingSec: cooldown,
        });
      } else {
        this.onStatus({
          state: 'cached',
          engine: 'Cache',
          detail: `${lookahead}s 预读缓冲区已就绪`,
        });
      }
    }
  }

  private getUncachedWindowCues(): SubtitleCue[] {
    const lookahead = this.config.lookaheadSeconds || DEFAULT_LOOKAHEAD_SECONDS;
    const windowStart = Math.max(0, this.currentTime - 0.5);
    const windowEnd = this.currentTime + lookahead;
    const cache = getTranslationCache();

    return this.cuesRef
      .filter((cue) => {
        if (cue.end < windowStart || cue.start > windowEnd) return false;
        if (cue.textZh && cue.textZh.trim().length > 0) return false;
        if (this.failedCueIds.has(cue.id) || this.inFlightCueIds.has(cue.id)) return false;
        if (cache[cue.textEn.trim()]) return false;
        return true;
      })
      .slice(0, 10);
  }

  private async processLookaheadWindow(): Promise<void> {
    if (this.stopped || this.isProcessing) return;
    this.isProcessing = true;

    try {
      while (!this.stopped && !this.abortController.signal.aborted) {
        const batch = this.getUncachedWindowCues();
        if (batch.length === 0) break;

        for (const c of batch) this.inFlightCueIds.add(c.id);
        const texts = batch.map((c) => c.textEn.trim());

        const engineHint = sharedPacer.isDeepLAvailable(this.config) ? 'DeepL' : 'Google';
        this.onStatus({
          state: 'translating',
          engine: engineHint,
          detail: `实时翻译 (${this.config.lookaheadSeconds || 3}s 预读 · ${batch.length} 句)`,
        });

        try {
          const { translations, engine } = await translateSingleBatch(
            texts,
            this.config,
            this.abortController.signal,
            this.apiBaseUrl
          );

          if (this.stopped || this.abortController.signal.aborted) break;

          const cache = getTranslationCache();
          const updates = new Map<number, string>();
          for (let i = 0; i < batch.length; i++) {
            const cue = batch[i];
            const zh = translations[i];
            if (zh && zh.trim().length > 0) {
              updates.set(cue.id, zh);
              cache[cue.textEn.trim()] = zh;
              this.retryCounts.delete(cue.id);
            }
          }
          saveTranslationCache(cache);

          if (updates.size > 0) {
            this.onTranslated(updates);
          }

          this.onStatus({
            state: 'cached',
            engine,
            detail: `${engine} · 3秒缓冲已缓存`,
          });
        } catch (err: unknown) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            break;
          }

          if (err instanceof RateLimitError && err.status === 429) {
            const cooldown = sharedPacer.getGoogleCooldownRemainingSec();
            this.onStatus({
              state: 'cooldown',
              engine: engineHint,
              detail:
                cooldown > 0
                  ? `触发限流保护，冷却 ${cooldown}s 后自动恢复`
                  : '请求过快，已触发指数退避保护',
              cooldownRemainingSec: cooldown || undefined,
            });
            if (cooldown > 0 && !this.stopped) {
              if (this.retryTimer !== null) globalThis.clearTimeout(this.retryTimer);
              this.retryTimer = globalThis.setTimeout(() => {
                this.retryTimer = null;
                if (!this.stopped) {
                  this.updateWindow(this.currentTime, this.cuesRef);
                }
              }, cooldown * 1000 + 250) as unknown as number;
            }
            break;
          }

          // Transient 5xx or network failure -> retry up to 2 times with short abortable delay
          const isTransient = !(err instanceof RateLimitError) || err.status >= 500;
          let shouldRetryLater = false;
          for (const c of batch) {
            const nextTry = (this.retryCounts.get(c.id) ?? 0) + 1;
            this.retryCounts.set(c.id, nextTry);
            if (isTransient && nextTry <= 2) {
              shouldRetryLater = true;
            } else {
              this.failedCueIds.add(c.id);
            }
          }

          if (shouldRetryLater && !this.stopped) {
            this.onStatus({
              state: 'buffering',
              engine: engineHint,
              detail: '上游短暂波动，正在自动重试…',
            });
            for (const c of batch) this.inFlightCueIds.delete(c.id);
            await abortableSleep(1200, this.abortController.signal).catch(() => {});
            continue;
          }

          this.onStatus({
            state: 'error',
            engine: 'None',
            detail: err instanceof Error ? err.message.slice(0, 120) : '翻译请求失败',
          });
          break;
        } finally {
          for (const c of batch) this.inFlightCueIds.delete(c.id);
        }

        if (!this.pendingTrigger && this.getUncachedWindowCues().length === 0) {
          break;
        }
        this.pendingTrigger = false;
      }
    } finally {
      this.isProcessing = false;
    }
  }

  /**
   * Immediately terminates all background translation activity & aborts active HTTP requests.
   */
  stop(reason = '已停止后台翻译'): void {
    if (this.stopped) return;
    this.stopped = true;
    this.pendingTrigger = false;
    this.inFlightCueIds.clear();
    if (this.retryTimer !== null) {
      globalThis.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.abortController.abort();
    this.onStatus({
      state: 'stopped',
      engine: 'None',
      detail: reason,
    });
  }
}
