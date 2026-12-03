import React, { useState, useRef } from 'react';
import { 
  Play, 
  Pause, 
  Square, 
  RotateCcw, 
  RotateCw, 
  Volume2, 
  VolumeX, 
  Maximize, 
  Minimize, 
  Captions, 
  Sparkles,
  Gauge
} from 'lucide-react';
import { SubtitlePreset, SubtitleTrack, SubtitleDisplayMode } from '../types';
import { SUBTITLE_PRESETS } from '../data/presets';

interface ControlsBarProps {
  isPlaying: boolean;
  onTogglePlay: () => void;
  onStop: () => void;
  currentTime: number;
  duration: number;
  onSeek: (time: number) => void;
  volume: number;
  isMuted: boolean;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  playbackRate: number;
  onPlaybackRateChange: (rate: number) => void;
  currentPreset: SubtitlePreset;
  onPresetChange: (preset: SubtitlePreset) => void;
  subtitleTracks: SubtitleTrack[];
  activeSubtitleId: string | null;
  onSelectSubtitleTrack: (id: string | null) => void;
  displayMode: SubtitleDisplayMode;
  onDisplayModeChange: (mode: SubtitleDisplayMode) => void;
}

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export const ControlsBar: React.FC<ControlsBarProps> = ({
  isPlaying,
  onTogglePlay,
  onStop,
  currentTime,
  duration,
  onSeek,
  volume,
  isMuted,
  onVolumeChange,
  onToggleMute,
  isFullscreen,
  onToggleFullscreen,
  playbackRate,
  onPlaybackRateChange,
  currentPreset,
  onPresetChange,
  subtitleTracks,
  activeSubtitleId,
  onSelectSubtitleTrack,
  displayMode,
  onDisplayModeChange,
}) => {
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverX, setHoverX] = useState<number>(0);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [showSubMenu, setShowSubMenu] = useState(false);
  const [showPresetMenu, setShowPresetMenu] = useState(false);
  const progressBarRef = useRef<HTMLDivElement>(null);

  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;

  const handleProgressMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!progressBarRef.current || duration <= 0) return;
    const rect = progressBarRef.current.getBoundingClientRect();
    const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverTime(pos * duration);
    setHoverX(e.clientX - rect.left);
  };

  const handleProgressClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!progressBarRef.current || duration <= 0) return;
    const rect = progressBarRef.current.getBoundingClientRect();
    const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(pos * duration);
  };

  return (
    <div 
      className="bg-[#1b1b1b]/95 backdrop-blur border-t border-[#2e2e2e] select-none text-[#d0d0d0] z-30 transition-all shadow-2xl"
      onClick={(e) => e.stopPropagation()}
    >
      {/* 1. Scrubber Progress Bar */}
      <div 
        ref={progressBarRef}
        onMouseMove={handleProgressMouseMove}
        onMouseLeave={() => setHoverTime(null)}
        onClick={handleProgressClick}
        className="relative h-2.5 w-full bg-[#2a2a2a] cursor-pointer group hover:h-3 transition-all"
      >
        {/* Buffered / Played Track */}
        <div 
          className="absolute left-0 top-0 bottom-0 bg-[#3d9be9] group-hover:bg-[#4eaeff] transition-all"
          style={{ width: `${progressPercent}%` }}
        />

        {/* Scrubber Knob */}
        <div 
          className="absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 bg-white rounded-full shadow-md transition-transform scale-0 group-hover:scale-100 pointer-events-none"
          style={{ left: `calc(${progressPercent}% - 7px)` }}
        />

        {/* Hover Time Tooltip */}
        {hoverTime !== null && (
          <div 
            className="absolute -top-7 transform -translate-x-1/2 bg-[#111111] border border-[#444] text-white text-[11px] px-2 py-0.5 rounded shadow pointer-events-none font-mono"
            style={{ left: `${hoverX}px` }}
          >
            {formatTime(hoverTime)}
          </div>
        )}
      </div>

      {/* 2. Control Buttons & Sliders */}
      <div className="flex items-center justify-between px-3 py-1.5 text-xs">
        {/* Left Section: Playback buttons, Time */}
        <div className="flex items-center space-x-1.5">
          {/* Play/Pause */}
          <button
            onClick={onTogglePlay}
            className="w-8 h-8 rounded flex items-center justify-center text-white hover:bg-[#333333] transition-colors"
            title={isPlaying ? "暂停 (空格)" : "播放 (空格)"}
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          {/* Stop */}
          <button
            onClick={onStop}
            className="w-8 h-8 rounded flex items-center justify-center text-[#9ca3af] hover:text-white hover:bg-[#333333] transition-colors"
            title="停止"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
          </button>

          {/* Backward 5s */}
          <button
            onClick={() => onSeek(Math.max(0, currentTime - 5))}
            className="w-8 h-8 rounded flex items-center justify-center text-[#9ca3af] hover:text-white hover:bg-[#333333] transition-colors"
            title="快退 5 秒 (方向左键 ←)"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          {/* Forward 5s */}
          <button
            onClick={() => onSeek(Math.min(duration, currentTime + 5))}
            className="w-8 h-8 rounded flex items-center justify-center text-[#9ca3af] hover:text-white hover:bg-[#333333] transition-colors"
            title="快进 5 秒 (方向右键 →)"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>

          {/* Time Display */}
          <div className="text-[12px] text-[#cbd5e1] font-mono tracking-wide px-2 select-text">
            <span>{formatTime(currentTime)}</span>
            <span className="text-[#64748b] mx-1">/</span>
            <span>{formatTime(duration)}</span>
          </div>
        </div>

        {/* Right Section: Speed, Subtitle Style, Volume, Fullscreen */}
        <div className="flex items-center space-x-2">
          {/* Subtitle Style Switcher Dropdown */}
          <div className="relative">
            <button
              onClick={() => {
                setShowPresetMenu(!showPresetMenu);
                setShowSpeedMenu(false);
                setShowSubMenu(false);
              }}
              className="flex items-center space-x-1 px-2 py-1 rounded bg-[#262626] hover:bg-[#333333] border border-[#383838] text-xs text-[#e2e8f0] transition-colors"
              title="切换 9 种字幕风格预设"
            >
              <Sparkles className="w-3.5 h-3.5 text-yellow-400" />
              <span className="hidden sm:inline">
                {SUBTITLE_PRESETS.find(p => p.id === currentPreset)?.name.split(' ')[0] || '字幕风格'}
              </span>
            </button>

            {showPresetMenu && (
              <div className="absolute right-0 bottom-full mb-2 w-64 bg-[#202020] border border-[#3a3a3a] rounded shadow-2xl py-1 text-xs z-50">
                <div className="px-3 py-1.5 font-bold text-[#94a3b8] border-b border-[#2e2e2e] flex items-center justify-between">
                  <span>字幕风格预设 (9种)</span>
                  <span className="text-[10px] text-[#3d9be9]">即时生效</span>
                </div>
                <div className="max-h-64 overflow-y-auto py-1">
                  {SUBTITLE_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => {
                        onPresetChange(p.id);
                        setShowPresetMenu(false);
                      }}
                      className={`w-full text-left px-3 py-1.5 flex items-center justify-between hover:bg-[#2f2f2f] transition-colors ${
                        currentPreset === p.id ? 'bg-[#3d9be9]/20 text-[#38bdf8] font-bold' : 'text-[#e0e0e0]'
                      }`}
                    >
                      <div>
                        <div>{p.name}</div>
                        <div className="text-[10px] text-[#888888] font-normal truncate max-w-[190px]">
                          {p.description}
                        </div>
                      </div>
                      {currentPreset === p.id && <span className="text-[#38bdf8]">✓</span>}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Subtitle Track & Display Mode Menu */}
          <div className="relative">
            <button
              onClick={() => {
                setShowSubMenu(!showSubMenu);
                setShowSpeedMenu(false);
                setShowPresetMenu(false);
              }}
              className={`p-1.5 rounded transition-colors ${
                activeSubtitleId
                  ? 'text-[#38bdf8] bg-[#1e293b] border border-[#0284c7]'
                  : 'text-[#9ca3af] hover:text-white hover:bg-[#333333]'
              }`}
              title="字幕轨与显示模式"
            >
              <Captions className="w-4 h-4" />
            </button>

            {showSubMenu && (
              <div className="absolute right-0 bottom-full mb-2 w-56 bg-[#202020] border border-[#3a3a3a] rounded shadow-2xl py-1 text-xs z-50">
                <div className="px-3 py-1 text-[#94a3b8] font-bold border-b border-[#2e2e2e]">
                  字幕轨选择
                </div>
                <button
                  onClick={() => {
                    onSelectSubtitleTrack(null);
                    setShowSubMenu(false);
                  }}
                  className={`w-full text-left px-3 py-1.5 hover:bg-[#2f2f2f] flex justify-between ${
                    activeSubtitleId === null ? 'text-[#38bdf8] font-bold' : 'text-[#bbb]'
                  }`}
                >
                  <span>关闭字幕</span>
                  {activeSubtitleId === null && <span>✓</span>}
                </button>
                {subtitleTracks.map((track) => (
                  <button
                    key={track.id}
                    disabled={track.isImageSubtitle}
                    onClick={() => {
                      if (!track.isImageSubtitle) {
                        onSelectSubtitleTrack(track.id);
                        setShowSubMenu(false);
                      }
                    }}
                    className={`w-full text-left px-3 py-1.5 flex justify-between truncate ${
                      track.isImageSubtitle
                        ? 'text-[#666] cursor-not-allowed'
                        : activeSubtitleId === track.id
                          ? 'text-[#38bdf8] font-bold hover:bg-[#2f2f2f]'
                          : 'text-[#eee] hover:bg-[#2f2f2f]'
                    }`}
                  >
                    <span className="truncate">{track.name}</span>
                    {activeSubtitleId === track.id && <span>✓</span>}
                  </button>
                ))}

                <div className="border-t border-[#2e2e2e] my-1 pt-1 px-3 text-[#94a3b8] font-bold">
                  显示模式
                </div>
                {(['bilingual', 'zh-only', 'en-only'] as SubtitleDisplayMode[]).map((mode) => (
                  <button
                    key={mode}
                    onClick={() => {
                      onDisplayModeChange(mode);
                      setShowSubMenu(false);
                    }}
                    className={`w-full text-left px-3 py-1.5 hover:bg-[#2f2f2f] flex justify-between ${
                      displayMode === mode ? 'text-[#38bdf8] font-bold' : 'text-[#bbb]'
                    }`}
                  >
                    <span>
                      {mode === 'bilingual' ? '中英双语' : mode === 'zh-only' ? '仅中文' : '仅英文'}
                    </span>
                    {displayMode === mode && <span>✓</span>}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Speed Selector */}
          <div className="relative">
            <button
              onClick={() => {
                setShowSpeedMenu(!showSpeedMenu);
                setShowSubMenu(false);
                setShowPresetMenu(false);
              }}
              className="flex items-center space-x-0.5 px-2 py-1 rounded bg-[#242424] hover:bg-[#333333] text-xs text-[#cbd5e1] hover:text-white border border-[#333333] transition-colors"
              title="播放倍速"
            >
              <Gauge className="w-3.5 h-3.5 text-[#38bdf8]" />
              <span>{playbackRate}x</span>
            </button>

            {showSpeedMenu && (
              <div className="absolute right-0 bottom-full mb-2 w-28 bg-[#202020] border border-[#3a3a3a] rounded shadow-2xl py-1 text-xs z-50">
                <div className="px-3 py-1 text-[#94a3b8] font-bold border-b border-[#2e2e2e]">
                  播放速度
                </div>
                {[0.5, 0.75, 1.0, 1.25, 1.5, 2.0].map((rate) => (
                  <button
                    key={rate}
                    onClick={() => {
                      onPlaybackRateChange(rate);
                      setShowSpeedMenu(false);
                    }}
                    className={`w-full text-left px-3 py-1.5 hover:bg-[#2f2f2f] flex justify-between ${
                      playbackRate === rate ? 'text-[#38bdf8] font-bold bg-[#3d9be9]/10' : 'text-[#eee]'
                    }`}
                  >
                    <span>{rate}x</span>
                    {playbackRate === rate && <span>✓</span>}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Volume Control */}
          <div className="flex items-center space-x-1.5 group">
            <button
              onClick={onToggleMute}
              className="w-8 h-8 rounded flex items-center justify-center text-[#cbd5e1] hover:text-white hover:bg-[#333333] transition-colors"
              title={isMuted ? "取消静音 (M)" : "静音 (M)"}
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-4 h-4 text-red-400" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={isMuted ? 0 : volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              className="w-16 sm:w-20 h-1 accent-[#3d9be9] cursor-pointer"
              title={`音量: ${isMuted ? 0 : volume}%`}
            />
          </div>

          {/* Fullscreen Toggle */}
          <button
            onClick={onToggleFullscreen}
            className="w-8 h-8 rounded flex items-center justify-center text-[#cbd5e1] hover:text-white hover:bg-[#333333] transition-colors"
            title={isFullscreen ? "退出全屏 (Esc)" : "全屏 (F / Enter)"}
          >
            {isFullscreen ? (
              <Minimize className="w-4 h-4" />
            ) : (
              <Maximize className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
