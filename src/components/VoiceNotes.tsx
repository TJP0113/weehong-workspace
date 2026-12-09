import { useEffect, useRef, useState } from 'react';
import { DEMO } from '../lib/firebase';
import { callApi } from '../lib/notify';
import { Icon } from './Icon';

// 讲话变维修事项：录音 → 后端（Whisper + Qwen）→ 草稿清单 → 员工确认后加入
const MAX_SEC = 60;
const RATE = 16000;

type Phase = 'idle' | 'rec' | 'busy' | 'draft';
export type VoiceLine = { text: string; on: boolean };

/** 录音转成 16kHz 单声道 WAV（各手机都能录，Whisper 一定读得懂，60 秒约 1.9MB） */
async function toWav(blob: Blob): Promise<string> {
  const AC: typeof AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext;
  const ctx = new AC();
  const src = await ctx.decodeAudioData(await blob.arrayBuffer());
  ctx.close();
  const off = new OfflineAudioContext(1, Math.ceil(src.duration * RATE), RATE);
  const node = off.createBufferSource();
  node.buffer = src;
  node.connect(off.destination);
  node.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true);
  v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) { const x = Math.max(-1, Math.min(1, pcm[i])); v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true); }
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function useVoiceNotes(onError: (msg: string) => void) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [sec, setSec] = useState(0);
  const [lines, setLines] = useState<VoiceLine[]>([]);
  const [heard, setHeard] = useState('');
  const rec = useRef<MediaRecorder | null>(null);
  const timer = useRef<number>();
  const cancelled = useRef(false);

  const cleanup = () => {
    window.clearInterval(timer.current);
    rec.current?.stream.getTracks().forEach((t) => t.stop());
    rec.current = null;
  };
  useEffect(() => () => { cancelled.current = true; cleanup(); }, []);

  const process = async (blob: Blob) => {
    setPhase('busy');
    try {
      let r: { transcript: string; lines: string[] };
      if (DEMO) {
        await new Promise((ok) => setTimeout(ok, 1200));
        r = { transcript: '前面左边刹车皮磨到差不多了要换，然后 alternator 充电不够要检查，还有 engine oil 有漏，顺便换 air filter', lines: ['更换 FRONT LH 刹车皮', '检查 alternator 充电', '检查 engine oil 漏油', '更换 air filter'] };
      } else {
        r = await callApi('/api/ai/voice-jobs', { audio: await toWav(blob) });
      }
      if (cancelled.current) return;
      if (!r.lines?.length) { onError(r.transcript ? '听到了，但没有整理出维修事项，请再讲一次' : '没有听到声音，请靠近一点再讲'); setPhase('idle'); return; }
      setHeard(r.transcript || '');
      setLines(r.lines.map((text) => ({ text, on: true })));
      setPhase('draft');
    } catch (e: any) {
      onError(/Neuron|quota|limit|4006/i.test(String(e?.message)) ? '今天的免费 AI 额度用完了，明天早上 8 点后再试，或直接打字' : `整理失败：${e?.message || e}`);
      setPhase('idle');
    }
  };

  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { onError('这个浏览器不能录音，请直接打字'); return; }
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { onError('没有麦克风权限，请在浏览器设定里允许使用麦克风'); return; }
    const chunks: Blob[] = [];
    const mr = new MediaRecorder(stream);
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    mr.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      if (rec.current !== mr) return; // 已取消或已开始新的录音
      cleanup();
      process(new Blob(chunks, { type: mr.mimeType }));
    };
    rec.current = mr;
    mr.start();
    setSec(0);
    setPhase('rec');
    const t0 = Date.now();
    timer.current = window.setInterval(() => {
      const s = Math.floor((Date.now() - t0) / 1000);
      setSec(s);
      if (s >= MAX_SEC) mr.state === 'recording' && mr.stop();
    }, 250);
  };
  const stop = () => { if (rec.current?.state === 'recording') rec.current.stop(); };
  const discard = () => {
    if (rec.current) { const mr = rec.current; cleanup(); if (mr.state === 'recording') mr.stop(); }
    setPhase('idle'); setLines([]); setHeard('');
  };
  return { phase, sec, lines, setLines, heard, start, stop, discard, maxSec: MAX_SEC };
}

export type Voice = ReturnType<typeof useVoiceNotes>;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** 放在输入栏里：录音中时取代文字框 */
export function VoiceBar({ v }: { v: Voice }) {
  if (v.phase === 'rec') return (
    <div className="voicebar" role="status" aria-live="polite">
      <span className="voicewave" aria-hidden="true"><i /><i /><i /><i /></span>
      <span className="voicetime"><b>{mmss(v.sec)}</b><span className="muted"> / {mmss(v.maxSec)}</span></span>
      <span className="muted small">讲完按停止</span>
    </div>
  );
  if (v.phase === 'busy') return <div className="voicebar" role="status" aria-live="polite"><span className="spin" aria-hidden="true" /><span className="muted">正在把录音整理成维修事项…</span></div>;
  return null;
}

export function VoiceButton({ v }: { v: Voice }) {
  if (v.phase === 'rec') return <>
    <button className="btn sm ghost" type="button" onClick={v.discard}>取消</button>
    <button className="iconbtn voicebtn on" type="button" aria-label="停止录音" title="停止录音" onClick={v.stop}><span className="stopsq" aria-hidden="true" /></button>
  </>;
  return <button className="iconbtn voicebtn" type="button" aria-label="用讲的新增维修事项" title="用讲的新增维修事项" disabled={v.phase !== 'idle'} onClick={v.start}><Icon name="mic" /></button>;
}

/** 输入栏下方：AI 整理出的草稿，员工改好再加入 */
export function VoiceDraft({ v, onAdd }: { v: Voice; onAdd: (lines: string[]) => Promise<void> }) {
  const [saving, setSaving] = useState(false);
  if (v.phase !== 'draft') return null;
  const picked = v.lines.filter((l) => l.on && l.text.trim());
  const set = (i: number, p: Partial<VoiceLine>) => v.setLines((xs) => xs.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const add = async () => { setSaving(true); try { await onAdd(picked.map((l) => l.text.trim())); v.discard(); } finally { setSaving(false); } };
  return (
    <div className="voicedraft" role="region" aria-label="从录音整理出的维修事项">
      <div className="voicehead">
        <b>整理出 {v.lines.length} 条</b><span className="muted small">先看一遍，不对的可以直接改或取消勾选</span>
      </div>
      <ul className="voicelist">
        {v.lines.map((l, i) => (
          <li key={i} className={l.on ? '' : 'off'}>
            <label className="voicechk"><input type="checkbox" checked={l.on} onChange={(e) => set(i, { on: e.target.checked })} aria-label={`加入「${l.text}」`} /></label>
            <input className="voicetext" value={l.text} onChange={(e) => set(i, { text: e.target.value })} aria-label={`第 ${i + 1} 条维修事项`} />
          </li>
        ))}
      </ul>
      {v.heard && <details className="voiceheard"><summary className="small muted">听到的原话</summary><p className="small">{v.heard}</p></details>}
      <div className="voiceacts">
        <button className="btn ghost sm" type="button" onClick={v.discard}>不要了</button>
        <button className="btn ghost sm" type="button" onClick={() => { v.discard(); v.start(); }}><Icon name="mic" size={15} />重讲</button>
        <button className="btn" type="button" disabled={!picked.length || saving} onClick={add}>加入 {picked.length} 条维修事项</button>
      </div>
    </div>
  );
}
