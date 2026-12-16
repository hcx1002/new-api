/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import type {
  StudioConversation,
  StudioImageAsset,
  StudioMessage,
  StudioMessageStatus,
  StudioRequestReference,
  StudioRequestSnapshot,
} from '../types'

const STORAGE_PREFIX = 'new-api:image-studio:v1'
const MAX_STORED_CONVERSATIONS = 50
const MAX_STORED_B64_LENGTH = 1_500_000

const MESSAGE_STATUSES = new Set<StudioMessageStatus>([
  'pending',
  'running',
  'done',
  'error',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function asNullableNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  return null
}

export function getStudioStorageKey(
  userId: number | string | null | undefined
) {
  return `${STORAGE_PREFIX}:${userId ?? 'anonymous'}`
}

function sanitizeAsset(value: unknown): StudioImageAsset | null {
  if (!isRecord(value)) return null
  const url = asString(value.url)
  const rawBase64 = asString(value.b64_json)
  const b64 = !url && rawBase64.length <= MAX_STORED_B64_LENGTH ? rawBase64 : ''
  if (!url && !b64) return null
  return {
    url,
    path: asString(value.path),
    b64_json: b64,
    revised_prompt: asString(value.revised_prompt),
    width: asNullableNumber(value.width),
    height: asNullableNumber(value.height),
  }
}

function sanitizeRequestReference(
  value: unknown
): StudioRequestReference | undefined {
  if (!isRecord(value)) return undefined
  const name = asString(value.name)
  if (value.kind === 'url') {
    const url = asString(value.url)
    if (!url) return undefined
    return { kind: 'url', url, name }
  }
  if (value.kind === 'file') {
    const fileId = asString(value.fileId)
    if (!fileId) return undefined
    return { kind: 'file', fileId, name }
  }
  return undefined
}

function sanitizeRequest(value: unknown): StudioRequestSnapshot | undefined {
  if (!isRecord(value)) return undefined
  const prompt = asString(value.prompt)
  if (!prompt) return undefined
  const reference = sanitizeRequestReference(value.reference)
  return {
    prompt,
    model: asString(value.model),
    size: asString(value.size),
    quality: asString(value.quality),
    n: Math.max(1, asNumber(value.n, 1)),
    ...(reference ? { reference } : {}),
  }
}

function sanitizeMessage(value: unknown): StudioMessage | null {
  if (!isRecord(value)) return null
  const id = asString(value.id)
  const role = value.role
  if (!id || (role !== 'user' && role !== 'assistant')) return null
  const createdAt = asNumber(value.createdAt, Date.now())

  if (role === 'user') {
    const rawReference = isRecord(value.reference) ? value.reference : null
    let reference: StudioMessage['reference']
    if (
      rawReference &&
      (rawReference.kind === 'url' || rawReference.kind === 'file')
    ) {
      const url = asString(rawReference.url)
      reference = {
        kind: rawReference.kind,
        name: asString(rawReference.name),
        ...(url ? { url } : {}),
      }
    }
    return {
      id,
      role,
      content: asString(value.content),
      createdAt,
      ...(reference ? { reference } : {}),
    }
  }

  const rawStatus = asString(value.status) as StudioMessageStatus
  let status: StudioMessageStatus = MESSAGE_STATUSES.has(rawStatus)
    ? rawStatus
    : 'done'
  // A request that was still in flight when the page closed can never resolve.
  if (status === 'pending') status = 'error'
  const results = Array.isArray(value.results)
    ? value.results
        .map(sanitizeAsset)
        .filter((asset): asset is StudioImageAsset => asset !== null)
    : []
  const request = sanitizeRequest(value.request)
  const taskId = asString(value.taskId) || undefined
  if (status === 'running' && !taskId) status = 'error'
  return {
    id,
    role,
    content: asString(value.content),
    createdAt,
    status,
    ...(request ? { request } : {}),
    ...(taskId ? { taskId } : {}),
    ...(status === 'error' ? { error: asString(value.error) } : {}),
    ...(status === 'running'
      ? { stageLabel: asString(value.stageLabel) || undefined }
      : {}),
    ...(results.length > 0 ? { results } : {}),
    model: asString(value.model) || undefined,
    size: asString(value.size) || undefined,
    quality: asString(value.quality) || undefined,
    requestedCount: Math.max(1, asNumber(value.requestedCount, 1)),
  }
}

export function parseStudioConversations(raw: unknown): StudioConversation[] {
  if (!Array.isArray(raw)) return []
  const conversations: StudioConversation[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const id = asString(item.id)
    if (!id) continue
    const messages = Array.isArray(item.messages)
      ? item.messages
          .map(sanitizeMessage)
          .filter((message): message is StudioMessage => message !== null)
      : []
    if (messages.length === 0) continue
    const createdAt = asNumber(item.createdAt, Date.now())
    conversations.push({
      id,
      title: asString(item.title),
      createdAt,
      updatedAt: asNumber(item.updatedAt, createdAt),
      messages,
    })
    if (conversations.length >= MAX_STORED_CONVERSATIONS) break
  }
  return conversations
}

export function loadStudioConversations(
  userId: number | string | null | undefined
): StudioConversation[] {
  try {
    const raw = window.localStorage.getItem(getStudioStorageKey(userId))
    if (!raw) return []
    return parseStudioConversations(JSON.parse(raw) as unknown)
  } catch {
    return []
  }
}

export function saveStudioConversations(
  userId: number | string | null | undefined,
  conversations: StudioConversation[]
): void {
  try {
    window.localStorage.setItem(
      getStudioStorageKey(userId),
      JSON.stringify(conversations.slice(0, MAX_STORED_CONVERSATIONS))
    )
  } catch {
    // Storage can be full or disabled (private mode); the studio still works
    // for the current session.
  }
}
