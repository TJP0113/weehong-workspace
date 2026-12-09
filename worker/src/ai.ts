import type { Env } from './env';

// 讲话变维修事项：Whisper 转文字 → Qwen 拆成一条一条维修事项
// 都用 Cloudflare Workers AI（免费额度：每天 10,000 Neurons，UTC 00:00 重置）
const STT = '@cf/openai/whisper-large-v3-turbo';
const LLM = '@cf/qwen/qwen3-30b-a3b-fp8';
const MAX_AUDIO = 4 * 1024 * 1024; // base64 长度上限（约 3MB 录音，≈ 1–2 分钟）

const SYSTEM = `你是马来西亚一间卡车/机械维修厂的助手。维修员用口语（华语、英语、马来语、福建话夹杂）讲出检查结果。
把内容拆成一条一条“维修事项”，每条是一件要做或已发现的事。规则：
- 用简短中文写，保留零件英文名、位置（FRONT LH / REAR RH 等）、数量和型号，例如「更换 FRONT LH 刹车皮」「检查 alternator 充电」。
- 去掉口头禅、重复和与维修无关的话。
- 讲到“顺便/还有/然后”的另一件事就拆成新的一条。
- 不要编造没有讲到的东西；听不清就照原意写。
只输出 JSON：{"lines": ["...", "..."]}，没有维修事项就输出 {"lines": []}。`;

export async function voiceJobs(env: Env, body: any) {
  if (!env.AI) throw Object.assign(new Error('后端还没有开启 Workers AI（wrangler.toml 的 [ai] binding）'), { status: 500 });
  const audio = String(body?.audio || '');
  if (!audio) throw Object.assign(new Error('没有收到录音'), { status: 400 });
  if (audio.length > MAX_AUDIO) throw Object.assign(new Error('录音太长，请分开几次讲'), { status: 413 });

  const stt: any = await env.AI.run(STT as any, { audio, task: 'transcribe', vad_filter: true } as any);
  const transcript = String(stt?.text || '').trim();
  if (!transcript) return { transcript: '', lines: [] };

  const out: any = await env.AI.run(LLM as any, {
    messages: [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: `/no_think\n${transcript}` },
    ],
    response_format: { type: 'json_schema', json_schema: { type: 'object', properties: { lines: { type: 'array', items: { type: 'string' } } }, required: ['lines'] } },
    max_tokens: 800,
    temperature: 0.2,
  } as any);
  return { transcript, lines: parseLines(out, transcript) };
}

/** 模型回复可能是 {response}、OpenAI 格式 choices，或已经是对象；都整理成字符串数组 */
function parseLines(out: any, transcript: string): string[] {
  let v: any = out?.response ?? out?.choices?.[0]?.message?.content ?? out;
  if (typeof v === 'string') {
    const s = v.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    const m = s.match(/\{[\s\S]*\}/);
    try { v = JSON.parse(m ? m[0] : s); } catch { v = null; }
  }
  const lines = Array.isArray(v) ? v : Array.isArray(v?.lines) ? v.lines : null;
  if (!lines) return [transcript]; // 拆不出来就整段当一条，让员工自己改
  return lines.map((x: any) => String(x || '').trim()).filter(Boolean).slice(0, 20);
}
