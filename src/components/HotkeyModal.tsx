import React from 'react';
import { X, Keyboard } from 'lucide-react';

interface HotkeyModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const HotkeyModal: React.FC<HotkeyModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  const hotkeys = [
    { key: '空格 (Space)', action: '播放 / 暂停' },
    { key: '← / → 方向键', action: '快退 / 快进 5 秒' },
    { key: '↑ / ↓ 方向键', action: '音量增大 / 减小 (5% 步进)' },
    { key: '鼠标滚轮', action: '上下滑动调节音量' },
    { key: 'M', action: '静音 / 恢复音量' },
    { key: 'Enter / F', action: '切换全屏模式' },
    { key: 'Esc', action: '退出全屏' },
    { key: 'Ctrl + O', action: '打开本地 MKV 文件（自动读取内嵌字幕）' },
    { key: 'Ctrl + W', action: '关闭当前视频并立即终止后台翻译' },
    { key: '鼠标单击视频', action: '播放 / 暂停 (带双击防抖)' },
    { key: '鼠标双击视频', action: '切换全屏' },
    { key: '鼠标右键', action: '弹出 PotPlayer 完整功能菜单' },
    { key: '全屏模式静止 2.5 秒', action: '自动隐藏鼠标指针与控制栏' },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div 
        className="bg-[#1e1e1e] border border-[#383838] rounded-lg shadow-2xl w-full max-w-md overflow-hidden text-xs animate-in fade-in zoom-in-95"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 bg-[#252525] border-b border-[#333333]">
          <div className="flex items-center space-x-2 text-white font-medium text-sm">
            <Keyboard className="w-4 h-4 text-[#3d9be9]" />
            <span>PotPlayer 快捷键与操作指南</span>
          </div>
          <button 
            onClick={onClose}
            className="text-[#9ca3af] hover:text-white p-1 rounded hover:bg-[#333333]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-2 max-h-96 overflow-y-auto">
          {hotkeys.map((h, i) => (
            <div 
              key={i} 
              className="flex items-center justify-between py-1.5 px-2.5 rounded bg-[#171717] hover:bg-[#222222] transition-colors border border-[#292929]"
            >
              <span className="font-mono bg-[#282828] text-[#38bdf8] px-2 py-0.5 rounded border border-[#383838]">
                {h.key}
              </span>
              <span className="text-[#d1d5db] font-medium">{h.action}</span>
            </div>
          ))}
        </div>

        <div className="px-4 py-3 bg-[#171717] border-t border-[#2e2e2e] text-right">
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-[#3d9be9] hover:bg-[#2e88d4] text-white font-medium rounded text-xs shadow transition-colors"
          >
            我知道了
          </button>
        </div>
      </div>
    </div>
  );
};
