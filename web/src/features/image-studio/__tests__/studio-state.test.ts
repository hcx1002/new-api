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
import { describe, expect, it } from 'vitest'

import { applyStudioTaskToMessage } from '../lib/message'
import {
  parseStudioConversations,
  getStudioStorageKey,
} from '../lib/storage'
import {
  parseStudioImageTask,
  studioAssetDownloadName,
  studioAssetSrc,
} from '../lib/task'
import type { StudioImageTask, StudioMessage } from '../types'

function makeTask(overrides: Partial<StudioImageTask> = {}): StudioImageTask {
  return {
    id: 'u7-task-1',
    status: 'queued',
    terminal: false,
    mode: 'generate',
    model: 'gpt-image-2',
    size: '1024x1024',
    quality: 'auto',
    stage_code: 'queued',
    stage_label: 'Queued',
    created_at: '',
    updated_at: '',
    requested_count: 1,
    succeeded_count: 0,
    failed_count: 0,
    pending_count: 1,
    duration_ms: null,
    elapsed_ms: null,
    error_code: '',
    public_error: '',
    results: [],
    actions: { resume_poll: false },
    ...overrides,
  }
}

function makeAssistantMessage(
  overrides: Partial<StudioMessage> = {}
): StudioMessage {
  return {
    id: 'msg-1',
    role: 'assistant',
    content: '',
    createdAt: 1,
    status: 'running',
    taskId: 'u7-task-1',
    ...overrides,
  }
}

describe('parseStudioImageTask', () => {
  it('parses a valid task payload and keeps resume_poll', () => {
    const task = parseStudioImageTask({
      id: 'u7-abc',
      status: 'running',
      terminal: false,
      mode: 'generate',
      model: 'gpt-image-2',
      size: '1024x1024',
      quality: 'auto',
      stage_label: 'Waiting',
      requested_count: 2,
      results: [{ url: 'https://example.com/a.png', width: 1024 }],
      actions: { resume_poll: true },
    })
    expect(task.id).toBe('u7-abc')
    expect(task.results).toHaveLength(1)
    expect(task.results[0].url).toBe('https://example.com/a.png')
    expect(task.actions.resume_poll).toBe(true)
  })

  it('rejects payloads without an id or with an unknown status', () => {
    expect(() => parseStudioImageTask({ id: '', status: 'queued' })).toThrow()
    expect(() =>
      parseStudioImageTask({ id: 'u7-abc', status: 'mystery' })
    ).toThrow()
    expect(() => parseStudioImageTask(null)).toThrow()
  })
})

describe('applyStudioTaskToMessage', () => {
  it('keeps the stage label while a task is running', () => {
    const next = applyStudioTaskToMessage(makeAssistantMessage(), makeTask())
    expect(next.status).toBe('running')
    expect(next.stageLabel).toBe('Queued')
    expect(next.error).toBeUndefined()
  })

  it('marks successful tasks done with their results', () => {
    const task = makeTask({
      status: 'success',
      terminal: true,
      stage_label: 'Success',
      results: [
        {
          url: 'https://example.com/a.png',
          path: '',
          b64_json: '',
          revised_prompt: 'a cat',
          width: 1024,
          height: 1024,
        },
      ],
    })
    const next = applyStudioTaskToMessage(makeAssistantMessage(), task)
    expect(next.status).toBe('done')
    expect(next.results).toHaveLength(1)
    expect(next.error).toBeUndefined()
  })

  it('surfaces public_error for failed tasks', () => {
    const task = makeTask({
      status: 'failed',
      terminal: true,
      public_error: 'Upstream quota exhausted',
    })
    const next = applyStudioTaskToMessage(makeAssistantMessage(), task)
    expect(next.status).toBe('error')
    expect(next.error).toBe('Upstream quota exhausted')
  })

  it('treats text_review without images as an error', () => {
    const task = makeTask({
      status: 'text_review',
      terminal: true,
      public_error: 'Request rejected by content policy',
    })
    const next = applyStudioTaskToMessage(makeAssistantMessage(), task)
    expect(next.status).toBe('error')
    expect(next.error).toBe('Request rejected by content policy')
  })
})

describe('studio asset helpers', () => {
  it('prefers the hosted url and falls back to base64 data', () => {
    expect(
      studioAssetSrc({
        url: 'https://example.com/a.png',
        path: '',
        b64_json: 'abc',
        revised_prompt: '',
        width: null,
        height: null,
      })
    ).toBe('https://example.com/a.png')
    expect(
      studioAssetSrc({
        url: '',
        path: '',
        b64_json: 'abc',
        revised_prompt: '',
        width: null,
        height: null,
      })
    ).toBe('data:image/png;base64,abc')
  })

  it('derives a stable download filename', () => {
    expect(
      studioAssetDownloadName(
        {
          url: 'https://example.com/images/a.png?token=1',
          path: '',
          b64_json: '',
          revised_prompt: '',
          width: null,
          height: null,
        },
        0
      )
    ).toBe('a.png')
    expect(
      studioAssetDownloadName(
        {
          url: '',
          path: '',
          b64_json: 'abc',
          revised_prompt: '',
          width: null,
          height: null,
        },
        2
      )
    ).toBe('image-3.png')
  })
})

describe('parseStudioConversations', () => {
  it('recovers in-flight requests as errors and drops empty conversations', () => {
    const conversations = parseStudioConversations([
      {
        id: 'conv-1',
        title: 'A cat',
        createdAt: 1,
        updatedAt: 2,
        messages: [
          {
            id: 'u1',
            role: 'user',
            content: 'a cat',
            createdAt: 1,
          },
          {
            id: 'a1',
            role: 'assistant',
            content: '',
            createdAt: 2,
            status: 'pending',
            request: {
              prompt: 'a cat',
              model: 'gpt-image-2',
              size: 'auto',
              quality: 'auto',
              n: 1,
            },
          },
          {
            id: 'a2',
            role: 'assistant',
            content: '',
            createdAt: 3,
            status: 'running',
          },
        ],
      },
      { id: 'empty', title: 'Empty', messages: [] },
    ])
    expect(conversations).toHaveLength(1)
    expect(conversations[0].messages[1].status).toBe('error')
    // A running message without a task id can never be polled again.
    expect(conversations[0].messages[2].status).toBe('error')
    expect(conversations[0].messages[1].request?.prompt).toBe('a cat')
  })

  it('keeps task ids and drops inline base64 when a hosted url exists', () => {
    const conversations = parseStudioConversations([
      {
        id: 'conv-2',
        title: 'Dog',
        createdAt: 1,
        updatedAt: 2,
        messages: [
          {
            id: 'a1',
            role: 'assistant',
            content: '',
            createdAt: 2,
            status: 'running',
            taskId: 'u7-task-9',
            results: [
              {
                url: 'https://example.com/dog.png',
                b64_json: 'A'.repeat(2_000_000),
              },
            ],
          },
        ],
      },
    ])
    expect(conversations[0].messages[0].taskId).toBe('u7-task-9')
    expect(conversations[0].messages[0].results?.[0].url).toBe(
      'https://example.com/dog.png'
    )
    expect(conversations[0].messages[0].results?.[0].b64_json).toBe('')
  })

  it('scopes storage keys by user id', () => {
    expect(getStudioStorageKey(7)).not.toBe(getStudioStorageKey(8))
  })
})
