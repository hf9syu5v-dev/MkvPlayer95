import React, { useState } from 'react';
import { X, Key, Database, Trash2, Check, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  TranslationConfig,
  getCachedTranslationCount,
  clearTranslationCache,
} from '../utils/translator';

interface TranslationModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: TranslationConfig;
  onSave: (newConfig: TranslationConfig) => void;
}

export const TranslationModal: React.FC<TranslationModalProps> = ({
  isOpen,
  onClose,
  config,
  onSave,
}) => {
  const [apiKey, setApiKey] = useState(config.deeplApiKey);
  const [endpoint, setEndpoint] = useState<'free' | 'pro'>(config.deeplEndpoint);
  const [googleFallback, setGoogleFallback] = useState(config.useGoogleFallback);
  const [lookaheadSeconds, setLookaheadSeconds] = useState(config.lookaheadSeconds || 3);
  const [cacheCount, setCacheCount] = useState(getCachedTranslationCount());
  const [testStatus, setTestStatus] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  if (!isOpen) return null;

  const handleSave = () => {
    onSave({
      deeplApiKey: apiKey.trim(),
      deeplEndpoint: endpoint,
      useGoogleFallback: googleFallback,
      lookaheadSeconds: Math.max(1, Math.min(10, lookaheadSeconds)),
    });
    onClose();
  };

  const handleClearCache = () => {
    if (window.confirm('确定要清空所有本地翻译缓存吗？下一次播放需要重新请求翻译。')) {
      clearTranslationCache();
      setCacheCount(0);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestStatus(null);
    try {
      if (!apiKey.trim()) {
        if (googleFallback) {
          const res = await fetch('/api/translate/google', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: 'Hello world' }),
          });
          if (res.ok) {
            const data = (await res.json()) as { text?: string };
            setTestStatus(`✅ Google 翻译托底接口连接正常！测试结果: "${data.text}"`);
          } else {
            setTestStatus(`⚠️ Google 翻译接口响应异常 (${res.status})`);
          }
        } else {
          setTestStatus('❌ 请先填写 DeepL API Key 或开启 Google 翻译托底');
        }
        setTesting(false);
        return;
      }

      const response = await fetch('/api/translate/deepl', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          texts: ['Hello, this is a test translation.'],
          apiKey: apiKey.trim(),
          endpoint,
        }),
      });

      if (response.ok) {
        const data = (await response.json()) as { translations?: Array<{ text: string }> };
        const translated = data?.translations?.[0]?.text;
        setTestStatus(`✅ DeepL 连接成功！测试结果: "${translated}"`);
      } else {
        const errText = await response.text();
        setTestStatus(`❌ DeepL 连接失败 (${response.status}): ${errText}`);
      }
    } catch (e: unknown) {
      setTestStatus(`❌ 连接出错: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div
        className="bg-[#1e1e1e] border border-[#383838] rounded-lg shadow-2xl w-full max-w-md overflow-hidden text-sm"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-[#252525] border-b border-[#333333]">
          <div className="flex items-center space-x-2 text-white font-medium">
            <Key className="w-4 h-4 text-[#3d9be9]" />
            <span>字幕翻译与防风控配置</span>
          </div>
          <button
            onClick={onClose}
            className="text-[#9ca3af] hover:text-white p-1 rounded hover:bg-[#333333]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-4 text-[#d1d5db] max-h-[75vh] overflow-y-auto">
          {/* DeepL API Key Input */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#94a3b8] flex items-center justify-between">
              <span>DeepL API Key (主力引擎)</span>
              <span className="text-[11px] text-[#3d9be9]">每月 50 万字符免费额度</span>
            </label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="例如: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx:fx"
              className="w-full bg-[#141414] border border-[#3e3e3e] focus:border-[#3d9be9] rounded px-3 py-2 text-white text-xs font-mono placeholder-[#666] outline-none"
            />
            <p className="text-[11px] text-[#888888]">
              密钥仅保存在浏览器本地配置，仅通过服务端转发防止浏览器跨域拦截。
            </p>
          </div>

          {/* DeepL Endpoint */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#94a3b8]">DeepL 接口版本</label>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label
                className={`flex items-center space-x-2 p-2 rounded border cursor-pointer ${
                  endpoint === 'free'
                    ? 'border-[#3d9be9] bg-[#3d9be9]/10 text-white'
                    : 'border-[#333333] bg-[#171717] text-[#9ca3af]'
                }`}
              >
                <input
                  type="radio"
                  name="endpoint"
                  checked={endpoint === 'free'}
                  onChange={() => setEndpoint('free')}
                  className="hidden"
                />
                <div>
                  <div className="font-semibold">DeepL API Free</div>
                  <div className="text-[10px] text-[#777]">api-free.deepl.com (:fx)</div>
                </div>
              </label>

              <label
                className={`flex items-center space-x-2 p-2 rounded border cursor-pointer ${
                  endpoint === 'pro'
                    ? 'border-[#3d9be9] bg-[#3d9be9]/10 text-white'
                    : 'border-[#333333] bg-[#171717] text-[#9ca3af]'
                }`}
              >
                <input
                  type="radio"
                  name="endpoint"
                  checked={endpoint === 'pro'}
                  onChange={() => setEndpoint('pro')}
                  className="hidden"
                />
                <div>
                  <div className="font-semibold">DeepL API Pro</div>
                  <div className="text-[10px] text-[#777]">api.deepl.com (专业版)</div>
                </div>
              </label>
            </div>
          </div>

          {/* Google Fallback */}
          <div className="pt-1 border-t border-[#2e2e2e]">
            <label className="flex items-center space-x-2 cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={googleFallback}
                onChange={(e) => setGoogleFallback(e.target.checked)}
                className="rounded accent-[#3d9be9] w-4 h-4 cursor-pointer"
              />
              <div>
                <span className="font-semibold text-white">启用 Google 翻译托底</span>
                <span className="block text-[11px] text-[#888888]">
                  当 DeepL Key 缺失、额度耗尽 (HTTP 456) 或限流时自动无缝接管
                </span>
              </div>
            </label>
          </div>

          {/* 3-Second Lookahead Window */}
          <div className="p-3 bg-[#161b22] border border-[#2b3746] rounded space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#7dd3fc] flex items-center space-x-1.5">
                <ShieldCheck className="w-4 h-4" />
                <span>PotPlayer 实时滑动窗口与防风控策略</span>
              </span>
              <span className="font-mono text-white font-bold">{lookaheadSeconds} 秒预读</span>
            </div>
            <input
              type="range"
              min={1}
              max={8}
              step={1}
              value={lookaheadSeconds}
              onChange={(e) => setLookaheadSeconds(Number(e.target.value))}
              className="w-full accent-[#3d9be9]"
            />
            <ul className="text-[11px] text-[#94a3b8] space-y-1 list-disc pl-4">
              <li>只翻译播放头前方 {lookaheadSeconds} 秒内字幕，不预先跑完整个文件</li>
              <li>单并发串行请求 + 自适应令牌桶间隔 (DeepL ≥0.65s / Google ≥1.25s+抖动)</li>
              <li>多条近邻字幕合并为单次请求，遇到 Google 429 立即熔断冷却 60 秒</li>
              <li>关闭或切换视频即刻中止 (AbortController) 全部后台请求</li>
            </ul>
          </div>

          {/* Local Cache */}
          <div className="p-3 bg-[#151515] border border-[#2e2e2e] rounded text-xs flex items-center justify-between">
            <div className="flex items-center space-x-2 text-[#9ca3af]">
              <Database className="w-4 h-4 text-[#3d9be9]" />
              <div>
                <div>
                  本地缓存已翻译语句：<span className="text-white font-bold">{cacheCount}</span> 句
                </div>
                <div className="text-[10px] text-[#666]">回看已缓存片段零请求、零额度消耗</div>
              </div>
            </div>
            {cacheCount > 0 && (
              <button
                onClick={handleClearCache}
                className="flex items-center space-x-1 px-2 py-1 bg-red-950/40 text-red-400 hover:bg-red-900/60 rounded text-[11px] transition-colors border border-red-800/40"
              >
                <Trash2 className="w-3 h-3" />
                <span>清空</span>
              </button>
            )}
          </div>

          {testStatus && (
            <div className="p-2.5 rounded bg-[#242424] border border-[#383838] text-xs">
              {testStatus}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 bg-[#171717] border-t border-[#2e2e2e] flex items-center justify-between">
          <button
            onClick={handleTestConnection}
            disabled={testing}
            className="flex items-center space-x-1 px-3 py-1.5 bg-[#2a2a2a] hover:bg-[#333333] text-[#cbd5e1] hover:text-white rounded text-xs transition-colors border border-[#3e3e3e]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
            <span>{testing ? '测试中...' : '测试接口连接'}</span>
          </button>

          <div className="flex space-x-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 bg-[#252525] hover:bg-[#333333] text-[#9ca3af] hover:text-white rounded text-xs transition-colors"
            >
              取消
            </button>
            <button
              onClick={handleSave}
              className="px-4 py-1.5 bg-[#3d9be9] hover:bg-[#2e88d4] text-white font-medium rounded text-xs shadow transition-colors flex items-center space-x-1"
            >
              <Check className="w-3.5 h-3.5" />
              <span>保存配置</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
