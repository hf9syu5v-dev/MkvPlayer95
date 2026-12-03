import React from 'react';
import {
  FolderOpen,
  Settings,
  Keyboard,
  Languages,
  Sparkles,
  Maximize2,
  Minimize2,
  X,
  Power,
} from 'lucide-react';
import { LiveTranslationStatus, SubtitlePreset } from '../types';
import { SUBTITLE_PRESETS } from '../data/presets';

interface TitleBarProps {
  title: string;
  hasVideo: boolean;
  currentPreset: SubtitlePreset;
  onPresetChange: (preset: SubtitlePreset) => void;
  onOpenFile: () => void;
  onCloseVideo: () => void;
  onOpenSettings: () => void;
  onOpenHotkeys: () => void;
  liveTranslateEnabled: boolean;
  onToggleLiveTranslate: () => void;
  liveStatus: LiveTranslationStatus;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  title,
  hasVideo,
  currentPreset,
  onPresetChange,
  onOpenFile,
  onCloseVideo,
  onOpenSettings,
  onOpenHotkeys,
  liveTranslateEnabled,
  onToggleLiveTranslate,
  liveStatus,
  isFullscreen,
  onToggleFullscreen,
}) => {
  const isTranslatingNow = liveStatus.state === 'translating';
  const isCooldown = liveStatus.state === 'cooldown';

  return (
    <header className="h-9 bg-[#181818] border-b border-[#2a2a2a] flex items-center justify-between px-3 text-xs select-none z-30 transition-opacity">
      {/* Left: PotPlayer Icon & Title */}
      <div className="flex items-center space-x-2 overflow-hidden">
        <div className="flex items-center space-x-1.5 text-[#3d9be9] font-bold tracking-tight">
          <div className="w-4 h-4 rounded bg-[#3d9be9] flex items-center justify-center text-black font-black text-[10px]">
            ▶
          </div>
          <span className="text-[#e2e8f0] font-semibold text-[13px] hidden sm:inline">
            MkvPlayer95
          </span>
        </div>

        <span className="text-[#4b5563] text-sm">|</span>

        <div
          className="truncate max-w-[220px] md:max-w-[380px] text-[#cbd5e1] hover:text-white cursor-default"
          title={title}
        >
          {hasVideo ? title : '未加载视频 — 请打开或拖放 MKV 文件'}
        </div>
      </div>

      {/* Right: Quick Actions */}
      <div className="flex items-center space-x-1.5">
        {/* Preset Selector */}
        <div className="flex items-center space-x-1 bg-[#222222] px-2 py-0.5 rounded border border-[#333333]">
          <Sparkles className="w-3.5 h-3.5 text-[#eab308]" />
          <span className="text-[#94a3b8] hidden md:inline">风格:</span>
          <select
            value={currentPreset}
            onChange={(e) => onPresetChange(e.target.value as SubtitlePreset)}
            className="bg-transparent text-[#e2e8f0] font-medium text-xs focus:outline-none cursor-pointer"
          >
            {SUBTITLE_PRESETS.map((p) => (
              <option key={p.id} value={p.id} className="bg-[#1f1f1f] text-white">
                {p.name}
              </option>
            ))}
          </select>
        </div>

        {/* Live 3s Lookahead Translation Toggle */}
        <button
          onClick={onToggleLiveTranslate}
          className={`flex items-center space-x-1 px-2 py-1 rounded text-xs transition-colors border ${
            !liveTranslateEnabled
              ? 'bg-[#202020] text-[#777] border-[#303030] hover:text-white'
              : isCooldown
                ? 'bg-amber-950/60 text-amber-300 border-amber-600/60'
                : isTranslatingNow
                  ? 'bg-[#1e293b] text-[#38bdf8] border-[#0284c7]'
                  : 'bg-[#1a2733] text-[#7dd3fc] hover:text-white border-[#2d4a63]'
          }`}
          title={
            liveTranslateEnabled
              ? `实时翻译已开启 (${liveStatus.detail})，点击暂停`
              : '实时翻译已暂停，点击开启 3 秒预读翻译'
          }
        >
          <Languages className={`w-3.5 h-3.5 ${isTranslatingNow ? 'animate-pulse' : ''}`} />
          <span className="hidden sm:inline">
            {!liveTranslateEnabled
              ? '翻译已关'
              : isCooldown
                ? `限流冷却 ${liveStatus.cooldownRemainingSec || ''}s`
                : isTranslatingNow
                  ? '3s缓冲译中'
                  : '3s实时翻译'}
          </span>
        </button>

        {/* Open MKV File */}
        <button
          onClick={onOpenFile}
          className="p-1 hover:bg-[#2e2e2e] rounded text-[#cbd5e1] hover:text-white transition-colors"
          title="打开 MKV 文件 (Ctrl+O)"
        >
          <FolderOpen className="w-4 h-4" />
        </button>

        {/* Close Video (immediately stops extraction & translation) */}
        {hasVideo && (
          <button
            onClick={onCloseVideo}
            className="flex items-center space-x-1 px-1.5 py-1 hover:bg-red-900/60 rounded text-[#cbd5e1] hover:text-red-200 transition-colors"
            title="关闭当前视频并立即停止后台翻译 (Ctrl+W)"
          >
            <Power className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">关闭视频</span>
          </button>
        )}

        {/* Settings */}
        <button
          onClick={onOpenSettings}
          className="p-1 hover:bg-[#2e2e2e] rounded text-[#cbd5e1] hover:text-white transition-colors"
          title="翻译风控与 DeepL Key 设置"
        >
          <Settings className="w-4 h-4" />
        </button>

        {/* Hotkeys */}
        <button
          onClick={onOpenHotkeys}
          className="p-1 hover:bg-[#2e2e2e] rounded text-[#cbd5e1] hover:text-white transition-colors"
          title="快捷键指南"
        >
          <Keyboard className="w-4 h-4" />
        </button>

        {/* Fullscreen & Window Controls */}
        <div className="flex items-center pl-2 space-x-1 border-l border-[#333333]">
          <button
            onClick={onToggleFullscreen}
            className="p-1 hover:bg-[#2e2e2e] rounded text-[#9ca3af] hover:text-white"
            title={isFullscreen ? '退出全屏 (Esc)' : '全屏 (F / Enter)'}
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
          {hasVideo && (
            <button
              onClick={onCloseVideo}
              className="p-1 hover:bg-red-600 rounded text-[#9ca3af] hover:text-white"
              title="关闭视频并停止所有后台翻译任务"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
