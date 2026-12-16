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
export type StudioImageTaskStatus =
  | 'queued'
  | 'running'
  | 'success'
  | 'partial_success'
  | 'failed'
  | 'text_review'

export type StudioImageTaskMode = 'generate' | 'edit'

export interface StudioImageAsset {
  url: string
  path: string
  b64_json: string
  revised_prompt: string
  width: number | null
  height: number | null
}

export interface StudioImageTask {
  id: string
  status: StudioImageTaskStatus
  terminal: boolean
  mode: StudioImageTaskMode
  model: string
  size: string
  quality: string
  stage_code: string
  stage_label: string
  created_at: string
  updated_at: string
  requested_count: number
  succeeded_count: number
  failed_count: number
  pending_count: number
  duration_ms: number | null
  elapsed_ms: number | null
  error_code: string
  public_error: string
  results: StudioImageAsset[]
  actions: { resume_poll: boolean }
}

export interface StudioTaskListResponse {
  items: StudioImageTask[]
  missing_ids: string[]
}

export interface StudioModelInfo {
  models: string[]
  sizes: string[]
  qualities: string[]
  max_n: number
}

export type StudioMessageStatus = 'pending' | 'running' | 'done' | 'error'

export type StudioRequestReference =
  | { kind: 'url'; url: string; name: string }
  | { kind: 'file'; fileId: string; name: string }

export interface StudioRequestSnapshot {
  prompt: string
  model: string
  size: string
  quality: string
  n: number
  reference?: StudioRequestReference
}

export interface StudioMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: number
  reference?: {
    kind: 'url' | 'file'
    name: string
    url?: string
  }
  request?: StudioRequestSnapshot
  taskId?: string
  status?: StudioMessageStatus
  error?: string
  stageLabel?: string
  results?: StudioImageAsset[]
  model?: string
  size?: string
  quality?: string
  requestedCount?: number
}

export interface StudioConversation {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messages: StudioMessage[]
}

export interface StudioComposerOptions {
  model: string
  size: string
  quality: string
  n: number
}

export interface StudioPendingReference {
  kind: 'file' | 'url'
  file?: File
  url?: string
  name: string
  previewUrl: string
}
