// User settings (AI provider, API keys, models), stored only on this device.

import { PROVIDERS, type AiConfig, type ProviderName } from './providers.ts'
import { DEFAULT_TTS_MODEL, DEFAULT_VOICE, type TtsConfig } from './tts.ts'
import { parseRepo, type GithubConfig } from './github.ts'

export interface Settings {
  provider: ProviderName
  keys: Partial<Record<ProviderName, string>>
  models: Partial<Record<ProviderName, string>>
  /** Look a word up as soon as it's selected, instead of after tapping 查词. */
  autoLookup: boolean
  /** Anki deck on export: one deck per book (deck column in the file), or none in the
   *  file so the user picks the deck in Anki's import dialog. */
  deckMode: DeckMode
  /** Card audio: Gemini TTS, hosted on the user's GitHub Pages repository. */
  tts: TtsSettings
}

export interface TtsSettings {
  /** Generate audio for the front and the sentence when a card is added. */
  enabled: boolean
  geminiKey: string
  /** Empty = default model/voice. */
  model: string
  voice: string
  githubToken: string
  /** "owner/name" of the public repository whose Pages site serves the audio. */
  githubRepo: string
}

export const defaultTts = (): TtsSettings =>
  ({ enabled: false, geminiKey: '', model: '', voice: '', githubToken: '', githubRepo: '' })

export type DeckMode = 'per-book' | 'choose'

const KEY = 'epub-anki:settings'

class SettingsStore extends EventTarget {
  #s: Settings = { provider: 'openai', keys: {}, models: {}, autoLookup: false, deckMode: 'per-book', tts: defaultTts() }

  constructor() {
    super()
    try {
      const raw = localStorage.getItem(KEY)
      if (raw) {
        const p = JSON.parse(raw) as Partial<Settings>
        if (p.provider && p.provider in PROVIDERS) this.#s.provider = p.provider
        this.#s.keys = { ...p.keys }
        this.#s.models = { ...p.models }
        this.#s.autoLookup = p.autoLookup === true
        this.#s.deckMode = p.deckMode === 'choose' ? 'choose' : 'per-book'
        this.#s.tts = { ...defaultTts(), ...p.tts }
      }
    } catch { /* storage unavailable: defaults */ }
  }

  get(): Readonly<Settings> {
    return this.#s
  }

  set(next: Settings) {
    this.#s = next
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch { /* not persisted */ }
    this.dispatchEvent(new Event('change'))
  }

  /** Active AI config, or null when no key is set for the chosen provider. */
  config(): AiConfig | null {
    const { provider, keys, models } = this.#s
    const apiKey = keys[provider]?.trim()
    if (!apiKey) return null
    return { provider, apiKey, model: models[provider]?.trim() || PROVIDERS[provider].defaultModel }
  }

  /** Gemini TTS config, or null when card audio is off or has no key. */
  ttsConfig(): TtsConfig | null {
    const t = this.#s.tts
    const apiKey = t.geminiKey.trim()
    if (!t.enabled || !apiKey) return null
    return { apiKey, model: t.model.trim() || DEFAULT_TTS_MODEL, voice: t.voice.trim() || DEFAULT_VOICE }
  }

  /** GitHub audio hosting config, or null when not set up. */
  githubConfig(): GithubConfig | null {
    const t = this.#s.tts
    const repo = parseRepo(t.githubRepo)
    const token = t.githubToken.trim()
    return repo && token ? { token, repo } : null
  }
}

export const settings = new SettingsStore()
