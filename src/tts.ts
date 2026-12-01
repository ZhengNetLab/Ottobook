// Text-to-speech for card audio: Gemini TTS (called from the browser with the user's own
// key) via the Interactions API. It returns WAV (24 kHz 16-bit mono); the PCM samples are
// encoded to a small MP3 here.
// The 2.5/3.1 preview TTS models (generateContent API) shut down on 2026-12-18; the 3.8 models
// replace them and are only used through POST /v1beta/interactions.

export const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta'
/** Flash: best voice quality ("maximum acoustic fidelity"); Flash-Lite: cheaper and faster. */
export const TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']
export const DEFAULT_TTS_MODEL = TTS_MODELS[0]
/** A few of Gemini's 30 prebuilt voices (any voice name can be typed). */
export const TTS_VOICES = ['Kore', 'Charon', 'Puck', 'Aoede', 'Leda', 'Orus', 'Zephyr', 'Fenrir']
export const DEFAULT_VOICE = 'Kore'

export interface TtsConfig {
  apiKey: string
  model: string
  voice: string
}

/** Delivery style (sent separately from the text, so it is never read aloud). The language
 *  is detected from the text. */
const STYLE = 'clear, natural, slightly slow pace, like a language teacher reading for a learner'

/** Speak `text`; returns 16-bit mono PCM and its sample rate. `lang` is kept for the file
 *  name (cache key) but the model detects the language itself. */
export async function synthesize(text: string, _lang: string | undefined, cfg: TtsConfig): Promise<{ pcm: Int16Array; rate: number }> {
  let res: Response
  try {
    res = await fetch(`${GEMINI_BASE}/interactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey },
      body: JSON.stringify({
        model: cfg.model,
        input: [{
          type: 'user_input',
          content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style: STYLE }] }],
        }],
        response_format: { type: 'audio' },
        // Single speaker: an array (multi-speaker uses an object).
        generation_config: { speech_config: [{ voice: cfg.voice }] },
      }),
    })
  } catch {
    throw new Error('语音请求失败（网络不通？）')
  }
  const body = await res.json().catch(() => null) as InteractionResponse | null
  if (!res.ok) {
    const msg = body?.error?.message
    if ((res.status === 400 || res.status === 403) && /api key/i.test(msg ?? '')) throw new Error('Gemini API key 无效')
    if (res.status === 404) throw new Error(`Gemini 没有这个语音模型：${cfg.model}`)
    throw new Error(`Gemini 语音出错（${res.status}）${msg ? `：${msg}` : ''}`)
  }
  const audio = (body?.steps ?? [])
    .filter((s) => s.type === 'model_output')
    .flatMap((s) => s.content ?? [])
    .filter((c) => c.type === 'audio' && c.data)
    .at(-1)
  if (!audio?.data) throw new Error('Gemini 没有返回音频')
  const bin = atob(audio.data)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return decodePcm(bytes, audio.sample_rate)
}

interface InteractionResponse {
  error?: { message?: string }
  steps?: Array<{ type?: string; content?: Array<{ type?: string; data?: string; mime_type?: string; sample_rate?: number }> }>
}

/** 16-bit PCM from a WAV file (RIFF header, the default) or headerless L16 (little-endian). */
export function decodePcm(bytes: Uint8Array, sampleRate = 24000): { pcm: Int16Array; rate: number } {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (o: number) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3])
  if (bytes.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') {
    return { pcm: toInt16(bytes, 0, bytes.length), rate: sampleRate }
  }
  let rate = sampleRate
  for (let o = 12; o + 8 <= bytes.length;) {
    const id = tag(o)
    const size = v.getUint32(o + 4, true)
    if (id === 'fmt ') {
      if (v.getUint16(o + 8 + 2, true) !== 1 || v.getUint16(o + 8 + 14, true) !== 16) throw new Error('Gemini 返回的不是单声道 16 位音频')
      rate = v.getUint32(o + 8 + 4, true)
    } else if (id === 'data') {
      // Streaming writers may leave the size as 0 or 0xFFFFFFFF: then it runs to the end.
      const len = size && o + 8 + size <= bytes.length ? size : bytes.length - o - 8
      return { pcm: toInt16(bytes, o + 8, len), rate }
    }
    o += 8 + size + (size & 1)
  }
  throw new Error('Gemini 返回的音频格式无法识别')
}

/** Copy (the offset may be odd, which Int16Array views don't allow). Little-endian, like every platform we run on. */
function toInt16(bytes: Uint8Array, offset: number, length: number): Int16Array {
  return new Int16Array(bytes.slice(offset, offset + (length & ~1)).buffer)
}

/**
 * Bumped when the encoding changes, so clips made the old way are regenerated (it's part of
 * the file name and stored on each clip). v1 was 32 kbps, which came out silent: lamejs at a
 * 24 kHz input produces empty frames at 24/32 kbps (40 kbps and up are fine; tested in Chrome
 * by decoding the MP3 back).
 */
export const AUDIO_VERSION = 2

/** Encode mono PCM as a 48 kbps MP3 (~6 KB per second of speech). lamejs is loaded on first use. */
export async function encodeMp3(pcm: Int16Array, rate: number): Promise<Uint8Array> {
  const { Mp3Encoder } = await import('@breezystack/lamejs')
  const enc = new Mp3Encoder(1, rate, 48)
  const chunks: Uint8Array[] = []
  for (let i = 0; i < pcm.length; i += 1152) chunks.push(enc.encodeBuffer(pcm.subarray(i, i + 1152)))
  chunks.push(enc.flush())
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
  let o = 0
  for (const c of chunks) {
    out.set(c, o)
    o += c.length
  }
  return out
}

/** Audio file name: hash of what determines the sound, so the same text is generated once. */
export async function audioFileName(text: string, lang: string | undefined, cfg: Pick<TtsConfig, 'model' | 'voice'>): Promise<string> {
  const key = `v${AUDIO_VERSION}\u0000${cfg.model}\u0000${cfg.voice}\u0000${lang ?? ''}\u0000${text.trim()}`
  const bytes = new TextEncoder().encode(key)
  let hex: string
  if (crypto.subtle) {
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    hex = [...d.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('')
  } else {
    // crypto.subtle needs HTTPS; plain-http LAN testing gets a weaker (FNV-1a, 2×32-bit) hash.
    let a = 0x811c9dc5, b = 0x01000193
    for (const x of bytes) {
      a = Math.imul(a ^ x, 0x01000193) >>> 0
      b = Math.imul(b ^ x, 0x5bd1e995) >>> 0
    }
    hex = a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')
  }
  return `${hex}.mp3`
}
