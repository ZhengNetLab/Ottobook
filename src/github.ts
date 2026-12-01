// Card audio hosting: MP3s are committed to a public GitHub repository of the user's (with
// their own fine-grained token) and served by its GitHub Pages site, so exported Anki cards
// can link to them. Plain text import can't carry media files, and AnkiDroid doesn't play
// <audio> elements reliably, so cards get a small script button that plays the URL.

const API = 'https://api.github.com'
/** Folder in the repository for audio files. */
const DIR = 'a'

export interface GithubConfig {
  token: string
  /** "owner/name" */
  repo: string
}

/** Accepts "owner/name" or a github.com URL; returns "owner/name" or null. */
export function parseRepo(input: string): string | null {
  const m = /^(?:https?:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(input.trim())
  return m ? `${m[1]}/${m[2]}` : null
}

/** Public URL of an audio file on the repository's GitHub Pages site. */
export function audioUrl(repo: string, file: string): string {
  const [owner, name] = repo.split('/')
  const host = `${owner.toLowerCase()}.github.io`
  // A repository named <owner>.github.io is served at the site root.
  const base = name.toLowerCase() === host ? `https://${host}/` : `https://${host}/${name}/`
  return `${base}${DIR}/${file}`
}

const headers = (token: string) => ({
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
})

function apiError(status: number, what: string): Error {
  if (status === 401) return new Error('GitHub token 无效或已过期')
  if (status === 403) return new Error('GitHub token 没有这个仓库的写入权限（需要 Contents: Read and write）')
  if (status === 404) return new Error('找不到 GitHub 仓库（仓库名不对，或 token 没有授权这个仓库）')
  return new Error(`GitHub ${what}出错（${status}）`)
}

/** Check that the token can write to the repository. */
export async function checkRepo(cfg: GithubConfig): Promise<void> {
  let res: Response
  try {
    res = await fetch(`${API}/repos/${cfg.repo}`, { headers: headers(cfg.token) })
  } catch {
    throw new Error('连不上 GitHub')
  }
  if (!res.ok) throw apiError(res.status, '检查仓库')
  const info = await res.json() as { private?: boolean; permissions?: { push?: boolean } }
  if (info.permissions && !info.permissions.push) throw apiError(403, '')
  if (info.private) throw new Error('仓库是私有的：Anki 打不开私有仓库的链接，请改成公开仓库')
}

function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

// Each upload is a commit to the default branch; parallel commits race for the branch head
// (409), so uploads run one at a time.
let queue: Promise<unknown> = Promise.resolve()

/** Commit an audio file unless it's already there. */
export function uploadAudio(cfg: GithubConfig, file: string, bytes: Uint8Array): Promise<void> {
  const run = queue.then(() => upload(cfg, file, bytes))
  queue = run.catch(() => {})
  return run
}

async function upload(cfg: GithubConfig, file: string, bytes: Uint8Array, attempt = 0): Promise<void> {
  const url = `${API}/repos/${cfg.repo}/contents/${DIR}/${file}`
  const request = (init?: RequestInit) =>
    fetch(url, { ...init, headers: headers(cfg.token), cache: 'no-store' }).catch(() => {
      throw new Error('连不上 GitHub')
    })
  let res = await request()
  if (res.ok) return // same name = same text, model and voice: already uploaded
  if (res.status !== 404) throw apiError(res.status, '上传')
  res = await request({ method: 'PUT', body: JSON.stringify({ message: `Add ${file}`, content: toBase64(bytes) }) })
  if (res.ok) return
  // 409/422: another commit moved the branch, or the file appeared meanwhile — check again.
  if ((res.status === 409 || res.status === 422) && attempt < 2) return upload(cfg, file, bytes, attempt + 1)
  throw apiError(res.status, '上传')
}
