import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
export const configured = Boolean(url && key)

// Email links that fail come back with an error in the URL. Read it before the client below clears it.
const linkParams = new URLSearchParams(`${location.search.slice(1)}&${location.hash.slice(1)}`)
export const linkError = linkParams.get('error_code') ?? linkParams.get('error')
if (linkError) history.replaceState(null, '', location.pathname)

export const supabase = createClient(url || 'http://localhost', key || 'missing', {
  auth: { flowType: 'pkce' },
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
  id: string; username: string; display_name: string; avatar_path: string | null
  status: Status; reason: string | null; until: string | null; is_admin: boolean
}
export interface Person {
  id: string; username: string; display_name: string; avatar_path: string | null
  relation: Relation; online?: boolean
}
export interface Conversation {
  id: string; kind: 'direct' | 'group'; title: string; avatar_path: string | null; other_id: string | null
  online: boolean; is_owner: boolean; can_send: boolean; unread: number
  last_text: string | null; last_sender: string | null; last_at: string
}
export interface Message {
  id: number; sender_id: string | null; sender_name: string; sender_avatar: string | null
  body: string; image_path: string | null; created_at: string; edited_at: string | null
  deleted: boolean; removed_by_admin: boolean
}
export interface Member {
  id: string; username: string; display_name: string; avatar_path: string | null
  is_owner: boolean; last_read_at: string
}

const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
}

/** Uploads to `${folder}/<random>.<ext>` and returns the path. */
export async function uploadImage(bucket: 'avatars' | 'chat-images', folder: string, file: File) {
  const ext = IMAGE_TYPES[file.type]
  if (!ext || (bucket === 'avatars' && ext === 'gif')) throw new Error('Use a JPG, PNG or WebP image')
  const maxMb = bucket === 'avatars' ? 2 : 5
  if (file.size > maxMb * 1024 * 1024) throw new Error(`Image must be under ${maxMb} MB`)
  const path = `${folder}/${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type })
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
