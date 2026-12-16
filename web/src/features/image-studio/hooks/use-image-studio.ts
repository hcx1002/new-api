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
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { getServerErrorMessage } from '@/lib/server-error-message'

import {
  createStudioImageEditTask,
  createStudioImageTask,
  getStudioModels,
  listStudioImageTasks,
  resumeStudioImageTask,
} from '../api'
import {
  DEFAULT_STUDIO_MODELS,
  STUDIO_DEFAULT_MODEL,
  STUDIO_DEFAULT_QUALITY,
  STUDIO_DEFAULT_SIZE,
  STUDIO_MAX_IMAGES,
  STUDIO_POLL_INTERVAL_MS,
} from '../constants'
import { createStudioId } from '../lib/id'
import { applyStudioTaskToMessage } from '../lib/message'
import {
  loadStudioConversations,
  saveStudioConversations,
} from '../lib/storage'
import type {
  StudioComposerOptions,
  StudioConversation,
  StudioImageTask,
  StudioMessage,
  StudioPendingReference,
  StudioRequestSnapshot,
} from '../types'

export interface StudioSubmitInput {
  prompt: string
  model: string
  size: string
  quality: string
  n: number
  reference?: StudioPendingReference | null
}

function buildRequestReference(
  reference: StudioPendingReference | null | undefined,
  files: Map<string, File>
): StudioRequestSnapshot['reference'] {
  if (!reference) return undefined
  if (reference.kind === 'file' && reference.file) {
    const fileId = createStudioId('file')
    files.set(fileId, reference.file)
    return { kind: 'file', fileId, name: reference.name }
  }
  if (reference.kind === 'url' && reference.url) {
    return { kind: 'url', url: reference.url, name: reference.name }
  }
  return undefined
}

export function useImageStudio(userId: number | string | null | undefined) {
  const { t } = useTranslation()
  const [conversations, setConversations] = useState<StudioConversation[]>(() =>
    loadStudioConversations(userId)
  )
  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(() => loadStudioConversations(userId)[0]?.id ?? null)
  const [models, setModels] = useState<string[]>(DEFAULT_STUDIO_MODELS)
  const [maxImages, setMaxImages] = useState(STUDIO_MAX_IMAGES)
  const [options, setOptions] = useState<StudioComposerOptions>({
    model: STUDIO_DEFAULT_MODEL,
    size: STUDIO_DEFAULT_SIZE,
    quality: STUDIO_DEFAULT_QUALITY,
    n: 1,
  })
  const [isSubmitting, setIsSubmitting] = useState(false)
  const isSubmittingRef = useRef(false)
  const filesRef = useRef<Map<string, File>>(new Map())
  const resumeAttemptedRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    saveStudioConversations(userId, conversations)
  }, [userId, conversations])

  useEffect(() => {
    let cancelled = false
    getStudioModels()
      .then((info) => {
        if (cancelled) return
        const nextModels =
          info.models.length > 0 ? info.models : DEFAULT_STUDIO_MODELS
        setModels(nextModels)
        setMaxImages(Math.min(STUDIO_MAX_IMAGES, Math.max(1, info.max_n)))
        setOptions((prev) => ({
          ...prev,
          model: nextModels.includes(prev.model) ? prev.model : nextModels[0],
          n: Math.min(
            prev.n,
            Math.min(STUDIO_MAX_IMAGES, Math.max(1, info.max_n))
          ),
        }))
      })
      .catch((error: unknown) => {
        if (cancelled) return
        toast.error(getServerErrorMessage(error, 'Failed to load image models'))
      })
    return () => {
      cancelled = true
    }
  }, [])

  const activeConversation = useMemo(
    () =>
      conversations.find(
        (conversation) => conversation.id === activeConversationId
      ) ?? null,
    [activeConversationId, conversations]
  )

  const applyTask = useCallback((task: StudioImageTask) => {
    setConversations((prev) =>
      prev.map((conversation) => {
        const hasTask = conversation.messages.some(
          (message) =>
            message.role === 'assistant' && message.taskId === task.id
        )
        if (!hasTask) return conversation
        return {
          ...conversation,
          messages: conversation.messages.map((message) =>
            message.role === 'assistant' && message.taskId === task.id
              ? applyStudioTaskToMessage(message, task)
              : message
          ),
        }
      })
    )
  }, [])

  const pendingKey = useMemo(() => {
    const ids = new Set<string>()
    conversations.forEach((conversation) => {
      conversation.messages.forEach((message) => {
        if (
          message.role === 'assistant' &&
          message.taskId &&
          message.status === 'running'
        ) {
          ids.add(message.taskId)
        }
      })
    })
    return [...ids].sort().join(',')
  }, [conversations])

  useEffect(() => {
    if (!pendingKey) return
    const ids = pendingKey.split(',')
    let cancelled = false
    let inFlight = false

    const resumeTask = async (taskId: string) => {
      try {
        const next = await resumeStudioImageTask(taskId)
        if (!cancelled) applyTask(next)
      } catch {
        // The next regular poll retries; resume_poll stays true.
      }
    }

    const poll = async () => {
      if (inFlight) return
      inFlight = true
      try {
        const result = await listStudioImageTasks(ids)
        if (cancelled) return
        result.items.forEach((task) => {
          applyTask(task)
          if (
            !task.terminal &&
            task.actions.resume_poll &&
            !resumeAttemptedRef.current.has(task.id)
          ) {
            resumeAttemptedRef.current.add(task.id)
            void resumeTask(task.id)
          }
        })
        if (result.missing_ids.length > 0) {
          const missing = new Set(result.missing_ids)
          setConversations((prev) =>
            prev.map((conversation) => {
              let changed = false
              const messages = conversation.messages.map((message) => {
                if (
                  message.role === 'assistant' &&
                  message.taskId &&
                  missing.has(message.taskId) &&
                  message.status === 'running'
                ) {
                  changed = true
                  return {
                    ...message,
                    status: 'error' as const,
                    error: 'Image task not found or expired',
                  }
                }
                return message
              })
              return changed ? { ...conversation, messages } : conversation
            })
          )
        }
      } catch {
        // Transient polling failures are retried on the next tick.
      } finally {
        inFlight = false
      }
    }

    void poll()
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') void poll()
    }, STUDIO_POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [applyTask, pendingKey])

  const submit = useCallback(
    async (input: StudioSubmitInput): Promise<boolean> => {
      const prompt = input.prompt.trim()
      if (!prompt || isSubmittingRef.current) return false
      isSubmittingRef.current = true
      setIsSubmitting(true)

      const now = Date.now()
      const userMessageId = createStudioId('msg')
      const assistantMessageId = createStudioId('msg')
      const existing = activeConversationId
        ? conversations.find((item) => item.id === activeConversationId)
        : undefined
      const conversationId = existing?.id ?? createStudioId('conv')
      const reference = input.reference
      const snapshotReference = buildRequestReference(
        reference,
        filesRef.current
      )
      const snapshot: StudioRequestSnapshot = {
        prompt,
        model: input.model,
        size: input.size,
        quality: input.quality,
        n: input.n,
        ...(snapshotReference ? { reference: snapshotReference } : {}),
      }
      const userMessage: StudioMessage = {
        id: userMessageId,
        role: 'user',
        content: prompt,
        createdAt: now,
        ...(reference
          ? {
              reference: {
                kind: reference.kind,
                name: reference.name,
                ...(reference.kind === 'url' && reference.url
                  ? { url: reference.url }
                  : {}),
              },
            }
          : {}),
      }
      const assistantMessage: StudioMessage = {
        id: assistantMessageId,
        role: 'assistant',
        content: '',
        createdAt: now + 1,
        request: snapshot,
        status: 'pending',
        model: input.model,
        size: input.size,
        quality: input.quality,
        requestedCount: input.n,
      }

      setConversations((prev) => {
        const index = prev.findIndex((item) => item.id === conversationId)
        if (index === -1) {
          const conversation: StudioConversation = {
            id: conversationId,
            title: prompt.slice(0, 40),
            createdAt: now,
            updatedAt: now,
            messages: [userMessage, assistantMessage],
          }
          return [conversation, ...prev].slice(0, 50)
        }
        const target = prev[index]
        const updated: StudioConversation = {
          ...target,
          title:
            target.messages.length === 0 ? prompt.slice(0, 40) : target.title,
          updatedAt: now,
          messages: [...target.messages, userMessage, assistantMessage],
        }
        return [updated, ...prev.filter((item) => item.id !== conversationId)]
      })
      setActiveConversationId(conversationId)

      try {
        let task: StudioImageTask
        if (reference?.kind === 'file' && reference.file) {
          task = await createStudioImageEditTask({
            prompt,
            model: input.model,
            size: input.size,
            quality: input.quality,
            n: input.n,
            file: reference.file,
          })
        } else if (reference?.kind === 'url' && reference.url) {
          task = await createStudioImageEditTask({
            prompt,
            model: input.model,
            size: input.size,
            quality: input.quality,
            n: input.n,
            imageUrl: reference.url,
          })
        } else {
          task = await createStudioImageTask({
            prompt,
            model: input.model,
            size: input.size,
            quality: input.quality,
            n: input.n,
          })
        }
        setConversations((prev) =>
          prev.map((conversation) =>
            conversation.id !== conversationId
              ? conversation
              : {
                  ...conversation,
                  messages: conversation.messages.map((message) =>
                    message.id === assistantMessageId
                      ? applyStudioTaskToMessage(
                          { ...message, taskId: task.id },
                          task
                        )
                      : message
                  ),
                }
          )
        )
        return true
      } catch (error: unknown) {
        const message = getServerErrorMessage(error, 'Image generation failed')
        setConversations((prev) =>
          prev.map((conversation) =>
            conversation.id !== conversationId
              ? conversation
              : {
                  ...conversation,
                  messages: conversation.messages.map((item) =>
                    item.id === assistantMessageId
                      ? { ...item, status: 'error' as const, error: message }
                      : item
                  ),
                }
          )
        )
        return false
      } finally {
        isSubmittingRef.current = false
        setIsSubmitting(false)
      }
    },
    [activeConversationId, conversations]
  )

  const retryMessage = useCallback(
    async (conversationId: string, messageId: string) => {
      if (isSubmittingRef.current) return
      const conversation = conversations.find(
        (item) => item.id === conversationId
      )
      const message = conversation?.messages.find(
        (item) => item.id === messageId
      )
      const request = message?.request
      if (!conversation || !message || !request) return

      let reference: StudioPendingReference | null = null
      if (request.reference?.kind === 'url') {
        reference = {
          kind: 'url',
          url: request.reference.url,
          name: request.reference.name,
          previewUrl: request.reference.url,
        }
      } else if (request.reference?.kind === 'file') {
        const file = filesRef.current.get(request.reference.fileId)
        if (!file) {
          toast.error(t('Reference image expired, please upload it again'))
          return
        }
        reference = {
          kind: 'file',
          file,
          name: request.reference.name,
          previewUrl: '',
        }
      }

      isSubmittingRef.current = true
      setIsSubmitting(true)
      setConversations((prev) =>
        prev.map((item) =>
          item.id !== conversationId
            ? item
            : {
                ...item,
                messages: item.messages.map((entry) =>
                  entry.id === messageId
                    ? {
                        ...entry,
                        status: 'pending' as const,
                        taskId: undefined,
                        error: undefined,
                        stageLabel: undefined,
                        results: undefined,
                      }
                    : entry
                ),
              }
        )
      )

      try {
        let task: StudioImageTask
        if (reference?.kind === 'file' && reference.file) {
          task = await createStudioImageEditTask({
            prompt: request.prompt,
            model: request.model,
            size: request.size,
            quality: request.quality,
            n: request.n,
            file: reference.file,
          })
        } else if (reference?.kind === 'url' && reference.url) {
          task = await createStudioImageEditTask({
            prompt: request.prompt,
            model: request.model,
            size: request.size,
            quality: request.quality,
            n: request.n,
            imageUrl: reference.url,
          })
        } else {
          task = await createStudioImageTask({
            prompt: request.prompt,
            model: request.model,
            size: request.size,
            quality: request.quality,
            n: request.n,
          })
        }
        setConversations((prev) =>
          prev.map((item) =>
            item.id !== conversationId
              ? item
              : {
                  ...item,
                  messages: item.messages.map((entry) =>
                    entry.id === messageId
                      ? applyStudioTaskToMessage(
                          { ...entry, taskId: task.id },
                          task
                        )
                      : entry
                  ),
                }
          )
        )
      } catch (error: unknown) {
        const errorMessage = getServerErrorMessage(
          error,
          'Image generation failed'
        )
        setConversations((prev) =>
          prev.map((item) =>
            item.id !== conversationId
              ? item
              : {
                  ...item,
                  messages: item.messages.map((entry) =>
                    entry.id === messageId
                      ? {
                          ...entry,
                          status: 'error' as const,
                          error: errorMessage,
                        }
                      : entry
                  ),
                }
          )
        )
      } finally {
        isSubmittingRef.current = false
        setIsSubmitting(false)
      }
    },
    [conversations, t]
  )

  const startNewChat = useCallback(() => {
    setActiveConversationId(null)
  }, [])

  const selectConversation = useCallback((id: string) => {
    setActiveConversationId(id)
  }, [])

  const deleteConversation = useCallback(
    (id: string) => {
      const next = conversations.filter((item) => item.id !== id)
      setConversations(next)
      setActiveConversationId((current) =>
        current === id ? (next[0]?.id ?? null) : current
      )
    },
    [conversations]
  )

  const updateOptions = useCallback((patch: Partial<StudioComposerOptions>) => {
    setOptions((prev) => ({ ...prev, ...patch }))
  }, [])

  return {
    conversations,
    activeConversation,
    activeConversationId,
    models,
    maxImages,
    options,
    updateOptions,
    isSubmitting,
    submit,
    retryMessage,
    startNewChat,
    selectConversation,
    deleteConversation,
  }
}
