import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  FolderOpen,
  FileText,
  Sparkles,
  Gauge,
  Languages,
  Download,
  Settings,
  Maximize,
  HelpCircle,
  Film,
  Check,
  Power,
} from 'lucide-react';
import { SubtitlePreset, SubtitleTrack, SubtitleDisplayMode, VideoSource } from '../types';
import { SUBTITLE_PRESETS } from '../data/presets';
import { DEMO_VIDEOS } from '../data/demoVideos';

interface ContextMenuPosition {
  x: number;
  y: number;
}

interface PotPlayerContextMenuProps {
  position: ContextMenuPosition | null;
  onClose: () => void;
  hasVideo: boolean;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onCloseVideo: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onOpenFile: () => void;
  onLoadSubtitle: () => void;
  onSelectDemoVideo: (video: VideoSource) => void;
  playbackRate: number;
  onPlaybackRateChange: (rate: number) => void;
  currentPreset: SubtitlePreset;
  onPresetChange: (preset: SubtitlePreset) => void;
  subtitleTracks: SubtitleTrack[];
  activeSubtitleId: string | null;
  onSelectSubtitleTrack: (id: string | null) => void;
  displayMode: SubtitleDisplayMode;
  onDisplayModeChange: (mode: SubtitleDisplayMode) => void;
  liveTranslateEnabled: boolean;
  onToggleLiveTranslate: () => void;
  onExportAss: () => void;
  onOpenSettings: () => void;
  onOpenHotkeys: () => void;
}

export const PotPlayerContextMenu: React.FC<PotPlayerContextMenuProps> = ({
  position,
  onClose,
  hasVideo,
  isPlaying,
  onTogglePlay,
  onCloseVideo,
  isFullscreen,
  onToggleFullscreen,
  onOpenFile,
  onLoadSubtitle,
  onSelectDemoVideo,
  playbackRate,
  onPlaybackRateChange,
  currentPreset,
  onPresetChange,
  subtitleTracks,
  activeSubtitleId,
  onSelectSubtitleTrack,
  displayMode,
  onDisplayModeChange,
  liveTranslateEnabled,
  onToggleLiveTranslate,
  onExportAss,
  onOpenSettings,
  onOpenHotkeys,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [activeSubmenu, setActiveSubmenu] = useState<string | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    if (position) {
      window.addEventListener('mousedown', handleClickOutside);
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [position, onClose]);

  if (!position) return null;

  const adjustedX = Math.min(position.x, window.innerWidth - 250);
  const adjustedY = Math.min(position.y, window.innerHeight - 410);

  return (
    <div
      ref={menuRef}
      className="fixed z-50 w-64 bg-[#222222]/98 text-[#dddddd] border border-[#444444] rounded shadow-2xl py-1 text-xs select-none backdrop-blur"
      style={{ left: `${Math.max(10, adjustedX)}px`, top: `${Math.max(10, adjustedY)}px` }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* File & Load */}
      <button
        onClick={() => {
          onOpenFile();
          onClose();
        }}
        className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#3d9be9] hover:text-white transition-colors"
      >
        <span className="flex items-center space-x-2">
          <FolderOpen className="w-3.5 h-3.5" />
          <span>打开本地 MKV (自动提取内嵌字幕)…</span>
        </span>
        <span className="text-[#888888] text-[11px]">Ctrl+O</span>
      </button>

      {/* Demo Video submenu */}
      <div className="relative group" onMouseEnter={() => setActiveSubmenu('demo')}>
        <div className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#3d9be9] hover:text-white transition-colors cursor-pointer">
          <span className="flex items-center space-x-2">
            <Film className="w-3.5 h-3.5 text-blue-400" />
            <span>内置演示 MKV 视频</span>
          </span>
          <span>▶</span>
        </div>
        {activeSubmenu === 'demo' && (
          <div className="absolute left-full top-0 ml-0.5 w-64 bg-[#222222] border border-[#444444] rounded shadow-2xl py-1 text-xs">
            {DEMO_VIDEOS.map((demo) => (
              <button
                key={demo.id}
                onClick={() => {
                  onSelectDemoVideo(demo);
                  onClose();
                }}
                className="w-full text-left px-3 py-2 hover:bg-[#3d9be9] hover:text-white flex flex-col"
              >
                <span className="font-semibold">{demo.name.split('.')[0]}</span>
                <span className="text-[10px] text-[#888888]">
                  {demo.format} · {demo.size}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <button
        onClick={() => {
          onLoadSubtitle();
          onClose();
        }}
        className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#3d9be9] hover:text-white transition-colors"
      >
        <span className="flex items-center space-x-2">
          <FileText className="w-3.5 h-3.5 text-[#9ca3af]" />
          <span>载入外部字幕 (.srt/.ass 备选)…</span>
        </span>
      </button>

      {hasVideo && (
        <button
          onClick={() => {
            onCloseVideo();
            onClose();
          }}
          className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-red-600 hover:text-white text-red-300 transition-colors"
        >
          <span className="flex items-center space-x-2">
            <Power className="w-3.5 h-3.5" />
            <span>关闭视频 (立即终止后台翻译)</span>
          </span>
          <span className="text-[11px] opacity-75">Ctrl+W</span>
        </button>
      )}

      <div className="border-t border-[#333333] my-1" />

      {/* Playback Controls */}
      <button
        onClick={() => {
          onTogglePlay();
          onClose();
        }}
        className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#3d9be9] hover:text-white transition-colors"
      >
        <span className="flex items-center space-x-2">
          {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          <span>{isPlaying ? '暂停' : '播放'}</span>
        </span>
        <span className="text-[#888888] text-[11px]">空格</span>
      </button>

      <button
        onClick={() => {
          onToggleFullscreen();
          onClose();
        }}
        className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#3d9be9] hover:text-white transition-colors"
      >
        <span className="flex items-center space-x-2">
          <Maximize className="w-3.5 h-3.5" />
          <span>{isFullscreen ? '退出全屏' : '全屏'}</span>
        </span>
        <span className="text-[#888888] text-[11px]">Enter / F</span>
      </button>

      <div className="border-t border-[#333333] my-1" />

      {/* Subtitle Style Presets Submenu */}
      <div className="relative group" onMouseEnter={() => setActiveSubmenu('preset')}>
        <div className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#3d9be9] hover:text-white transition-colors cursor-pointer">
          <span className="flex items-center space-x-2">
            <Sparkles className="w-3.5 h-3.5 text-yellow-400" />
            <span className="font-semibold text-yellow-200">字幕风格预设 (9种)</span>
          </span>
          <span>▶</span>
        </div>
        {activeSubmenu === 'preset' && (
          <div className="absolute left-full top-0 ml-0.5 w-64 bg-[#222222] border border-[#444444] rounded shadow-2xl py-1 text-xs">
            <div className="px-3 py-1 font-bold text-[#888888] border-b border-[#333333]">
              平台外观风格预设
            </div>
            {SUBTITLE_PRESETS.map((p) => (
              <button
                key={p.id}
                onClick={() => {
                  onPresetChange(p.id);
                  onClose();
                }}
                className={`w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#3d9be9] hover:text-white ${
                  currentPreset === p.id ? 'bg-[#3d9be9]/30 text-white font-bold' : ''
                }`}
              >
                <div>
                  <div>{p.name}</div>
                  <div className="text-[10px] text-[#888888] font-normal">{p.tag}</div>
                </div>
                {currentPreset === p.id && <Check className="w-3.5 h-3.5 text-white" />}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Subtitle Track / Display Mode Submenu */}
      <div className="relative group" onMouseEnter={() => setActiveSubmenu('subtitles')}>
        <div className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#3d9be9] hover:text-white transition-colors cursor-pointer">
          <span className="flex items-center space-x-2">
            <FileText className="w-3.5 h-3.5" />
            <span>内嵌 / 外挂字幕轨</span>
          </span>
          <span>▶</span>
        </div>
        {activeSubmenu === 'subtitles' && (
          <div className="absolute left-full top-0 ml-0.5 w-64 bg-[#222222] border border-[#444444] rounded shadow-2xl py-1 text-xs">
            <div className="px-3 py-1 font-bold text-[#888888] border-b border-[#333333]">
              字幕选择
            </div>
            <button
              onClick={() => {
                onSelectSubtitleTrack(null);
                onClose();
              }}
              className={`w-full text-left px-3 py-1.5 hover:bg-[#3d9be9] hover:text-white flex justify-between ${
                activeSubtitleId === null ? 'text-[#38bdf8] font-bold' : ''
              }`}
            >
              <span>关闭字幕 (停止后台翻译)</span>
              {activeSubtitleId === null && <Check className="w-3.5 h-3.5" />}
            </button>
            {subtitleTracks.map((t) => (
              <button
                key={t.id}
                disabled={t.isImageSubtitle}
                onClick={() => {
                  if (!t.isImageSubtitle) {
                    onSelectSubtitleTrack(t.id);
                    onClose();
                  }
                }}
                className={`w-full text-left px-3 py-1.5 flex justify-between truncate ${
                  t.isImageSubtitle
                    ? 'text-[#666] cursor-not-allowed'
                    : activeSubtitleId === t.id
                      ? 'text-[#38bdf8] font-bold hover:bg-[#3d9be9] hover:text-white'
                      : 'hover:bg-[#3d9be9] hover:text-white'
                }`}
              >
                <span className="truncate">{t.name}</span>
                {activeSubtitleId === t.id && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            ))}

            <div className="px-3 py-1 font-bold text-[#888888] border-t border-[#333333] mt-1 pt-1">
              显示语言
            </div>
            {(['bilingual', 'zh-only', 'en-only'] as SubtitleDisplayMode[]).map((mode) => (
              <button
                key={mode}
                onClick={() => {
                  onDisplayModeChange(mode);
                  onClose();
                }}
                className={`w-full text-left px-3 py-1.5 hover:bg-[#3d9be9] hover:text-white flex justify-between ${
                  displayMode === mode ? 'text-[#38bdf8] font-bold' : ''
                }`}
              >
                <span>
                  {mode === 'bilingual' ? '中英双语' : mode === 'zh-only' ? '仅中文' : '仅英文'}
                </span>
                {displayMode === mode && <Check className="w-3.5 h-3.5" />}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Speed Submenu */}
      <div className="relative group" onMouseEnter={() => setActiveSubmenu('speed')}>
        <div className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#3d9be9] hover:text-white transition-colors cursor-pointer">
          <span className="flex items-center space-x-2">
            <Gauge className="w-3.5 h-3.5" />
            <span>播放速度 ({playbackRate}x)</span>
          </span>
          <span>▶</span>
        </div>
        {activeSubmenu === 'speed' && (
          <div className="absolute left-full top-0 ml-0.5 w-32 bg-[#222222] border border-[#444444] rounded shadow-2xl py-1 text-xs">
            {[0.5, 0.75, 1.0, 1.25, 1.5, 2.0].map((rate) => (
              <button
                key={rate}
                onClick={() => {
                  onPlaybackRateChange(rate);
                  onClose();
                }}
                className={`w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#3d9be9] hover:text-white ${
                  playbackRate === rate ? 'text-[#38bdf8] font-bold' : ''
                }`}
              >
                <span>{rate}x</span>
                {playbackRate === rate && <Check className="w-3.5 h-3.5" />}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="border-t border-[#333333] my-1" />

      {/* Live Translation Toggle & Export */}
      <button
        onClick={() => {
          onToggleLiveTranslate();
          onClose();
        }}
        className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#3d9be9] hover:text-white transition-colors"
      >
        <span className="flex items-center space-x-2 text-[#38bdf8] font-medium">
          <Languages className="w-3.5 h-3.5" />
          <span>{liveTranslateEnabled ? '暂停 3 秒实时字幕翻译' : '开启 3 秒实时字幕翻译'}</span>
        </span>
        {liveTranslateEnabled && <Check className="w-3.5 h-3.5 text-[#38bdf8]" />}
      </button>

      <button
        onClick={() => {
          onExportAss();
          onClose();
        }}
        className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#3d9be9] hover:text-white transition-colors"
      >
        <span className="flex items-center space-x-2">
          <Download className="w-3.5 h-3.5" />
          <span>导出当前已译 ASS 字幕</span>
        </span>
      </button>

      <div className="border-t border-[#333333] my-1" />

      <button
        onClick={() => {
          onOpenSettings();
          onClose();
        }}
        className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#3d9be9] hover:text-white transition-colors"
      >
        <span className="flex items-center space-x-2">
          <Settings className="w-3.5 h-3.5" />
          <span>DeepL API 与防风控配置…</span>
        </span>
      </button>

      <button
        onClick={() => {
          onOpenHotkeys();
          onClose();
        }}
        className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#3d9be9] hover:text-white transition-colors"
      >
        <span className="flex items-center space-x-2">
          <HelpCircle className="w-3.5 h-3.5" />
          <span>快捷键指南…</span>
        </span>
      </button>
    </div>
  );
};
