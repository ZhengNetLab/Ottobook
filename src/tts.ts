// Text-to-speech for card audio: Gemini TTS (called from the browser with the user's own
// key) returns raw 16-bit mono PCM, which is encoded to a small MP3 here.

export const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta'
export const TTS_MODELS = ['gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts']
export const DEFAULT_TTS_MODEL = TTS_MODELS[0]
/** A few of Gemini's prebuilt voices (any voice name can be typed). */
export const TTS_VOICES = ['Kore', 'Charon', 'Puck', 'Aoede', 'Leda', 'Orus', 'Zephyr', 'Fenrir']
export const DEFAULT_VOICE = 'Kore'

export interface TtsConfig {
  apiKey: string
  model: string
  voice: string
}

const LANG_NAMES: Record<string, string> = {
  de: 'German', en: 'English', fr: 'French', es: 'Spanish', it: 'Italian', nl: 'Dutch',
  pt: 'Portuguese', ru: 'Russian', ja: 'Japanese', ko: 'Korean', zh: 'Chinese',
}

/** The instruction plus the text. Gemini TTS follows a short style prefix and reads only the text after it. */
function prompt(text: string, lang?: string): string {
  const name = lang ? LANG_NAMES[lang.toLowerCase().split('-')[0]] : undefined
  return `Read aloud clearly at a natural, slightly slow pace${name ? `, in ${name}` : ''}: ${text}`
}

/** Speak `text`; returns 16-bit mono PCM and its sample rate. */
export async function synthesize(text: string, lang: string | undefined, cfg: TtsConfig): Promise<{ pcm: Int16Array; rate: number }> {
  let res: Response
  try {
    res = await fetch(`${GEMINI_BASE}/models/${encodeURIComponent(cfg.model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt(text, lang) }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: cfg.voice } } },
        },
      }),
    })
  } catch {
    throw new Error('语音请求失败（网络不通？）')
  }
  const body = await res.json().catch(() => null) as GeminiResponse | null
  if (!res.ok) {
    const msg = body?.error?.message
    if (res.status === 400 && /api key/i.test(msg ?? '')) throw new Error('Gemini API key 无效')
    throw new Error(`Gemini 语音出错（${res.status}）${msg ? `：${msg}` : ''}`)
  }
  const data = body?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData
  if (!data?.data) throw new Error('Gemini 没有返回音频')
  const rate = Number(/rate=(\d+)/.exec(data.mimeType ?? '')?.[1]) || 24000
  const bin = atob(data.data)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  // L16 is little-endian on the wire from Gemini, same as every platform we run on.
  return { pcm: new Int16Array(bytes.buffer, 0, bytes.length >> 1), rate }
}

interface GeminiResponse {
  error?: { message?: string }
  candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> } }>
}

/** Encode mono PCM as a 32 kbps MP3 (~4 KB per second of speech). lamejs is loaded on first use. */
export async function encodeMp3(pcm: Int16Array, rate: number): Promise<Uint8Array> {
  const { Mp3Encoder } = await import('@breezystack/lamejs')
  const enc = new Mp3Encoder(1, rate, 32)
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
  const key = `${cfg.model}\u0000${cfg.voice}\u0000${lang ?? ''}\u0000${text.trim()}`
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
