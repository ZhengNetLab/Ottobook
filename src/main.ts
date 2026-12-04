import './style.css'
import { openBook, type Reader } from './reader'
import { initCardsUI } from './cards-ui'
import { cards } from './cards'
import { openSettings } from './settings-ui'
import { settings } from './settings'
import { initLibrary } from './library-ui'
import { getFile, markOpened, saveProgress, type BookMeta } from './library-db'
import { applyReadingTheme, readingPrefs } from './reading-prefs'
import { initReadingUI } from './reading-ui'
import { isIOS, isStandalone } from './platform'

applyReadingTheme()
readingPrefs.addEventListener('change', applyReadingTheme)

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => {
  const el = document.querySelector<T>(sel)
  if (!el) throw new Error(`Missing element ${sel}`)
  return el
}

const cardsUI = initCardsUI()
const readingUI = initReadingUI()
$('#settings-button').addEventListener('click', openSettings)

// iPhone/iPad in a browser tab: explain Add to Home Screen. Besides feeling like an app,
// it protects the library: Safari may wipe a site's storage after 7 days without a visit,
// but not for home-screen apps.
const IOS_TIP_KEY = 'epub-anki:ios-install-dismissed'
const iosTip = $('#ios-install')
let tipDismissed = false
try { tipDismissed = localStorage.getItem(IOS_TIP_KEY) === '1' } catch { /* storage unavailable */ }
iosTip.hidden = !isIOS() || isStandalone() || tipDismissed
$('#ios-install-close').addEventListener('click', () => {
  iosTip.hidden = true
  try { localStorage.setItem(IOS_TIP_KEY, '1') } catch { /* not persisted */ }
})

const keyBanner = $('#key-banner')
const syncKeyBanner = () => { keyBanner.hidden = settings.config() !== null }
settings.addEventListener('change', syncKeyBanner)
syncKeyBanner()

const fileInput = $<HTMLInputElement>('#file-input')
const addButton = $('#open-button')
const backButton = $('#back-button')
const tocButton = $('#toc-button')
const readingButton = $('#reading-button')
const titleEl = $('#book-title')
const libraryEl = $('#library')
const main = $('#main')

let reader: Reader | null = null

const library = initLibrary(
  (meta) => void openFromLibrary(meta),
  // Cards made before per-book lists only stored the title: link them to library books.
  (books) => cards.linkLegacy(books),
)

/** Show the library (home) screen. */
async function showLibrary() {
  reader?.destroy()
  reader = null
  document.title = 'OttoBook'
  titleEl.textContent = 'OttoBook'
  backButton.hidden = tocButton.hidden = readingButton.hidden = true
  readingUI.close()
  cardsUI.setScope(null)
  addButton.hidden = false
  await library.show()
}

function enterReader() {
  library.hide()
  backButton.hidden = tocButton.hidden = readingButton.hidden = false
  addButton.hidden = true
  // Let the phone's back gesture return to the library instead of leaving the app.
  if (!history.state?.reader) history.pushState({ reader: true }, '')
}

function showError(text: string) {
  const s = $('#library-status')
  s.textContent = text
  s.className = 'error'
  s.hidden = false
}

async function openFile(file: File | string, opts?: Parameters<typeof openBook>[1]) {
  reader?.destroy()
  reader = null
  enterReader()
  try {
    reader = await openBook(file, opts)
    cardsUI.setScope({ key: reader.bookKey, title: reader.title })
  } catch (e) {
    console.error(e)
    await closeReader()
    showError(`无法打开这本书：${e instanceof Error ? e.message : String(e)}`)
  }
}

async function openFromLibrary(meta: BookMeta) {
  let file: File
  try {
    file = await getFile(meta)
  } catch (e) {
    showError(e instanceof Error ? e.message : String(e))
    return
  }
  void markOpened(meta.id)
  await openFile(file, {
    bookId: meta.id,
    lastLocation: meta.cfi,
    onLocation: (cfi, fraction) => void saveProgress(meta.id, cfi, fraction),
  })
}

/** Leave the reader: pop our history entry if we pushed one, else go home directly. */
async function closeReader() {
  if (history.state?.reader) history.back() // → popstate → showLibrary()
  else await showLibrary()
}

window.addEventListener('popstate', () => {
  if (libraryEl.hidden) void showLibrary()
})
backButton.addEventListener('click', () => void closeReader())

// ---- adding books ----
addButton.addEventListener('click', () => fileInput.click())
$('#library-add').addEventListener('click', () => fileInput.click())
fileInput.addEventListener('change', async () => {
  const files = [...(fileInput.files ?? [])]
  fileInput.value = ''
  if (files.length) await library.addFiles(files)
})

// Desktop: drop files anywhere to add them; a single file is opened right away.
main.addEventListener('dragover', (e) => e.preventDefault())
main.addEventListener('drop', async (e) => {
  e.preventDefault()
  const files = [...(e.dataTransfer?.files ?? [])]
  if (!files.length) return
  const added = await library.addFiles(files)
  if (files.length === 1 && added[0]) await openFromLibrary(added[0])
})

// Start on the library. Dev convenience: /?book=/books/sample.epub opens a URL directly.
history.replaceState(null, '')
void (async () => {
  await showLibrary()
  const bookParam = new URLSearchParams(location.search).get('book')
  if (bookParam) await openFile(bookParam)
})()
