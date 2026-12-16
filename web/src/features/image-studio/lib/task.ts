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
  StudioImageAsset,
  StudioImageTask,
  StudioImageTaskStatus,
  StudioTaskListResponse,
} from '../types'

const TASK_STATUSES = new Set<StudioImageTaskStatus>([
  'queued',
  'running',
  'success',
  'partial_success',
  'failed',
  'text_review',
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

function parseAsset(value: unknown): StudioImageAsset {
  const raw = isRecord(value) ? value : {}
  return {
    url: asString(raw.url),
    path: asString(raw.path),
    b64_json: asString(raw.b64_json),
    revised_prompt: asString(raw.revised_prompt),
    width: asNullableNumber(raw.width),
    height: asNullableNumber(raw.height),
  }
}

export function parseStudioImageTask(value: unknown): StudioImageTask {
  if (!isRecord(value)) {
    throw new Error('Invalid image task response')
  }
  const id = asString(value.id)
  const status = asString(value.status) as StudioImageTaskStatus
  if (!id || !TASK_STATUSES.has(status)) {
    throw new Error('Invalid image task response')
  }
  const actions = isRecord(value.actions) ? value.actions : {}
  const results = Array.isArray(value.results)
    ? value.results.map(parseAsset)
    : []
  return {
    id,
    status,
    terminal: value.terminal === true,
    mode: value.mode === 'edit' ? 'edit' : 'generate',
    model: asString(value.model),
    size: asString(value.size),
    quality: asString(value.quality),
    stage_code: asString(value.stage_code),
    stage_label: asString(value.stage_label),
    created_at: asString(value.created_at),
    updated_at: asString(value.updated_at),
    requested_count: asNumber(value.requested_count, 1),
    succeeded_count: asNumber(value.succeeded_count),
    failed_count: asNumber(value.failed_count),
    pending_count: asNumber(value.pending_count),
    duration_ms: asNullableNumber(value.duration_ms),
    elapsed_ms: asNullableNumber(value.elapsed_ms),
    error_code: asString(value.error_code),
    public_error: asString(value.public_error),
    results,
    actions: { resume_poll: actions.resume_poll === true },
  }
}

export function parseStudioTaskList(value: unknown): StudioTaskListResponse {
  const raw = isRecord(value) ? value : {}
  const items = Array.isArray(raw.items)
    ? raw.items.map(parseStudioImageTask)
    : []
  const missingIds = Array.isArray(raw.missing_ids)
    ? raw.missing_ids.filter((id): id is string => typeof id === 'string')
    : []
  return { items, missing_ids: missingIds }
}

export function studioAssetSrc(asset: StudioImageAsset): string {
  if (asset.url) return asset.url
  if (asset.b64_json) return `data:image/png;base64,${asset.b64_json}`
  return ''
}

export function studioAssetDownloadName(
  asset: StudioImageAsset,
  index: number
): string {
  const source = asset.url || asset.path
  const cleanPath = source.split('?')[0].split('#')[0]
  const lastSegment = cleanPath.split('/').pop() || ''
  if (lastSegment.includes('.')) return lastSegment
  return `image-${index + 1}.png`
}
