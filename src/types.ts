export type SubtitlePreset = 
  | 'yyets'       // 人人字幕组
  | 'tencent'     // 腾讯视频
  | 'iqiyi'       // 爱奇艺
  | 'douyu'       // 斗鱼
  | 'bilibili'    // 哔哩哔哩
  | 'imax'        // IMAX
  | 'hbo'         // HBO
  | 'netflix'     // Netflix
  | 'youtube';    // YouTube

export interface SubtitlePresetInfo {
  id: SubtitlePreset;
  name: string;
  tag: string;
  description: string;
  sampleZh: string;
  sampleEn: string;
}

export interface SubtitleCue {
  id: number;
  start: number; // in seconds
  end: number;   // in seconds
  textEn: string;
  textZh?: string;
}

export interface SubtitleTrack {
  id: string;
  name: string;
  lang: string;
  cues: SubtitleCue[];
  trackNumber?: number;
  codecId?: string;
  isEmbedded?: boolean;
  isCustom?: boolean;
  isImageSubtitle?: boolean;
}

export interface VideoSource {
  id: string;
  name: string;
  url: string;
  size?: string;
  format: string;
  duration?: number;
  isDemo?: boolean;
  subtitles: SubtitleTrack[];
}

export type SubtitleDisplayMode = 'bilingual' | 'zh-only' | 'en-only';

export interface TranslationSettings {
  deeplApiKey: string;
  deeplEndpoint: 'free' | 'pro';
  useGoogleFallback: boolean;
  lookaheadSeconds: number; // Default 3s PotPlayer-style lookahead buffer
}

export type LiveTranslationState =
  | 'idle'
  | 'buffering'
  | 'translating'
  | 'cached'
  | 'cooldown'
  | 'paused'
  | 'stopped'
  | 'error';

export interface LiveTranslationStatus {
  state: LiveTranslationState;
  engine: 'DeepL' | 'Google' | 'Cache' | 'None';
  detail: string;
  cooldownRemainingSec?: number;
}
