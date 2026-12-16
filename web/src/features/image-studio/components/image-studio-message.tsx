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
import {
  CircleAlert,
  Download,
  Image as ImageIcon,
  ImagePlus,
  RotateCcw,
  Sparkles,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'

import { studioAssetDownloadName, studioAssetSrc } from '../lib/task'
import type { StudioImageAsset, StudioMessage } from '../types'

interface ImageStudioMessageProps {
  message: StudioMessage
  onRetry: (messageId: string) => void
  onPreview: (asset: StudioImageAsset) => void
  onUseAsReference: (asset: StudioImageAsset) => void
}

export function ImageStudioMessage(props: ImageStudioMessageProps) {
  const { t } = useTranslation()
  const message = props.message

  if (message.role === 'user') {
    return (
      <div className='flex justify-end'>
        <div className='bg-primary text-primary-foreground max-w-[85%] rounded-2xl px-4 py-2.5 text-sm shadow-sm'>
          {message.reference ? (
            <div className='mb-2 flex items-center gap-2 rounded-lg bg-black/10 p-1.5'>
              {message.reference.kind === 'url' && message.reference.url ? (
                <img
                  src={message.reference.url}
                  alt={message.reference.name}
                  className='size-10 shrink-0 rounded-md object-cover'
                />
              ) : (
                <div className='flex size-10 shrink-0 items-center justify-center rounded-md bg-black/10'>
                  <ImageIcon className='size-4' />
                </div>
              )}
              <span className='max-w-[200px] truncate text-xs opacity-90'>
                {message.reference.name}
              </span>
            </div>
          ) : null}
          <div className='break-words whitespace-pre-wrap'>
            {message.content}
          </div>
        </div>
      </div>
    )
  }

  const results = message.results ?? []
  const isRunning = message.status === 'pending' || message.status === 'running'
  const isError = message.status === 'error'
  const isDone = message.status === 'done'

  return (
    <div className='flex gap-3'>
      <div className='bg-muted mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full'>
        <Sparkles className='text-muted-foreground size-4' />
      </div>
      <div className='min-w-0 flex-1'>
        {isRunning ? (
          <div className='bg-muted/40 text-muted-foreground inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm'>
            <Spinner />
            <span>{message.stageLabel || t('Generating...')}</span>
          </div>
        ) : null}

        {isError ? (
          <div className='border-destructive/30 bg-destructive/5 max-w-xl rounded-xl border p-3 text-sm'>
            <div className='text-destructive flex items-start gap-2'>
              <CircleAlert className='mt-0.5 size-4 shrink-0' />
              <div className='min-w-0 flex-1 break-words'>
                {t(message.error || 'Image generation failed')}
              </div>
            </div>
            {message.request ? (
              <div className='mt-2.5'>
                <Button
                  type='button'
                  size='sm'
                  variant='outline'
                  onClick={() => props.onRetry(message.id)}
                >
                  <RotateCcw />
                  <span>{t('Retry')}</span>
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        {isDone && results.length > 0 ? (
          <>
            <div
              className={
                results.length === 1
                  ? 'grid max-w-md grid-cols-1 gap-3'
                  : 'grid max-w-2xl grid-cols-2 gap-3'
              }
            >
              {results.map((asset, index) => {
                const src = studioAssetSrc(asset)
                if (!src) return null
                return (
                  <div
                    key={
                      asset.url ||
                      asset.path ||
                      `${message.id}-${asset.revised_prompt || 'image'}`
                    }
                    className='bg-muted/30 overflow-hidden rounded-xl border'
                  >
                    <button
                      type='button'
                      className='block w-full cursor-zoom-in'
                      aria-label={t('Preview')}
                      onClick={() => props.onPreview(asset)}
                    >
                      <img
                        src={src}
                        alt={
                          asset.revised_prompt ||
                          message.request?.prompt ||
                          t('Image Studio')
                        }
                        loading='lazy'
                        className='max-h-[420px] w-full bg-black/5 object-contain'
                      />
                    </button>
                    <div className='flex items-center justify-between gap-2 px-2 py-1.5'>
                      <Button
                        type='button'
                        variant='ghost'
                        size='sm'
                        render={
                          <a
                            href={src}
                            download={studioAssetDownloadName(asset, index)}
                            target='_blank'
                            rel='noreferrer'
                          />
                        }
                      >
                        <Download />
                        <span>{t('Download')}</span>
                      </Button>
                      <Button
                        type='button'
                        variant='ghost'
                        size='sm'
                        title={t('Use as reference')}
                        onClick={() => props.onUseAsReference(asset)}
                      >
                        <ImagePlus />
                        <span className='hidden sm:inline'>
                          {t('Use as reference')}
                        </span>
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
            {message.model ? (
              <div className='text-muted-foreground mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs'>
                <span>{message.model}</span>
                {message.size ? <span>· {message.size}</span> : null}
                {message.quality ? <span>· {message.quality}</span> : null}
              </div>
            ) : null}
          </>
        ) : null}

        {isDone && results.length === 0 ? (
          <div className='text-muted-foreground text-sm'>
            {t('Image generation failed')}
          </div>
        ) : null}
      </div>
    </div>
  )
}
