import React from 'react';

interface OsdNoticeProps {
  message: string | null;
}

export const OsdNotice: React.FC<OsdNoticeProps> = ({ message }) => {
  if (!message) return null;

  return (
    <div className="absolute top-6 left-6 z-40 pointer-events-none select-none animate-in fade-in slide-in-from-top-2 duration-150">
      <div className="bg-black/85 backdrop-blur-md text-[#38bdf8] font-bold text-sm px-3.5 py-1.5 rounded border border-[#38bdf8]/40 shadow-2xl flex items-center space-x-2">
        <span className="w-2 h-2 rounded-full bg-[#38bdf8] animate-ping" />
        <span>{message}</span>
      </div>
    </div>
  );
};
