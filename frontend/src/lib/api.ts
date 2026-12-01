export interface ClipResult {
  file: string
  start: number
  end: number
  score: number
  url: string
  text: string
  srt_file: string | null
  srt_url: string | null
  index: number
  editable: boolean
}

export interface JobLogEntry {
  stage: string
  message: string
  ts: number
}

export interface Job {
  job_id: string
  source: string
  state: 'running' | 'done' | 'error' | 'cancelled'
  stage: string
  progress: number
  log: JobLogEntry[]
  clips: ClipResult[]
  error: string | null
  title: string | null
  duration: number | null
  created_at: number
}

export type WatermarkPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center'
export type SubtitlePosition = 'top' | 'middle' | 'bottom'

export interface WatermarkParams {
  type: 'none' | 'text' | 'image'
  text: string
  color: string
  position: WatermarkPosition
  opacity: number
  scale: number
  image: File | null
}

export interface SubtitleStyleParams {
  font: string
  size: number
  color: string
  outlineColor: string
  position: SubtitlePosition
  bold: boolean
  box: boolean
  boxColor: string
  /** Posisi bebas (0..1 dari lebar/tinggi bingkai, titik tengah teks); null = pakai `position`. */
  posX?: number | null
  posY?: number | null
}

export interface SubtitlePreset {
  id: string
  label: string
  style: {
    font: string
    size: number
    color: string
    outline_color: string
    position: SubtitlePosition
    bold: boolean
    box: boolean
    box_color: string
  }
}

export interface HookParams {
  enabled: boolean
  duration: number
}

export interface CreateJobParams {
  source?: string
  file?: File
  count: number
  noCaptions: boolean
  watermark: WatermarkParams
  subtitleStyle: SubtitleStyleParams
  hook: HookParams
}

export async function createJob(params: CreateJobParams): Promise<{ job_id: string } | { error: string }> {
  const fd = new FormData()
  fd.append('source', params.source?.trim() ?? '')
  fd.append('count', String(params.count))
  fd.append('no_captions', String(params.noCaptions))
  if (params.file) fd.append('file', params.file)

  const w = params.watermark
  fd.append('watermark_type', w.type)
  fd.append('watermark_text', w.text)
  fd.append('watermark_color', w.color)
  fd.append('watermark_position', w.position)
  fd.append('watermark_opacity', String(w.opacity))
  fd.append('watermark_scale', String(w.scale))
  if (w.type === 'image' && w.image) fd.append('watermark_image', w.image)

  const s = params.subtitleStyle
  fd.append('subtitle_font', s.font)
  fd.append('subtitle_size', String(s.size))
  fd.append('subtitle_color', s.color)
  fd.append('subtitle_outline_color', s.outlineColor)
  fd.append('subtitle_position', s.position)
  fd.append('subtitle_bold', String(s.bold))
  fd.append('subtitle_box', String(s.box))
  fd.append('subtitle_box_color', String(s.boxColor))

  fd.append('hook_enabled', String(params.hook.enabled))
  fd.append('hook_duration', String(params.hook.duration))

  const r = await fetch('/api/jobs', { method: 'POST', body: fd })
  return r.json()
}

export async function getJob(jobId: string): Promise<Job | { error: string }> {
  const r = await fetch(`/api/jobs/${jobId}`)
  return r.json()
}

export async function getSubtitlePresets(): Promise<SubtitlePreset[]> {
  const r = await fetch('/api/subtitle-presets')
  if (!r.ok) return []
  return r.json()
}

export async function listJobs(): Promise<Job[]> {
  const r = await fetch('/api/jobs')
  if (!r.ok) return []
  return r.json()
}

export async function cancelJob(jobId: string): Promise<boolean> {
  const r = await fetch(`/api/jobs/${jobId}/cancel`, { method: 'POST' })
  return r.ok
}

export async function deleteJob(jobId: string): Promise<boolean> {
  const r = await fetch(`/api/jobs/${jobId}`, { method: 'DELETE' })
  return r.ok
}

export async function clearFinished(): Promise<number> {
  const r = await fetch('/api/jobs', { method: 'DELETE' })
  if (!r.ok) return 0
  const data = await r.json()
  return data.removed ?? 0
}

export interface EditClipParams {
  captions: boolean
  subtitleStyle: SubtitleStyleParams
  music: File | null
  removeMusic: boolean
  musicVolume: number
  voiceVolume: number
  musicFade: number
  musicOffset: number
  trimStart: number
  trimEnd: number
  hookEnabled: boolean
  hookDuration: number
}

export interface CaptionLine {
  start: number
  end: number
  text: string
}

export interface EditState {
  state: {
    captions: boolean
    subtitle_style: {
      font: string
      size: number
      color: string
      outline_color: string
      position: SubtitlePosition
      bold: boolean
      box: boolean
      box_color: string
      pos_x: number | null
      pos_y: number | null
    }
    trim_start: number
    trim_end: number
    hook_enabled: boolean
    hook_duration: number
    music_name: string | null
    music_volume: number
    voice_volume: number
    music_fade: number
    music_offset: number
  }
  editable: boolean
  orig_duration: number
  lines: CaptionLine[]
  has_music: boolean
}

export async function getEditState(jobId: string, index: number): Promise<EditState | { error: string }> {
  const r = await fetch(`/api/jobs/${jobId}/clips/${index}/edit-state`)
  return r.json()
}

export const clipPreviewUrl = (jobId: string, index: number) => `/api/jobs/${jobId}/clips/${index}/preview`
export const clipMusicUrl = (jobId: string, index: number) => `/api/jobs/${jobId}/clips/${index}/music`

export async function editClip(
  jobId: string,
  index: number,
  p: EditClipParams,
): Promise<ClipResult | { error: string }> {
  const fd = new FormData()
  fd.append('captions', String(p.captions))
  const s = p.subtitleStyle
  fd.append('subtitle_font', s.font)
  fd.append('subtitle_size', String(s.size))
  fd.append('subtitle_color', s.color)
  fd.append('subtitle_outline_color', s.outlineColor)
  fd.append('subtitle_position', s.position)
  fd.append('subtitle_bold', String(s.bold))
  fd.append('subtitle_box', String(s.box))
  fd.append('subtitle_box_color', s.boxColor)
  if (s.posX != null && s.posY != null) {
    fd.append('subtitle_x', String(s.posX))
    fd.append('subtitle_y', String(s.posY))
  }
  fd.append('trim_start', String(p.trimStart))
  fd.append('trim_end', String(p.trimEnd))
  fd.append('hook_enabled', String(p.hookEnabled))
  fd.append('hook_duration', String(p.hookDuration))
  if (p.music) fd.append('music', p.music)
  fd.append('remove_music', String(p.removeMusic))
  fd.append('music_volume', String(p.musicVolume))
  fd.append('voice_volume', String(p.voiceVolume))
  fd.append('music_fade', String(p.musicFade))
  fd.append('music_offset', String(p.musicOffset))
  const r = await fetch(`/api/jobs/${jobId}/clips/${index}/edit`, { method: 'POST', body: fd })
  return r.json()
}
