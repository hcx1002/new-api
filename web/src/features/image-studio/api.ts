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
import { api } from '@/lib/api'
import { createServerError } from '@/lib/server-error-message'

import { STUDIO_DEFAULT_QUALITY, STUDIO_DEFAULT_SIZE } from './constants'
import { parseStudioImageTask, parseStudioTaskList } from './lib/task'
import type {
  StudioImageTask,
  StudioModelInfo,
  StudioTaskListResponse,
} from './types'

function unwrapStudioData<T>(payload: unknown, fallback: string): T {
  if (
    payload &&
    typeof payload === 'object' &&
    (payload as { success?: unknown }).success === true
  ) {
    return (payload as { data: T }).data
  }
  throw createServerError(payload, fallback)
}

export interface StudioCreateTaskInput {
  prompt: string
  model: string
  size: string
  quality: string
  n: number
}

export interface StudioCreateEditInput extends StudioCreateTaskInput {
  file?: File
  imageUrl?: string
}

function buildTaskFields(input: StudioCreateTaskInput) {
  const fields: Record<string, string | number> = {
    prompt: input.prompt,
    model: input.model,
    n: input.n,
    quality: input.quality || STUDIO_DEFAULT_QUALITY,
  }
  if (input.size && input.size !== STUDIO_DEFAULT_SIZE) {
    fields.size = input.size
  }
  return fields
}

export async function getStudioModels(): Promise<StudioModelInfo> {
  const res = await api.get('/api/studio/models', { skipErrorHandler: true })
  const data = unwrapStudioData<Partial<StudioModelInfo>>(
    res.data,
    'Failed to load image models'
  )
  return {
    models: Array.isArray(data.models) ? data.models : [],
    sizes: Array.isArray(data.sizes) ? data.sizes : [],
    qualities: Array.isArray(data.qualities) ? data.qualities : [],
    max_n: typeof data.max_n === 'number' ? data.max_n : 4,
  }
}

export async function createStudioImageTask(
  input: StudioCreateTaskInput
): Promise<StudioImageTask> {
  const res = await api.post(
    '/api/studio/image-tasks/generations',
    buildTaskFields(input),
    { skipErrorHandler: true }
  )
  return parseStudioImageTask(
    unwrapStudioData<unknown>(res.data, 'Image generation failed')
  )
}

export async function createStudioImageEditTask(
  input: StudioCreateEditInput
): Promise<StudioImageTask> {
  if (input.file) {
    const form = new FormData()
    const fields = buildTaskFields(input)
    Object.entries(fields).forEach(([key, value]) => {
      form.append(key, String(value))
    })
    form.append('image', input.file, input.file.name || 'image.png')
    const res = await api.post('/api/studio/image-tasks/edits', form, {
      skipErrorHandler: true,
    })
    return parseStudioImageTask(
      unwrapStudioData<unknown>(res.data, 'Image generation failed')
    )
  }
  const fields = buildTaskFields(input)
  const res = await api.post(
    '/api/studio/image-tasks/edits',
    {
      ...fields,
      ...(input.imageUrl ? { image_url: input.imageUrl } : {}),
    },
    { skipErrorHandler: true }
  )
  return parseStudioImageTask(
    unwrapStudioData<unknown>(res.data, 'Image generation failed')
  )
}

export async function listStudioImageTasks(
  ids: string[]
): Promise<StudioTaskListResponse> {
  if (ids.length === 0) return { items: [], missing_ids: [] }
  const res = await api.get('/api/studio/image-tasks', {
    params: { ids: ids.join(',') },
    skipErrorHandler: true,
  })
  return parseStudioTaskList(
    unwrapStudioData<unknown>(res.data, 'Failed to refresh image tasks')
  )
}

export async function resumeStudioImageTask(
  taskId: string,
  extraTimeoutSecs = 30
): Promise<StudioImageTask> {
  const res = await api.post(
    `/api/studio/image-tasks/${encodeURIComponent(taskId)}/resume-poll`,
    { extra_timeout_secs: extraTimeoutSecs },
    { skipErrorHandler: true }
  )
  return parseStudioImageTask(
    unwrapStudioData<unknown>(res.data, 'Failed to refresh image tasks')
  )
}
