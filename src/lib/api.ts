import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
export const configured = Boolean(url && key)

// Email links that fail come back with an error in the URL. Read it before the client below clears it.
const linkParams = new URLSearchParams(`${location.search.slice(1)}&${location.hash.slice(1)}`)
export const linkError = linkParams.get('error_code') ?? linkParams.get('error')
if (linkError) history.replaceState(null, '', location.pathname)

export const supabase = createClient(url || 'http://localhost', key || 'missing', {
  // Email links log people in on any device. With 'pkce' they only work in the browser that asked for them.
  auth: { flowType: 'implicit' },
})

/** Runs a database function and throws its message on failure. */
export async function call<T = void>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data as T
}

export type Status = 'active' | 'restricted' | 'suspended'
export type Relation = 'none' | 'friend' | 'incoming' | 'outgoing' | 'blocked'
export interface Account {
  id: string; username: string; display_name: string; avatar_path: string | null; about: string
  status: Status; reason: string | null; until: string | null; is_admin: boolean
}
export interface Person {
  id: string; username: string; display_name: string; avatar_path: string | null
  relation: Relation; online?: boolean
}
export interface Conversation {
  id: string; kind: 'direct' | 'group'; title: string; avatar_path: string | null; other_id: string | null
  online: boolean; is_owner: boolean; can_send: boolean; unread: number
  last_text: string | null; last_sender: string | null; last_at: string; muted: boolean; pinned: boolean
  /** Everyone else has read my last message. */
  seen: boolean
}
export interface Message {
  id: number; sender_id: string | null; sender_name: string; sender_avatar: string | null
  body: string; image_path: string | null; created_at: string; edited_at: string | null
  deleted: boolean; removed_by_admin: boolean
  /** reply_name is null when you cannot see the original, for example from before you joined. */
  reply_to: number | null; reply_name: string | null; reply_body: string | null
  reactions: { emoji: string; count: number; mine: boolean }[]
}
export interface Member {
  id: string; username: string; display_name: string; avatar_path: string | null; about: string
  is_owner: boolean; last_read_at: string
}

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']

/** Fits a photo inside `max` pixels as a JPEG. This also drops hidden data such as where it was taken. */
async function shrink(file: File, max: number): Promise<Blob> {
  const photo = await createImageBitmap(file).catch(() => { throw new Error('This photo could not be opened') })
  const scale = Math.min(1, max / Math.max(photo.width, photo.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(photo.width * scale))
  canvas.height = Math.max(1, Math.round(photo.height * scale))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff' // JPEG has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(photo, 0, 0, canvas.width, canvas.height)
  photo.close()
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85))
  if (!blob) throw new Error('This photo could not be opened')
  return blob
}

/** Uploads to `${folder}/<random>.<ext>` and returns the path. */
export async function uploadImage(bucket: 'avatars' | 'chat-images', folder: string, file: File) {
  const gif = file.type === 'image/gif' // shrinking would stop the animation
  if (!IMAGE_TYPES.includes(file.type) || (bucket === 'avatars' && gif)) throw new Error('Use a JPG, PNG or WebP image')
  if (gif && file.size > 5 * 1024 * 1024) throw new Error('GIF must be under 5 MB')
  const image = gif ? file : await shrink(file, bucket === 'avatars' ? 512 : 1600)
  const path = `${folder}/${crypto.randomUUID()}.${gif ? 'gif' : 'jpg'}`
  const { error } = await supabase.storage.from(bucket).upload(path, image, { contentType: image.type })
  if (error) throw new Error(error.message)
  return path
}

export const avatarUrl = (path: string) => supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl

const signed = new Map<string, { url: string; expires: number }>()
/** Private chat images need a short-lived link. */
export async function chatImageUrl(path: string) {
  const hit = signed.get(path)
  if (hit && hit.expires > Date.now()) return hit.url
  const { data, error } = await supabase.storage.from('chat-images').createSignedUrl(path, 3600)
  if (error) throw new Error(error.message)
  signed.set(path, { url: data.signedUrl, expires: Date.now() + 50 * 60_000 })
  return data.signedUrl
}
