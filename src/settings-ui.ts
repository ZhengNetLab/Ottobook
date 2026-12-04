// Settings dialog: AI provider, API key and model. Values stay on this device.

import { settings, type DeckMode, type Settings } from './settings'
import { DEFAULT_TTS_MODEL, DEFAULT_VOICE, encodeMp3, synthesize, TTS_MODELS, TTS_VOICES } from './tts'
import { checkRepo, parseRepo } from './github'
import { PROVIDERS, type ProviderName } from './providers'
import { lookup } from './ai'
import { el } from './dom'
import { BUILD_TIME, formatBuild, latestBuild, syncApp } from './update'

let dialog: HTMLDialogElement | null = null

/** Decode an MP3 and tell whether it's (nearly) silent. False when it can't be checked. */
async function mp3Silent(mp3: Uint8Array): Promise<boolean> {
  try {
    const buf = await new OfflineAudioContext(1, 1, 24000).decodeAudioData(mp3.slice().buffer)
    const d = buf.getChannelData(0)
    let peak = 0
    for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]))
    return peak < 0.01
  } catch {
    return false
  }
}

function build(): HTMLDialogElement {
  const d = el('dialog', 'settings-dialog')
  const form = el('form')
  form.method = 'dialog'

  const head = el('div', 'settings-head')
  const version = el('span', 'settings-version', `版本 ${formatBuild(BUILD_TIME)}`)
  const sync = el('button', 'text-btn sync-btn', '同步')
  sync.type = 'button'
  sync.title = '下载最新版本并重新载入'
  head.append(el('h2', undefined, '设置'), version, sync)

  const providerSel = el('select')
  for (const [id, p] of Object.entries(PROVIDERS)) {
    const o = el('option', undefined, p.label)
    o.value = id
    providerSel.append(o)
  }

  const keyInput = el('input')
  keyInput.type = 'password'
  keyInput.autocomplete = 'off'
  keyInput.spellcheck = false
  keyInput.placeholder = 'sk-...'
  const showKey = el('button', 'text-btn', '显示')
  showKey.type = 'button'
  showKey.addEventListener('click', () => {
    const hidden = keyInput.type === 'password'
    keyInput.type = hidden ? 'text' : 'password'
    showKey.textContent = hidden ? '隐藏' : '显示'
  })
  const keyRow = el('div', 'settings-inline')
  keyRow.append(keyInput, showKey)
  const externalLink = (text: string) => {
    const link = el('a', 'settings-link')
    const label = el('span', 'settings-link-label', text)
    const arrow = el('span', undefined, '↗')
    arrow.setAttribute('aria-hidden', 'true')
    label.append(arrow)
    link.append(label)
    link.target = '_blank'
    link.rel = 'noopener'
    return link
  }
  const keyLink = externalLink('去官网获取 API key')

  const modelInput = el('input')
  modelInput.spellcheck = false
  modelInput.setAttribute('list', 'model-options')
  const modelList = el('datalist')
  modelList.id = 'model-options'

  const row = (label: string, ...children: Node[]) => {
    const l = el('label', 'settings-row')
    l.append(el('span', undefined, label), ...children)
    return l
  }

  const status = el('div', 'settings-status')
  const syncStatus = el('div', 'settings-status')
  status.setAttribute('role', 'status')
  syncStatus.setAttribute('role', 'status')
  const auto = el('input')
  auto.type = 'checkbox'
  const autoRow = el('label', 'settings-check')
  const autoText = el('span')
  autoText.append('选词后自动查词', el('small', undefined, '关闭时，选词后先显示「查词」按钮，点一下才查（不会误查、更省额度）'))
  autoRow.append(auto, autoText)

  // Anki deck on export
  const deckSel = el('select')
  for (const [value, label] of [['per-book', '每本书自动一个牌组（Otto生词::书名）'], ['choose', '导入时在 Anki 里自己选牌组']]) {
    const o = el('option', undefined, label)
    o.value = value
    deckSel.append(o)
  }

  // ---- Card audio (Gemini TTS, hosted on the user's GitHub Pages repo) ----
  const secret = (placeholder: string) => {
    const input = el('input')
    input.type = 'password'
    input.autocomplete = 'off'
    input.spellcheck = false
    input.placeholder = placeholder
    const show = el('button', 'text-btn', '显示')
    show.type = 'button'
    show.addEventListener('click', () => {
      const hidden = input.type === 'password'
      input.type = hidden ? 'text' : 'password'
      show.textContent = hidden ? '隐藏' : '显示'
    })
    const wrap = el('div', 'settings-inline')
    wrap.append(input, show)
    return { input, wrap }
  }
  const withList = (id: string, values: string[], placeholder: string) => {
    const input = el('input')
    input.spellcheck = false
    input.placeholder = placeholder
    input.setAttribute('list', id)
    const list = el('datalist')
    list.id = id
    list.append(...values.map((v) => Object.assign(el('option'), { value: v })))
    return [input, list] as const
  }
  const ttsOn = el('input')
  ttsOn.type = 'checkbox'
  const ttsOnRow = el('label', 'settings-check')
  const ttsOnText = el('span')
  ttsOnText.append('加入卡片时生成语音',
    el('small', undefined, '正面和例句各一段，用 Gemini 朗读；上传到你的 GitHub 仓库后，导出的 Anki 卡片里有播放按钮'))
  ttsOnRow.append(ttsOn, ttsOnText)
  const gemini = secret('AIza...')
  const geminiLink = externalLink('去官网获取 Gemini API key')
  geminiLink.href = 'https://aistudio.google.com/apikey'
  const [voiceInput, voiceList] = withList('tts-voices', TTS_VOICES, `默认 ${DEFAULT_VOICE}`)
  const [ttsModelInput, ttsModelList] = withList('tts-models', TTS_MODELS, `默认 ${DEFAULT_TTS_MODEL}`)
  const repoInput = el('input')
  repoInput.spellcheck = false
  repoInput.placeholder = '用户名/仓库名，或仓库链接'
  const ghToken = secret('github_pat_...')
  const ttsHint = el('p', 'settings-hint',
    '仓库要公开，并在仓库设置里开启 Pages（Deploy from a branch → main）。' +
    'Token 用 fine-grained，只授权这个仓库的 Contents: Read and write。')
  const ttsTest = el('button', 'text-btn', '测试语音')
  ttsTest.type = 'button'
  const ttsPlay = el('button', 'text-btn', '▶ 试听')
  ttsPlay.type = 'button'
  ttsPlay.hidden = true
  let testUrl: string | null = null
  let testAudio: HTMLAudioElement | null = null
  /** Play the last test audio; resolves false when the browser refused (e.g. autoplay rules). */
  const playTest = async () => {
    if (!testUrl) return false
    testAudio?.pause()
    testAudio = new Audio(testUrl)
    try {
      await testAudio.play()
      return true
    } catch {
      return false
    }
  }
  ttsPlay.addEventListener('click', async () => {
    if (!(await playTest())) {
      ttsStatus.className = 'settings-status error'
      ttsStatus.textContent = '浏览器拒绝播放（检查手机是否静音、媒体音量）'
    }
  })
  const ttsButtons = el('div', 'settings-inline')
  ttsButtons.append(ttsTest, ttsPlay)
  const ttsStatus = el('div', 'settings-status')
  ttsStatus.setAttribute('role', 'status')
  const ttsSection = el('div', 'settings-section')
  ttsSection.append(el('h3', undefined, '卡片语音'), ttsOnRow, row('Gemini API key', gemini.wrap), geminiLink,
    row('声音', voiceInput, voiceList), row('语音模型', ttsModelInput, ttsModelList),
    row('GitHub 仓库', repoInput), row('GitHub token', ghToken.wrap), ttsHint, ttsButtons, ttsStatus)

  ttsTest.addEventListener('click', async () => {
    const key = gemini.input.value.trim()
    const say = (cls: string, text: string) => {
      ttsStatus.className = `settings-status ${cls}`
      ttsStatus.textContent = text
    }
    if (!key) return say('error', '请先填写 Gemini API key')
    ttsTest.disabled = true
    say('', '生成语音中…')
    try {
      const t0 = performance.now()
      const { pcm, rate } = await synthesize('Guten Morgen! Die Frau sieht heute sehr müde aus.', 'de',
        { apiKey: key, model: ttsModelInput.value.trim() || DEFAULT_TTS_MODEL, voice: voiceInput.value.trim() || DEFAULT_VOICE })
      const mp3 = await encodeMp3(pcm, rate)
      const secs = ((performance.now() - t0) / 1000).toFixed(1)
      if (testUrl) URL.revokeObjectURL(testUrl)
      testUrl = URL.createObjectURL(new Blob([mp3 as BlobPart], { type: 'audio/mpeg' }))
      ttsPlay.hidden = false
      // Peak level, to tell "no sound came back" from "the phone didn't play it".
      let peak = 0
      for (const x of pcm) peak = Math.max(peak, Math.abs(x))
      if (peak < 300) throw new Error(`Gemini 返回的音频是静音（${(pcm.length / rate).toFixed(1)} 秒）`)
      // And the MP3 itself (an encoder setting once produced silent MP3s from good audio).
      if (await mp3Silent(mp3)) throw new Error('生成的 MP3 是静音（编码出错），请把这条信息告诉开发者')
      // Autoplay is usually blocked here: the tap was several seconds ago. The ▶ button always works.
      const autoplayed = await playTest()
      let msg = `✓ 语音可用（用时 ${secs} 秒，${(pcm.length / rate).toFixed(1)} 秒音频，${Math.round(mp3.length / 1024)} KB）` +
        (autoplayed ? '' : '，点 ▶ 试听')
      const repo = parseRepo(repoInput.value)
      const token = ghToken.input.value.trim()
      if (repoInput.value.trim() || token) {
        if (!repo) throw new Error(`${msg}；但 GitHub 仓库格式不对，应为 用户名/仓库名`)
        if (!token) throw new Error(`${msg}；但还没填 GitHub token`)
        say('', `${msg}；检查 GitHub 仓库…`)
        try {
          await checkRepo({ token, repo })
        } catch (e) {
          throw new Error(`${msg}；但 ${e instanceof Error ? e.message : e}`)
        }
        msg += '；GitHub 仓库可写入'
      } else msg += '。未设置 GitHub：语音只能在本机播放，导出的卡片不带语音'
      say('ok', msg)
    } catch (e) {
      say('error', e instanceof Error ? e.message : String(e))
    } finally {
      ttsTest.disabled = false
    }
  })

  const hint = el('p', 'settings-hint', 'API key 和 token 只保存在这台设备的浏览器里，查词、生成语音时直接发送给对应的服务。')

  const test = el('button', 'text-btn', '测试')
  test.type = 'button'
  const cancel = el('button', 'text-btn', '取消')
  cancel.type = 'button'
  const save = el('button', 'primary-btn', '保存')
  save.type = 'submit'
  const actions = el('div', 'settings-actions')
  actions.append(test, el('span', 'spacer'), cancel, save)

  form.append(head, syncStatus, row('AI 服务', providerSel), row('API key', keyRow), keyLink,
    row('模型', modelInput, modelList), autoRow, row('导出到 Anki 的牌组', deckSel), ttsSection, hint, actions, status)
  d.append(form)

  // Draft edits per provider so switching the dropdown doesn't lose typed keys.
  let draft: Settings
  const current = () => providerSel.value as ProviderName
  const showProvider = () => {
    const p = PROVIDERS[current()]
    keyInput.value = draft.keys[current()] ?? ''
    modelInput.value = draft.models[current()] ?? ''
    modelInput.placeholder = `默认 ${p.defaultModel}`
    modelList.replaceChildren(...p.models.map((m) => Object.assign(el('option'), { value: m })))
    keyLink.href = p.keyUrl
    status.textContent = ''
  }
  const capture = () => {
    draft.keys[current()] = keyInput.value.trim()
    draft.models[current()] = modelInput.value.trim()
  }

  providerSel.addEventListener('focus', capture)
  providerSel.addEventListener('change', showProvider)
  test.addEventListener('click', async () => {
    capture()
    const provider = current()
    const apiKey = draft.keys[provider]
    if (!apiKey) {
      status.className = 'settings-status error'
      status.textContent = '请先填写 API key'
      return
    }
    status.className = 'settings-status'
    status.textContent = '测试中…'
    test.disabled = true
    const t0 = performance.now()
    try {
      const r = await lookup({ word: 'serendipity', sentence: 'Finding that book was pure serendipity.', lang: 'en' },
        { provider, apiKey, model: draft.models[provider] || PROVIDERS[provider].defaultModel })
      status.className = 'settings-status ok'
      status.textContent = `✓ 可用（${((performance.now() - t0) / 1000).toFixed(1)} 秒）：serendipity → ${r.meaning}`
    } catch (e) {
      status.className = 'settings-status error'
      status.textContent = e instanceof Error ? e.message : String(e)
    } finally {
      test.disabled = false
    }
  })
  sync.addEventListener('click', async () => {
    sync.disabled = true
    syncStatus.className = 'settings-status'
    syncStatus.textContent = '正在检查新版本…'
    const r = await syncApp() // reloads when there is a newer version
    sync.disabled = false
    syncStatus.className = r === 'latest' ? 'settings-status ok' : 'settings-status error'
    syncStatus.textContent = r === 'latest' ? '✓ 已是最新版本' : '连不上网站，请联网后再试'
  })
  cancel.addEventListener('click', () => d.close())
  form.addEventListener('submit', () => {
    capture()
    settings.set({
      ...draft, provider: current(), autoLookup: auto.checked, deckMode: deckSel.value as DeckMode,
      tts: {
        enabled: ttsOn.checked, geminiKey: gemini.input.value.trim(), model: ttsModelInput.value.trim(),
        voice: voiceInput.value.trim(), githubToken: ghToken.input.value.trim(),
        githubRepo: parseRepo(repoInput.value) ?? repoInput.value.trim(),
      },
    })
  })
  d.addEventListener('settings-open', () => {
    const s = settings.get()
    draft = { provider: s.provider, keys: { ...s.keys }, models: { ...s.models }, autoLookup: s.autoLookup, deckMode: s.deckMode, tts: { ...s.tts } }
    ttsOn.checked = s.tts.enabled
    gemini.input.value = s.tts.geminiKey
    voiceInput.value = s.tts.voice
    ttsModelInput.value = s.tts.model
    repoInput.value = s.tts.githubRepo
    ghToken.input.value = s.tts.githubToken
    ttsStatus.textContent = ''
    syncStatus.textContent = ''
    auto.checked = s.autoLookup
    deckSel.value = s.deckMode
    providerSel.value = s.provider
    showProvider()
    // Quietly tell whether a newer version is out.
    sync.classList.remove('has-update')
    sync.textContent = '同步'
    void latestBuild().then((latest) => {
      if (latest && latest !== BUILD_TIME) {
        sync.classList.add('has-update')
        sync.textContent = '同步新版本'
      }
    })
  })
  document.body.append(d)
  return d
}

export function openSettings() {
  dialog ??= build()
  dialog.dispatchEvent(new Event('settings-open'))
  dialog.showModal()
}
