import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  VideoSource,
  SubtitleTrack,
  SubtitlePreset,
  SubtitleDisplayMode,
  LiveTranslationStatus,
} from './types';
import { DEMO_VIDEOS } from './data/demoVideos';
import { SUBTITLE_PRESETS } from './data/presets';
import { TitleBar } from './components/TitleBar';
import { ControlsBar } from './components/ControlsBar';
import { SubtitleOverlay } from './components/SubtitleOverlay';
import { PotPlayerContextMenu } from './components/PotPlayerContextMenu';
import { TranslationModal } from './components/TranslationModal';
import { HotkeyModal } from './components/HotkeyModal';
import { OsdNotice } from './components/OsdNotice';
import { parseSubtitleFile, exportToAss, downloadFile } from './utils/subtitleParser';
import { extractMkvSubtitles } from './utils/mkvExtractor';
import {
  loadTranslationSettings,
  saveTranslationSettings,
  hydrateCuesFromCache,
  LiveTranslationSession,
  TranslationConfig,
} from './utils/translator';
import { Sparkles, UploadCloud, FolderOpen, Film, FileText } from 'lucide-react';

const IDLE_STATUS: LiveTranslationStatus = {
  state: 'idle',
  engine: 'None',
  detail: '等待字幕播放',
};

export function App() {
  // Video state (nullable so closing video truly unloads everything)
  const [currentVideo, setCurrentVideo] = useState<VideoSource | null>(DEMO_VIDEOS[0]);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [volume, setVolume] = useState<number>(85);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // Subtitles & Presets
  const [currentPreset, setCurrentPreset] = useState<SubtitlePreset>('yyets');
  const [activeSubtitleId, setActiveSubtitleId] = useState<string | null>(
    DEMO_VIDEOS[0].subtitles[0]?.id || null
  );
  const [displayMode, setDisplayMode] = useState<SubtitleDisplayMode>('bilingual');

  // Live 3s lookahead translation state
  const [liveTranslateEnabled, setLiveTranslateEnabled] = useState<boolean>(true);
  const [liveStatus, setLiveStatus] = useState<LiveTranslationStatus>(IDLE_STATUS);
  const [mkvScanStatus, setMkvScanStatus] = useState<string | null>(null);

  // UI & Menus
  const [contextMenuPos, setContextMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isHotkeysOpen, setIsHotkeysOpen] = useState<boolean>(false);
  const [osdMessage, setOsdMessage] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const [showIdleControls, setShowIdleControls] = useState<boolean>(true);

  // Configuration
  const [translationConfig, setTranslationConfig] = useState<TranslationConfig>(
    loadTranslationSettings
  );

  // Refs
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const subFileInputRef = useRef<HTMLInputElement>(null);
  const clickTimeoutRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const osdTimerRef = useRef<number | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const mkvAbortRef = useRef<AbortController | null>(null);
  const liveSessionRef = useRef<LiveTranslationSession | null>(null);

  // Show OSD notification helper
  const showOsd = useCallback((msg: string) => {
    if (osdTimerRef.current) {
      window.clearTimeout(osdTimerRef.current);
    }
    setOsdMessage(msg);
    osdTimerRef.current = window.setTimeout(() => {
      setOsdMessage(null);
    }, 2000);
  }, []);

  // Stop all background MKV scanning & translation requests immediately
  const abortBackgroundWork = useCallback((reason = '视频已关闭，后台翻译已终止') => {
    if (mkvAbortRef.current) {
      mkvAbortRef.current.abort();
      mkvAbortRef.current = null;
    }
    if (liveSessionRef.current) {
      liveSessionRef.current.stop(reason);
      liveSessionRef.current = null;
    }
    setMkvScanStatus(null);
  }, []);

  // Cleanup on unmount (closing tab / navigating away)
  useEffect(() => {
    return () => {
      abortBackgroundWork('页面已关闭，后台翻译已终止');
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, [abortBackgroundWork]);

  // Update volume & mute on video element
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = isMuted ? 0 : volume / 100;
      videoRef.current.muted = isMuted;
    }
  }, [volume, isMuted, currentVideo]);

  // Update playbackRate on video element
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, currentVideo]);

  const activeTrack =
    currentVideo?.subtitles.find((t) => t.id === activeSubtitleId && !t.isImageSubtitle) || null;

  // ------------------------------------------------------------- Live 3s Lookahead Session Lifecycle
  // Recreate or stop LiveTranslationSession whenever active video, active track, or toggle changes
  useEffect(() => {
    if (liveSessionRef.current) {
      liveSessionRef.current.stop('切换字幕或视频，停止旧任务');
      liveSessionRef.current = null;
    }

    if (!currentVideo || !activeTrack || !liveTranslateEnabled) {
      setLiveStatus({
        state: !currentVideo ? 'stopped' : 'paused',
        engine: 'None',
        detail: !currentVideo
          ? '视频已关闭，翻译停止'
          : !activeTrack
            ? '未启用字幕轨'
            : '实时翻译已暂停',
      });
      return;
    }

    // Hydrate any cached cues immediately without network requests
    const { cues: hydratedCues, hydratedCount } = hydrateCuesFromCache(activeTrack.cues);
    if (hydratedCount > 0) {
      setCurrentVideo((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          subtitles: prev.subtitles.map((s) =>
            s.id === activeTrack.id ? { ...s, cues: hydratedCues } : s
          ),
        };
      });
    }

    const session = new LiveTranslationSession({
      config: translationConfig,
      onTranslated: (updates) => {
        setCurrentVideo((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            subtitles: prev.subtitles.map((sub) => {
              if (sub.id !== activeTrack.id) return sub;
              let changed = false;
              const nextCues = sub.cues.map((c) => {
                const zh = updates.get(c.id);
                if (zh && c.textZh !== zh) {
                  changed = true;
                  return { ...c, textZh: zh };
                }
                return c;
              });
              return changed ? { ...sub, cues: nextCues } : sub;
            }),
          };
        });
      },
      onStatus: (status) => {
        setLiveStatus(status);
      },
    });

    liveSessionRef.current = session;
    session.updateWindow(videoRef.current?.currentTime ?? 0, hydratedCues);

    return () => {
      session.stop('离开当前字幕会话，停止后台翻译');
    };
    // Intentionally keyed on video/track identity and toggle, not cue array mutations
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentVideo?.id, activeSubtitleId, liveTranslateEnabled]);

  // Keep session config up to date without tearing down active session
  useEffect(() => {
    liveSessionRef.current?.updateConfig(translationConfig);
  }, [translationConfig]);

  // Drive the 3s lookahead sliding window as time advances or user seeks
  useEffect(() => {
    if (liveSessionRef.current && activeTrack && liveTranslateEnabled) {
      liveSessionRef.current.updateWindow(currentTime, activeTrack.cues);
    }
  }, [currentTime, activeTrack, liveTranslateEnabled]);

  // ------------------------------------------------------------- Playback Controls
  const togglePlay = useCallback(() => {
    if (!currentVideo) {
      fileInputRef.current?.click();
      return;
    }
    if (!videoRef.current) return;
    if (videoRef.current.paused) {
      videoRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch((err) => console.warn('Playback error', err));
      showOsd('播放');
    } else {
      videoRef.current.pause();
      setIsPlaying(false);
      showOsd('暂停');
    }
  }, [currentVideo, showOsd]);

  const handleStop = useCallback(() => {
    if (!videoRef.current) return;
    videoRef.current.pause();
    videoRef.current.currentTime = 0;
    setCurrentTime(0);
    setIsPlaying(false);
    showOsd('已停止');
  }, [showOsd]);

  const handleCloseVideo = useCallback(() => {
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.removeAttribute('src');
      videoRef.current.load();
    }
    abortBackgroundWork('视频已关闭，后台翻译已立即停止');
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setCurrentVideo(null);
    setActiveSubtitleId(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    showOsd('已关闭视频并终止后台翻译');
  }, [abortBackgroundWork, showOsd]);

  const handleSeek = useCallback(
    (time: number) => {
      if (!videoRef.current || !currentVideo) return;
      const clamped = Math.max(0, Math.min(time, duration || 0));
      videoRef.current.currentTime = clamped;
      setCurrentTime(clamped);
    },
    [currentVideo, duration]
  );

  const handleSeekRelative = useCallback(
    (deltaSeconds: number) => {
      if (!videoRef.current || !currentVideo) return;
      const newTime = Math.max(
        0,
        Math.min(videoRef.current.currentTime + deltaSeconds, duration || 0)
      );
      videoRef.current.currentTime = newTime;
      setCurrentTime(newTime);
      showOsd(deltaSeconds > 0 ? `快进 +${deltaSeconds} 秒` : `快退 ${deltaSeconds} 秒`);
    },
    [currentVideo, duration, showOsd]
  );

  const handleVolumeChange = useCallback(
    (newVol: number) => {
      const clamped = Math.max(0, Math.min(100, Math.round(newVol)));
      setVolume(clamped);
      if (isMuted && clamped > 0) {
        setIsMuted(false);
      }
      showOsd(`音量: ${clamped}%`);
    },
    [isMuted, showOsd]
  );

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      showOsd(next ? '静音' : `恢复音量: ${volume}%`);
      return next;
    });
  }, [volume, showOsd]);

  const handlePlaybackRateChange = useCallback(
    (rate: number) => {
      setPlaybackRate(rate);
      showOsd(`播放速度: ${rate}x`);
    },
    [showOsd]
  );

  const handlePresetChange = useCallback(
    (preset: SubtitlePreset) => {
      setCurrentPreset(preset);
      const info = SUBTITLE_PRESETS.find((p) => p.id === preset);
      showOsd(`字幕风格: ${info?.name || preset}`);
    },
    [showOsd]
  );

  // Fullscreen
  const handleToggleFullscreen = useCallback(() => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current
        .requestFullscreen()
        .then(() => {
          setIsFullscreen(true);
          showOsd('全屏模式 (按 Esc 或 F 退出)');
        })
        .catch(console.error);
    } else {
      document
        .exitFullscreen()
        .then(() => {
          setIsFullscreen(false);
          showOsd('窗口模式');
        })
        .catch(console.error);
    }
  }, [showOsd]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // ------------------------------------------------------------- Mouse & Inactivity Auto-hide
  const resetIdleTimer = useCallback(() => {
    setShowIdleControls(true);
    if (idleTimerRef.current) {
      window.clearTimeout(idleTimerRef.current);
    }
    if (isFullscreen) {
      idleTimerRef.current = window.setTimeout(() => {
        setShowIdleControls(false);
      }, 2500);
    }
  }, [isFullscreen]);

  const handleVideoAreaClick = (e: React.MouseEvent) => {
    if (contextMenuPos) {
      setContextMenuPos(null);
      return;
    }
    if (e.button !== 0 || !currentVideo) return;

    if (clickTimeoutRef.current) {
      window.clearTimeout(clickTimeoutRef.current);
      clickTimeoutRef.current = null;
      handleToggleFullscreen();
    } else {
      clickTimeoutRef.current = window.setTimeout(() => {
        togglePlay();
        clickTimeoutRef.current = null;
      }, 250);
    }
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    setContextMenuPos({ x: e.clientX, y: e.clientY });
  };

  // ------------------------------------------------------------- Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName)) {
        return;
      }

      switch (e.key) {
        case ' ':
          e.preventDefault();
          togglePlay();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          handleSeekRelative(-5);
          break;
        case 'ArrowRight':
          e.preventDefault();
          handleSeekRelative(5);
          break;
        case 'ArrowUp':
          e.preventDefault();
          handleVolumeChange(volume + 5);
          break;
        case 'ArrowDown':
          e.preventDefault();
          handleVolumeChange(volume - 5);
          break;
        case 'm':
        case 'M':
          e.preventDefault();
          handleToggleMute();
          break;
        case 'f':
        case 'F':
        case 'Enter':
          e.preventDefault();
          handleToggleFullscreen();
          break;
        case 'Escape':
          if (isFullscreen) {
            handleToggleFullscreen();
          }
          break;
        case 'o':
        case 'O':
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            fileInputRef.current?.click();
          }
          break;
        case 'w':
        case 'W':
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            handleCloseVideo();
          }
          break;
      }
    };

    const handleWheel = (e: WheelEvent) => {
      if (containerRef.current?.contains(e.target as Node) && currentVideo) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 5 : -5;
        handleVolumeChange(volume + delta);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('wheel', handleWheel);
    };
  }, [
    currentVideo,
    togglePlay,
    handleSeekRelative,
    handleVolumeChange,
    handleToggleMute,
    handleToggleFullscreen,
    handleCloseVideo,
    isFullscreen,
    volume,
  ]);

  // ------------------------------------------------------------- Local MKV Loading & Embedded Extraction
  const handleOpenLocalVideo = async (file: File) => {
    const fileName = file.name;
    const isMkv = fileName.toLowerCase().endsWith('.mkv');
    if (!isMkv) {
      alert('本播放器专用于 MKV 文件。仅支持直接读取 MKV 内嵌字幕，非 MKV 格式将只做基础播放尝试。');
    }

    // Immediately terminate any previous extraction & translation
    abortBackgroundWork('切换视频，停止旧的后台任务');
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }

    const objectUrl = URL.createObjectURL(file);
    objectUrlRef.current = objectUrl;

    const videoId = `local-${Date.now()}`;
    const newVideo: VideoSource = {
      id: videoId,
      name: fileName,
      url: objectUrl,
      size: `${(file.size / (1024 * 1024)).toFixed(1)} MB`,
      format: isMkv ? 'Matroska (MKV)' : file.type || 'Video',
      subtitles: [],
    };

    setCurrentVideo(newVideo);
    setActiveSubtitleId(null);
    setCurrentTime(0);
    setIsPlaying(false);
    showOsd(`已载入: ${fileName}`);

    if (isMkv) {
      const scanController = new AbortController();
      mkvAbortRef.current = scanController;
      setMkvScanStatus('正在读取 MKV 内嵌英文字幕轨...');

      try {
        const result = await extractMkvSubtitles(file, {
          signal: scanController.signal,
          onProgress: (_pct, stage) => {
            setMkvScanStatus(stage);
          },
        });

        if (scanController.signal.aborted) return;

        if (result.tracks.length === 0) {
          showOsd('MKV 中未检测到内嵌字幕轨，可通过右键载入外部字幕');
        } else if (result.hasImageOnlySubtitles) {
          setCurrentVideo((prev) =>
            prev && prev.id === videoId ? { ...prev, subtitles: result.tracks } : prev
          );
          showOsd('检测到蓝光图片字幕 (PGS/VobSub)，暂不支持文本翻译');
        } else {
          const firstTextTrack = result.tracks.find((t) => !t.isImageSubtitle) || null;
          setCurrentVideo((prev) =>
            prev && prev.id === videoId
              ? {
                  ...prev,
                  duration: result.durationSec ?? prev.duration,
                  subtitles: result.tracks,
                }
              : prev
          );
          if (firstTextTrack) {
            setActiveSubtitleId(firstTextTrack.id);
            showOsd(
              `已自动提取 MKV 内嵌字幕: ${firstTextTrack.name} (${firstTextTrack.cues.length} 条)`
            );
          }
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        console.warn('MKV embedded subtitle extraction error:', err);
        showOsd('读取 MKV 内嵌字幕失败，可通过右键载入外部字幕');
      } finally {
        if (mkvAbortRef.current === scanController) {
          mkvAbortRef.current = null;
          setMkvScanStatus(null);
        }
      }
    }
  };

  // Optional external subtitle import (backup option)
  const handleOpenLocalSubtitle = (file: File) => {
    if (!currentVideo) {
      alert('请先打开视频文件再载入外部字幕。');
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target?.result as string;
      if (!content) return;
      try {
        const cues = parseSubtitleFile(file.name, content);
        const newTrack: SubtitleTrack = {
          id: `ext-sub-${Date.now()}`,
          name: `外挂字幕: ${file.name}`,
          lang: 'custom',
          cues,
          isCustom: true,
        };

        setCurrentVideo((prev) =>
          prev ? { ...prev, subtitles: [...prev.subtitles, newTrack] } : prev
        );
        setActiveSubtitleId(newTrack.id);
        showOsd(`已载入外部字幕: ${file.name} (${cues.length} 条)`);
      } catch (err) {
        alert('解析外部字幕失败，请确认格式为标准 .srt / .vtt / .ass 文件。');
        console.error(err);
      }
    };
    reader.readAsText(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);

    const files = e.dataTransfer.files;
    if (files.length === 0) return;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const name = file.name.toLowerCase();
      if (
        name.endsWith('.srt') ||
        name.endsWith('.vtt') ||
        name.endsWith('.ass') ||
        name.endsWith('.ssa')
      ) {
        handleOpenLocalSubtitle(file);
      } else {
        void handleOpenLocalVideo(file);
        break;
      }
    }
  };

  // Export translated ASS file (using already-cached/translated cues)
  const handleExportAss = () => {
    if (!currentVideo || !activeTrack || activeTrack.cues.length === 0) {
      alert('当前没有可导出的字幕！');
      return;
    }
    const assContent = exportToAss(activeTrack.cues, currentPreset, currentVideo.name);
    const filename = `${currentVideo.name.replace(/\.[^/.]+$/, '')}.${currentPreset}.ass`;
    downloadFile(filename, assContent);
    showOsd(`已导出: ${filename}`);
  };

  const handleSelectDemoVideo = (demo: VideoSource) => {
    abortBackgroundWork('切换至演示视频，停止旧翻译任务');
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setCurrentVideo(demo);
    setActiveSubtitleId(demo.subtitles[0]?.id || null);
    setCurrentTime(0);
    setIsPlaying(false);
    showOsd(`已切换至演示视频: ${demo.name}`);
  };

  return (
    <div
      ref={containerRef}
      onMouseMove={resetIdleTimer}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={handleDrop}
      className={`relative w-screen h-screen flex flex-col bg-[#121212] overflow-hidden select-none ${
        isFullscreen && !showIdleControls ? 'cursor-none' : ''
      }`}
    >
      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".mkv,video/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.[0]) void handleOpenLocalVideo(e.target.files[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={subFileInputRef}
        type="file"
        accept=".srt,.vtt,.ass,.ssa"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.[0]) handleOpenLocalSubtitle(e.target.files[0]);
          e.target.value = '';
        }}
      />

      {/* Top Title Bar */}
      <div
        className={`transition-opacity duration-300 ${
          isFullscreen && !showIdleControls ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        <TitleBar
          title={currentVideo?.name || ''}
          hasVideo={Boolean(currentVideo)}
          currentPreset={currentPreset}
          onPresetChange={handlePresetChange}
          onOpenFile={() => fileInputRef.current?.click()}
          onCloseVideo={handleCloseVideo}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onOpenHotkeys={() => setIsHotkeysOpen(true)}
          liveTranslateEnabled={liveTranslateEnabled}
          onToggleLiveTranslate={() => {
            setLiveTranslateEnabled((prev) => {
              const next = !prev;
              showOsd(next ? '已开启 3 秒实时预读翻译' : '已暂停后台实时翻译');
              return next;
            });
          }}
          liveStatus={liveStatus}
          isFullscreen={isFullscreen}
          onToggleFullscreen={handleToggleFullscreen}
        />
      </div>

      {/* Main Video Viewport */}
      <div
        className="relative flex-1 bg-black flex items-center justify-center overflow-hidden cursor-pointer"
        onClick={handleVideoAreaClick}
        onContextMenu={handleContextMenu}
      >
        {currentVideo ? (
          <video
            key={currentVideo.id}
            ref={videoRef}
            src={currentVideo.url}
            className="w-full h-full object-contain pointer-events-none"
            playsInline
            onTimeUpdate={() => {
              if (videoRef.current) {
                setCurrentTime(videoRef.current.currentTime);
              }
            }}
            onSeeked={() => {
              if (videoRef.current) {
                setCurrentTime(videoRef.current.currentTime);
              }
            }}
            onLoadedMetadata={() => {
              if (videoRef.current) {
                setDuration(videoRef.current.duration);
              }
            }}
            onEnded={() => setIsPlaying(false)}
          />
        ) : (
          /* PotPlayer Idle / Closed Screen */
          <div
            className="flex flex-col items-center justify-center text-center px-6 space-y-4 cursor-default"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-16 h-16 rounded-2xl bg-[#1b1b1b] border border-[#2f2f2f] flex items-center justify-center shadow-2xl">
              <Film className="w-8 h-8 text-[#3d9be9]" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-[#e2e8f0]">MkvPlayer95</h1>
              <p className="text-xs text-[#888] mt-1">
                拖放 MKV 文件至此播放并自动提取内嵌英文字幕 · 3秒实时缓冲翻译
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center space-x-1.5 px-4 py-2 rounded bg-[#3d9be9] hover:bg-[#2e88d4] text-white text-xs font-medium transition-colors"
              >
                <FolderOpen className="w-4 h-4" />
                <span>打开本地 MKV 文件</span>
              </button>
              <button
                onClick={() => handleSelectDemoVideo(DEMO_VIDEOS[0])}
                className="flex items-center space-x-1.5 px-4 py-2 rounded bg-[#222222] hover:bg-[#2e2e2e] border border-[#363636] text-[#d1d5db] text-xs transition-colors"
              >
                <FileText className="w-4 h-4 text-[#3d9be9]" />
                <span>加载演示 MKV 视频</span>
              </button>
            </div>
          </div>
        )}

        {/* Subtitle Rendering Overlay */}
        {currentVideo && activeTrack && (
          <SubtitleOverlay
            currentTime={currentTime}
            cues={activeTrack.cues}
            preset={currentPreset}
            displayMode={displayMode}
          />
        )}

        {/* OSD Notification Banner */}
        <OsdNotice message={osdMessage} />

        {/* MKV Scan or Live Lookahead Status Toast */}
        {currentVideo && (mkvScanStatus || (liveTranslateEnabled && activeTrack)) && (
          <div className="absolute top-6 right-6 z-40 pointer-events-none flex flex-col items-end space-y-1.5">
            {mkvScanStatus && (
              <div className="bg-[#18222f]/95 border border-[#38bdf8] text-[#7dd3fc] px-3 py-1.5 rounded shadow-xl flex items-center space-x-2 text-[11px] backdrop-blur">
                <span className="w-2 h-2 rounded-full bg-[#38bdf8] animate-ping" />
                <span>{mkvScanStatus}</span>
              </div>
            )}
            {liveTranslateEnabled && activeTrack && (
              <div
                className={`px-3 py-1 rounded border text-[11px] backdrop-blur shadow-lg transition-opacity ${
                  isFullscreen && !showIdleControls ? 'opacity-0' : 'opacity-90'
                } ${
                  liveStatus.state === 'cooldown'
                    ? 'bg-amber-950/90 border-amber-500/60 text-amber-200'
                    : liveStatus.state === 'error'
                      ? 'bg-red-950/90 border-red-500/60 text-red-200'
                      : 'bg-[#171717]/85 border-[#333333] text-[#cbd5e1]'
                }`}
              >
                {liveStatus.detail}
              </div>
            )}
          </div>
        )}

        {/* Drag & Drop Overlay */}
        {isDraggingOver && (
          <div className="absolute inset-0 z-50 bg-[#3d9be9]/30 border-4 border-dashed border-[#3d9be9] flex flex-col items-center justify-center text-white backdrop-blur-sm pointer-events-none">
            <UploadCloud className="w-16 h-16 animate-bounce text-white mb-2" />
            <h2 className="text-xl font-bold">释放文件即可播放并提取内嵌字幕</h2>
            <p className="text-sm text-gray-200 mt-1">
              优先读取 MKV 内嵌英文字幕 · 也支持拖入 .srt / .vtt / .ass 外部字幕
            </p>
          </div>
        )}

        {/* Quick Style Switch Floating Bar */}
        {currentVideo && (
          <div
            className={`absolute top-2 left-1/2 -translate-x-1/2 bg-[#1b1b1b]/80 backdrop-blur px-3 py-1 rounded-full border border-[#333333] shadow-lg flex items-center space-x-2 text-xs transition-opacity duration-300 pointer-events-auto ${
              isFullscreen && !showIdleControls
                ? 'opacity-0 pointer-events-none'
                : 'opacity-80 hover:opacity-100'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-yellow-400" />
            <span className="text-gray-400">预设:</span>
            {SUBTITLE_PRESETS.slice(0, 5).map((p) => (
              <button
                key={p.id}
                onClick={(e) => {
                  e.stopPropagation();
                  handlePresetChange(p.id);
                }}
                className={`px-2 py-0.5 rounded transition-colors text-[11px] ${
                  currentPreset === p.id
                    ? 'bg-[#3d9be9] text-white font-bold'
                    : 'text-gray-300 hover:text-white hover:bg-[#333]'
                }`}
              >
                {p.name.split(' ')[0]}
              </button>
            ))}
            <span className="text-gray-500">·</span>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setContextMenuPos({ x: window.innerWidth / 2, y: 120 });
              }}
              className="text-[11px] text-[#38bdf8] hover:underline"
            >
              全部9种…
            </button>
          </div>
        )}
      </div>

      {/* Bottom Controls Bar */}
      <div
        className={`transition-opacity duration-300 ${
          isFullscreen && !showIdleControls ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        <ControlsBar
          isPlaying={isPlaying}
          onTogglePlay={togglePlay}
          onStop={handleStop}
          currentTime={currentTime}
          duration={duration}
          onSeek={handleSeek}
          volume={volume}
          isMuted={isMuted}
          onVolumeChange={handleVolumeChange}
          onToggleMute={handleToggleMute}
          isFullscreen={isFullscreen}
          onToggleFullscreen={handleToggleFullscreen}
          playbackRate={playbackRate}
          onPlaybackRateChange={handlePlaybackRateChange}
          currentPreset={currentPreset}
          onPresetChange={handlePresetChange}
          subtitleTracks={currentVideo?.subtitles || []}
          activeSubtitleId={activeSubtitleId}
          onSelectSubtitleTrack={setActiveSubtitleId}
          displayMode={displayMode}
          onDisplayModeChange={setDisplayMode}
        />
      </div>

      {/* Right-click Context Menu */}
      <PotPlayerContextMenu
        position={contextMenuPos}
        onClose={() => setContextMenuPos(null)}
        hasVideo={Boolean(currentVideo)}
        isPlaying={isPlaying}
        onTogglePlay={togglePlay}
        onCloseVideo={handleCloseVideo}
        isFullscreen={isFullscreen}
        onToggleFullscreen={handleToggleFullscreen}
        onOpenFile={() => fileInputRef.current?.click()}
        onLoadSubtitle={() => subFileInputRef.current?.click()}
        onSelectDemoVideo={handleSelectDemoVideo}
        playbackRate={playbackRate}
        onPlaybackRateChange={handlePlaybackRateChange}
        currentPreset={currentPreset}
        onPresetChange={handlePresetChange}
        subtitleTracks={currentVideo?.subtitles || []}
        activeSubtitleId={activeSubtitleId}
        onSelectSubtitleTrack={setActiveSubtitleId}
        displayMode={displayMode}
        onDisplayModeChange={setDisplayMode}
        liveTranslateEnabled={liveTranslateEnabled}
        onToggleLiveTranslate={() => setLiveTranslateEnabled((prev) => !prev)}
        onExportAss={handleExportAss}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenHotkeys={() => setIsHotkeysOpen(true)}
      />

      {/* Translation Settings Modal */}
      <TranslationModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        config={translationConfig}
        onSave={(newCfg) => {
          setTranslationConfig(newCfg);
          saveTranslationSettings(newCfg);
          showOsd('翻译与风控配置已保存');
        }}
      />

      {/* Hotkey Guide Modal */}
      <HotkeyModal isOpen={isHotkeysOpen} onClose={() => setIsHotkeysOpen(false)} />
    </div>
  );
}

export default App;
