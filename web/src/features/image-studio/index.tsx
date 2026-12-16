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
import { PanelLeft, Plus, Sparkles, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from '@/components/ui/sheet'

import { ImageStudioComposer } from './components/image-studio-composer'
import { ImageStudioHistory } from './components/image-studio-history'
import { ImageStudioLightbox } from './components/image-studio-lightbox'
import { ImageStudioMessage } from './components/image-studio-message'
import { STUDIO_EXAMPLE_PROMPTS, STUDIO_MAX_REFERENCE_BYTES } from './constants'
import { useImageStudio } from './hooks/use-image-studio'
import { studioAssetDownloadName, studioAssetSrc } from './lib/task'
import type {
  StudioConversation,
  StudioImageAsset,
  StudioPendingReference,
} from './types'

export interface ImageStudioProps {
  userId?: number | string | null
}

export function ImageStudio(props: ImageStudioProps) {
  const { t } = useTranslation()
  const studio = useImageStudio(props.userId)
  const [prompt, setPrompt] = useState('')
  const [reference, setReference] = useState<StudioPendingReference | null>(
    null
  )
  const blobUrlRef = useRef<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [focusSignal, setFocusSignal] = useState(0)
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false)
  const [previewAsset, setPreviewAsset] = useState<StudioImageAsset | null>(
    null
  )
  const [pendingDelete, setPendingDelete] = useState<StudioConversation | null>(
    null
  )

  useEffect(() => {
    return () => {
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current)
    }
  }, [])

  const replaceReference = useCallback(
    (next: StudioPendingReference | null) => {
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current)
        blobUrlRef.current = null
      }
      if (next?.kind === 'file' && next.previewUrl) {
        blobUrlRef.current = next.previewUrl
      }
      setReference(next)
    },
    []
  )

  const handleSelectFile = useCallback(
    (file: File) => {
      if (!file.type.startsWith('image/')) {
        toast.error(t('Unsupported reference image'))
        return
      }
      if (file.size > STUDIO_MAX_REFERENCE_BYTES) {
        toast.error(t('Reference image is too large (max 20MB)'))
        return
      }
      const previewUrl = URL.createObjectURL(file)
      replaceReference({
        kind: 'file',
        file,
        name: file.name || 'image.png',
        previewUrl,
      })
    },
    [replaceReference, t]
  )

  const handleUseAsReference = useCallback(
    (asset: StudioImageAsset) => {
      const url = studioAssetSrc(asset)
      if (!url) return
      replaceReference({
        kind: 'url',
        url,
        name: studioAssetDownloadName(asset, 0),
        previewUrl: url,
      })
      setFocusSignal((value) => value + 1)
      toast.success(t('Added as reference image'))
    },
    [replaceReference, t]
  )

  const handleSubmit = useCallback(() => {
    const text = prompt.trim()
    if (!text || studio.isSubmitting) return
    const currentReference = reference
    setPrompt('')
    replaceReference(null)
    void studio.submit({
      prompt: text,
      model: studio.options.model,
      size: studio.options.size,
      quality: studio.options.quality,
      n: studio.options.n,
      reference: currentReference,
    })
  }, [prompt, reference, replaceReference, studio])

  const activeMessages = useMemo(
    () => studio.activeConversation?.messages ?? [],
    [studio.activeConversation]
  )
  const messagesSignature = activeMessages
    .map(
      (message) =>
        `${message.id}:${message.status ?? ''}:${message.results?.length ?? 0}`
    )
    .join('|')

  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' })
  }, [studio.activeConversationId, messagesSignature])

  const previewPrompt = useMemo(() => {
    for (let i = activeMessages.length - 1; i >= 0; i -= 1) {
      const message = activeMessages[i]
      if (message.role === 'user') return message.content
    }
    return undefined
  }, [activeMessages])

  return (
    <div className='flex size-full min-h-0 overflow-hidden'>
      <aside className='bg-muted/20 hidden w-64 shrink-0 border-r md:flex'>
        <ImageStudioHistory
          conversations={studio.conversations}
          activeId={studio.activeConversationId}
          onSelect={studio.selectConversation}
          onNew={studio.startNewChat}
          onDelete={(id) => {
            const target = studio.conversations.find((item) => item.id === id)
            if (target) setPendingDelete(target)
          }}
        />
      </aside>

      <Sheet open={mobileHistoryOpen} onOpenChange={setMobileHistoryOpen}>
        <SheetContent
          side='left'
          showCloseButton={false}
          className='w-72 gap-0 p-0 sm:max-w-xs'
        >
          <SheetTitle className='sr-only'>{t('History')}</SheetTitle>
          <SheetDescription className='sr-only'>
            {t('Image Studio')}
          </SheetDescription>
          <ImageStudioHistory
            conversations={studio.conversations}
            activeId={studio.activeConversationId}
            onSelect={(id) => {
              studio.selectConversation(id)
              setMobileHistoryOpen(false)
            }}
            onNew={() => {
              studio.startNewChat()
              setMobileHistoryOpen(false)
            }}
            onDelete={(id) => {
              const target = studio.conversations.find((item) => item.id === id)
              if (target) setPendingDelete(target)
              setMobileHistoryOpen(false)
            }}
            onClose={() => setMobileHistoryOpen(false)}
          />
        </SheetContent>
      </Sheet>

      <main className='flex min-w-0 flex-1 flex-col'>
        <header className='flex h-14 shrink-0 items-center justify-between gap-2 border-b px-3 sm:px-4'>
          <div className='flex min-w-0 items-center gap-2'>
            <Button
              type='button'
              variant='ghost'
              size='icon-sm'
              className='md:hidden'
              aria-label={t('History')}
              title={t('History')}
              onClick={() => setMobileHistoryOpen(true)}
            >
              <PanelLeft />
            </Button>
            <h1 className='truncate text-sm font-semibold'>
              {studio.activeConversation?.title || t('New Chat')}
            </h1>
          </div>
          <div className='flex items-center gap-1.5'>
            <span className='text-muted-foreground mr-1 hidden text-xs lg:inline'>
              {t('All users can use this feature for free.')}
            </span>
            <Button
              type='button'
              size='sm'
              variant='outline'
              onClick={studio.startNewChat}
            >
              <Plus />
              <span className='hidden sm:inline'>{t('New Chat')}</span>
            </Button>
            {studio.activeConversation ? (
              <Button
                type='button'
                size='sm'
                variant='ghost'
                title={t('Clear conversation')}
                onClick={() => setPendingDelete(studio.activeConversation)}
              >
                <Trash2 />
                <span className='hidden sm:inline'>
                  {t('Clear conversation')}
                </span>
              </Button>
            ) : null}
          </div>
        </header>

        <div ref={scrollRef} className='min-h-0 flex-1 overflow-y-auto'>
          {activeMessages.length === 0 ? (
            <div className='mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center px-4 py-10 text-center'>
              <div className='bg-primary/10 text-primary mb-4 flex size-14 items-center justify-center rounded-2xl'>
                <Sparkles className='size-7' />
              </div>
              <h2 className='text-xl font-semibold'>{t('Image Studio')}</h2>
              <p className='text-muted-foreground mt-2 max-w-md text-sm'>
                {t(
                  'Describe what you want to see, and the image will appear here.'
                )}
              </p>
              <div className='mt-6 w-full max-w-xl'>
                <p className='text-muted-foreground mb-2 text-xs font-medium'>
                  {t('Try these examples')}
                </p>
                <div className='flex flex-col gap-2'>
                  {STUDIO_EXAMPLE_PROMPTS.map((example) => (
                    <button
                      key={example}
                      type='button'
                      className='hover:bg-muted/60 rounded-xl border px-3 py-2.5 text-left text-sm transition-colors'
                      onClick={() => {
                        setPrompt(t(example))
                        setFocusSignal((value) => value + 1)
                      }}
                    >
                      {t(example)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className='mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6'>
              {activeMessages.map((message) => (
                <ImageStudioMessage
                  key={message.id}
                  message={message}
                  onRetry={(messageId) => {
                    if (studio.activeConversationId) {
                      void studio.retryMessage(
                        studio.activeConversationId,
                        messageId
                      )
                    }
                  }}
                  onPreview={setPreviewAsset}
                  onUseAsReference={handleUseAsReference}
                />
              ))}
            </div>
          )}
        </div>

        <ImageStudioComposer
          prompt={prompt}
          onPromptChange={setPrompt}
          options={studio.options}
          onOptionsChange={studio.updateOptions}
          models={studio.models}
          maxImages={studio.maxImages}
          reference={reference}
          onSelectFile={handleSelectFile}
          onClearReference={() => replaceReference(null)}
          onSubmit={handleSubmit}
          isSubmitting={studio.isSubmitting}
          focusSignal={focusSignal}
        />
      </main>

      <ImageStudioLightbox
        asset={previewAsset}
        prompt={previewPrompt}
        onOpenChange={(open) => {
          if (!open) setPreviewAsset(null)
        }}
        onUseAsReference={handleUseAsReference}
      />

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null)
        }}
        title={t('Delete conversation')}
        desc={t('Delete this conversation? This action cannot be undone.')}
        confirmText={t('Delete')}
        destructive
        handleConfirm={() => {
          if (pendingDelete) studio.deleteConversation(pendingDelete.id)
          setPendingDelete(null)
        }}
      />
    </div>
  )
}
