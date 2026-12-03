import { SubtitleCue, SubtitlePreset } from '../types';

/**
 * Parses time format HH:MM:SS,mmm or HH:MM:SS.mmm to seconds
 */
export function timeStringToSeconds(timeStr: string): number {
  const clean = timeStr.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length === 3) {
    const hours = parseFloat(parts[0]);
    const minutes = parseFloat(parts[1]);
    const seconds = parseFloat(parts[2]);
    return hours * 3600 + minutes * 60 + seconds;
  }
  if (parts.length === 2) {
    const minutes = parseFloat(parts[0]);
    const seconds = parseFloat(parts[1]);
    return minutes * 60 + seconds;
  }
  return parseFloat(clean) || 0;
}

/**
 * Seconds to SRT time string: 00:01:23,456
 */
export function secondsToSrtTime(sec: number): string {
  const s = Math.max(0, sec);
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = Math.floor(s % 60);
  const ms = Math.floor((s % 1) * 1000);
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

/**
 * Seconds to ASS time string: 0:01:23.45
 */
export function secondsToAssTime(sec: number): string {
  const s = Math.max(0, sec);
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = Math.floor(s % 60);
  const cs = Math.floor((s % 1) * 100);
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

/**
 * Parses SRT subtitle content
 */
export function parseSrt(content: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n\s*\n/);

  let idCounter = 1;
  for (const block of blocks) {
    const lines = block.trim().split('\n');
    if (lines.length < 2) continue;

    let timeLineIdx = 0;
    if (!lines[0].includes('-->')) {
      timeLineIdx = 1;
    }
    if (timeLineIdx >= lines.length || !lines[timeLineIdx].includes('-->')) {
      continue;
    }

    const [startStr, endStr] = lines[timeLineIdx].split('-->');
    if (!startStr || !endStr) continue;

    const start = timeStringToSeconds(startStr);
    const end = timeStringToSeconds(endStr);
    const textLines = lines.slice(timeLineIdx + 1).map(l => l.replace(/<[^>]+>/g, '').trim());
    const fullText = textLines.join('\n');

    if (fullText) {
      cues.push({
        id: idCounter++,
        start,
        end,
        textEn: fullText,
      });
    }
  }

  return cues;
}

/**
 * Parses VTT subtitle content
 */
export function parseVtt(content: string): SubtitleCue[] {
  const stripped = content.replace(/^WEBVTT[^\n]*\n+/i, '');
  return parseSrt(stripped);
}

/**
 * Parses ASS/SSA subtitle content
 */
export function parseAss(content: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  let idCounter = 1;

  for (const line of lines) {
    if (line.startsWith('Dialogue:')) {
      // Format: Dialogue: Marked, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
      const parts = line.substring(9).split(',');
      if (parts.length >= 9) {
        const start = timeStringToSeconds(parts[1]);
        const end = timeStringToSeconds(parts[2]);
        const rawText = parts.slice(9).join(',');
        // Remove ASS tags like {\pos(1,2)} or {\b1}
        const text = rawText.replace(/\{[^}]+\}/g, '').replace(/\\N/g, '\n').trim();
        if (text) {
          cues.push({
            id: idCounter++,
            start,
            end,
            textEn: text,
          });
        }
      }
    }
  }

  return cues;
}

/**
 * Auto-detect and parse subtitle file text
 */
export function parseSubtitleFile(fileName: string, content: string): SubtitleCue[] {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.ass') || lower.endsWith('.ssa')) {
    return parseAss(content);
  }
  if (lower.endsWith('.vtt')) {
    return parseVtt(content);
  }
  return parseSrt(content);
}

/**
 * Generates an ASS subtitle file string configured with the specific preset style
 */
export function exportToAss(cues: SubtitleCue[], preset: SubtitlePreset, movieTitle: string): string {
  // Preset styling config for ASS headers
  // Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
  // Colors in ASS are &HAABBGGRR
  let primaryColor = '&H00FFFFFF';
  let outlineColor = '&H00000000';
  let fontName = 'Microsoft YaHei';
  let fontSize = '24';
  let bold = '1';
  let outline = '2';
  let shadow = '1';

  switch (preset) {
    case 'yyets':
      primaryColor = '&H003BFFFF'; // Bright Yellow in BGR (&H003BFFFF)
      fontName = 'Microsoft YaHei';
      outline = '3';
      shadow = '2';
      break;
    case 'tencent':
      primaryColor = '&H00FFFFFF';
      fontName = 'PingFang SC';
      outline = '1.5';
      shadow = '2';
      break;
    case 'iqiyi':
      primaryColor = '&H00FFFFFF';
      outlineColor = '&H003CC700'; // Greenish tint
      fontName = 'Microsoft YaHei';
      break;
    case 'douyu':
      primaryColor = '&H000099FF'; // Vibrant Orange/Gold
      fontName = 'Impact';
      fontSize = '26';
      outline = '3';
      break;
    case 'bilibili':
      primaryColor = '&H00FFFFFF';
      fontName = 'Microsoft YaHei';
      outline = '2.5';
      break;
    case 'imax':
      primaryColor = '&H00CEE7F7'; // Warm ivory gold
      fontName = 'Georgia';
      fontSize = '25';
      bold = '0';
      break;
    case 'hbo':
      primaryColor = '&H0000E6FF'; // Golden yellow
      fontName = 'Arial';
      fontSize = '25';
      bold = '1';
      outline = '3';
      break;
    case 'netflix':
      primaryColor = '&H00FFFFFF';
      fontName = 'Arial';
      outline = '1';
      shadow = '0';
      break;
    case 'youtube':
      primaryColor = '&H00FFFFFF';
      fontName = 'Roboto';
      outline = '1';
      break;
  }

  let ass = `[Script Info]
Title: ${movieTitle}
ScriptType: v4.00+
WrapStyle: 0
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${fontName},${fontSize},${primaryColor},&H000000FF,${outlineColor},&H00000000,${bold},0,0,0,100,100,0,0,1,${outline},${shadow},2,10,10,25,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  for (const cue of cues) {
    const startStr = secondsToAssTime(cue.start);
    const endStr = secondsToAssTime(cue.end);
    let text = cue.textZh ? `${cue.textZh}\\N{\\fs16\\c&HFFFFFF&}${cue.textEn}` : cue.textEn;
    text = text.replace(/\n/g, '\\N');
    ass += `Dialogue: 0,${startStr},${endStr},Default,,0,0,0,,${text}\n`;
  }

  return ass;
}

/**
 * Downloads a text content as a file to browser
 */
export function downloadFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
