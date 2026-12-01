// Card audio: speech for the front and the sentence, generated in the background when a
// card is added (or its front edited), kept in IndexedDB for playback in the app, and
// uploaded to the user's GitHub Pages repository so exported Anki cards can link to it.

import { cards, type AudioClip, type AudioPart, type Card } from './cards'
import { audioUrl, uploadAudio } from './github'
import { getAudio, putAudio } from './library-db'
import { settings } from './settings'
import { AUDIO_VERSION, audioFileName, encodeMp3, synthesize } from './tts'

const PARTS: AudioPart[] = ['word', 'sentence']

/** Text each part speaks, or '' when there's nothing to speak. */
const textOf = (c: Card, part: AudioPart) => (part === 'word' ? c.word : c.sentence).trim()

/** Generation/upload in progress, by `${cardId}:${part}`. */
const busy = new Map<string, Promise<void>>()
/** Last failure per `${cardId}:${part}` (this session only). */
const errors = new Map<string, string>()
/** Fires 'change' when busy/errors change, so the card list can update. */
export const audioEvents = new EventTarget()
const changed = () => audioEvents.dispatchEvent(new Event('change'))

export type PartState =
  | { kind: 'none' } // nothing to speak, or audio is off and there's no clip
  | { kind: 'busy' }
  | { kind: 'error'; message: string }
  | { kind: 'missing' } // audio is on but this part has no (current) clip
  | { kind: 'local'; clip: AudioClip } // playable here, not uploaded (to the current repo)
  | { kind: 'ready'; clip: AudioClip } // uploaded: exported cards get a play button

export function partState(c: Card, part: AudioPart): PartState {
  const text = textOf(c, part)
  if (!text) return { kind: 'none' }
  const k = `${c.id}:${part}`
  if (busy.has(k)) return { kind: 'busy' }
  const clip = c.audio?.[part]
  // A clip is stale when the text changed (front edited) or it was encoded the old way.
  const current = clip && clip.text === text && clip.v === AUDIO_VERSION ? clip : undefined
  const err = errors.get(k)
  if (err) return { kind: 'error', message: err }
  if (!current) return settings.ttsConfig() ? { kind: 'missing' } : { kind: 'none' }
  const repo = settings.githubConfig()?.repo
  return repo && current.repo === repo ? { kind: 'ready', clip: current } : { kind: 'local', clip: current }
}

/** Generate (if needed) and upload (if set up) whatever audio this card is missing. */
export function ensureAudio(id: string): Promise<void> {
  return Promise.all(PARTS.map((p) => ensurePart(id, p))).then(() => {})
}

function ensurePart(id: string, part: AudioPart): Promise<void> {
  const k = `${id}:${part}`
  const running = busy.get(k)
  if (running) return running
  const card = cards.get(id)
  if (!card) return Promise.resolve()
  const st = partState(card, part)
  const tts = settings.ttsConfig()
  const gh = settings.githubConfig()
  const needsClip = st.kind === 'missing' || (st.kind === 'error' && tts)
  const needsUpload = !!gh && (st.kind === 'local' || st.kind === 'error')
  if (!needsClip && !needsUpload) return Promise.resolve()

  const job = (async () => {
    try {
      const text = textOf(card, part)
      let clip = card.audio?.[part]
      if (!clip || clip.text !== text || clip.v !== AUDIO_VERSION) {
        if (!tts) return
        const file = await audioFileName(text, card.lang, tts)
        if (!(await getAudio(file))) {
          const { pcm, rate } = await synthesize(text, card.lang, tts)
          await putAudio(file, await encodeMp3(pcm, rate))
        }
        clip = { file, text, v: AUDIO_VERSION }
        cards.setAudio(id, part, clip)
      }
      if (gh && clip.repo !== gh.repo) {
        const bytes = await getAudio(clip.file)
        if (!bytes) throw new Error('本机找不到这段语音，请重新生成')
        await uploadAudio(gh, clip.file, bytes)
        cards.setAudio(id, part, { ...clip, repo: gh.repo })
      }
      errors.delete(k)
    } catch (e) {
      errors.set(k, e instanceof Error ? e.message : String(e))
    } finally {
      busy.delete(k)
      changed()
    }
  })()
  busy.set(k, job)
  errors.delete(k)
  changed()
  return job
}

/** Retry generation/upload for cards whose audio isn't ready (e.g. before exporting). */
export function ensureAll(list: readonly Card[]) {
  for (const c of list) void ensureAudio(c.id)
}

/** Number of cards in the list whose audio isn't uploaded yet (only counted when audio is set up). */
export function pendingCount(list: readonly Card[]): number {
  if (!settings.ttsConfig() || !settings.githubConfig()) return 0
  return list.filter((c) => PARTS.some((p) => {
    const k = partState(c, p).kind
    return k !== 'none' && k !== 'ready'
  })).length
}

/** URL to put in the exported card for this part, when uploaded to the current repo. */
export function exportUrl(c: Card, part: AudioPart): string | undefined {
  const st = partState(c, part)
  return st.kind === 'ready' ? audioUrl(st.clip.repo!, st.clip.file) : undefined
}

// ---- Playback in the app (from IndexedDB; works offline) ----

let player: HTMLAudioElement | null = null
let playingUrl: string | null = null

/** Play a clip; calling again with the same clip stops it. Returns false if it wasn't found. */
export async function playClip(clip: AudioClip): Promise<boolean> {
  const wasThis = player?.dataset.file === clip.file && !player.paused
  stopClip()
  if (wasThis) return true
  const bytes = await getAudio(clip.file)
  if (!bytes) return false
  playingUrl = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'audio/mpeg' }))
  player = new Audio(playingUrl)
  player.dataset.file = clip.file
  player.addEventListener('ended', stopClip)
  await player.play().catch(() => {})
  return true
}

export function stopClip() {
  player?.pause()
  player = null
  if (playingUrl) URL.revokeObjectURL(playingUrl)
  playingUrl = null
}
