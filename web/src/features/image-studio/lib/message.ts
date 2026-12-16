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
  StudioImageTask,
  StudioMessage,
  StudioMessageStatus,
} from '../types'

const DONE_TASK_STATUSES = new Set([
  'success',
  'partial_success',
  'text_review',
])

export function studioTaskMessageStatus(
  task: StudioImageTask
): StudioMessageStatus {
  if (!task.terminal) return 'running'
  if (!DONE_TASK_STATUSES.has(task.status)) return 'error'
  // text_review is terminal on the upstream side, but without any produced
  // image it is a failure from the user's point of view.
  if (task.status === 'text_review' && task.results.length === 0) return 'error'
  return 'done'
}

export function studioTaskErrorMessage(
  task: StudioImageTask
): string | undefined {
  if (studioTaskMessageStatus(task) !== 'error') return undefined
  return task.public_error || task.stage_label || ''
}

export function applyStudioTaskToMessage(
  message: StudioMessage,
  task: StudioImageTask
): StudioMessage {
  const status = studioTaskMessageStatus(task)
  const error = studioTaskErrorMessage(task)
  let results = message.results
  if (task.results.length > 0) {
    results = task.results
  } else if (status === 'done') {
    results = []
  }
  return {
    ...message,
    taskId: task.id,
    status,
    error: status === 'error' ? (error ?? '') : undefined,
    stageLabel:
      status === 'running' ? task.stage_label || undefined : undefined,
    results,
    model: task.model || message.model,
    size: task.size || message.size,
    quality: task.quality || message.quality,
    requestedCount: task.requested_count || message.requestedCount,
  }
}
