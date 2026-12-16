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
import { ImagePlus, Send, X } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'

import { STUDIO_QUALITY_OPTIONS, STUDIO_SIZE_OPTIONS } from '../constants'
import type { StudioComposerOptions, StudioPendingReference } from '../types'

interface ImageStudioComposerProps {
  prompt: string
  onPromptChange: (value: string) => void
  options: StudioComposerOptions
  onOptionsChange: (patch: Partial<StudioComposerOptions>) => void
  models: string[]
  maxImages: number
  reference: StudioPendingReference | null
  onSelectFile: (file: File) => void
  onClearReference: () => void
  onSubmit: () => void
  isSubmitting: boolean
  focusSignal: number
}

export function ImageStudioComposer(props: ImageStudioComposerProps) {
  const { t } = useTranslation()
  const formRef = useRef<HTMLFormElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (props.focusSignal > 0) textareaRef.current?.focus()
  }, [props.focusSignal])

  useEffect(() => {
    if (props.reference) textareaRef.current?.focus()
  }, [props.reference])

  const modelItems = useMemo(
    () => props.models.map((model) => ({ value: model, label: model })),
    [props.models]
  )

  const sizeItems = useMemo(
    () =>
      STUDIO_SIZE_OPTIONS.map((option) => ({
        value: option.value,
        label:
          option.value === 'auto'
            ? t('Auto')
            : `${option.ratio} · ${option.value}`,
      })),
    [t]
  )

  const qualityItems = useMemo(
    () =>
      STUDIO_QUALITY_OPTIONS.map((option) => ({
        value: option.value,
        label: t(option.labelKey),
      })),
    [t]
  )

  const countItems = useMemo(() => {
    const items: { value: string; label: string }[] = []
    for (let count = 1; count <= props.maxImages; count += 1) {
      items.push({
        value: String(count),
        label: count === 1 ? t('1 image') : t('{{count}} images', { count }),
      })
    }
    return items
  }, [props.maxImages, t])

  const canSubmit = props.prompt.trim().length > 0 && !props.isSubmitting

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) props.onSelectFile(file)
    event.target.value = ''
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey) return
    if (event.nativeEvent.isComposing) return
    event.preventDefault()
    if (canSubmit) formRef.current?.requestSubmit()
  }

  return (
    <div className='shrink-0 px-4 pb-4'>
      <form
        ref={formRef}
        className='mx-auto w-full max-w-3xl'
        onSubmit={(event) => {
          event.preventDefault()
          if (canSubmit) props.onSubmit()
        }}
      >
        <input
          ref={fileInputRef}
          type='file'
          accept='image/*'
          className='hidden'
          onChange={handleFileChange}
        />
        <div className='bg-background focus-within:border-ring focus-within:ring-ring/30 rounded-2xl border p-2.5 shadow-sm transition-colors focus-within:ring-2'>
          {props.reference ? (
            <div className='mb-2 flex items-center gap-2'>
              <div className='bg-muted relative size-14 shrink-0 overflow-hidden rounded-lg border'>
                {props.reference.previewUrl ? (
                  <img
                    src={props.reference.previewUrl}
                    alt={props.reference.name}
                    className='size-full object-cover'
                  />
                ) : null}
                <Button
                  type='button'
                  variant='secondary'
                  size='icon-xs'
                  className='absolute top-0.5 right-0.5 rounded-full'
                  aria-label={t('Remove reference image')}
                  title={t('Remove reference image')}
                  onClick={props.onClearReference}
                >
                  <X />
                </Button>
              </div>
              <div className='min-w-0'>
                <div className='text-xs font-medium'>
                  {t('Reference image')}
                </div>
                <div className='text-muted-foreground max-w-[220px] truncate text-xs'>
                  {props.reference.name}
                </div>
              </div>
            </div>
          ) : null}

          <Textarea
            ref={textareaRef}
            value={props.prompt}
            onChange={(event) => props.onPromptChange(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t('Describe the image you want to generate...')}
            rows={2}
            disabled={props.isSubmitting}
            aria-label={t('Describe the image you want to generate...')}
            className='max-h-48 min-h-14 resize-none border-0 bg-transparent px-1.5 py-1 shadow-none focus-visible:ring-0 dark:bg-transparent'
          />

          <div className='mt-2 flex flex-wrap items-center gap-1.5'>
            <Button
              type='button'
              variant='outline'
              size='sm'
              disabled={props.isSubmitting}
              onClick={() => fileInputRef.current?.click()}
              title={t('Upload reference image')}
            >
              <ImagePlus />
              <span className='hidden sm:inline'>{t('Reference image')}</span>
            </Button>

            <div className='flex flex-1 flex-wrap items-center gap-1.5'>
              <Select
                items={modelItems}
                value={props.options.model}
                disabled={props.isSubmitting || modelItems.length === 0}
                onValueChange={(value) => {
                  if (value) props.onOptionsChange({ model: String(value) })
                }}
              >
                <SelectTrigger
                  size='sm'
                  aria-label={t('Model')}
                  className='max-w-[170px]'
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {modelItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>

              <Select
                items={sizeItems}
                value={props.options.size}
                disabled={props.isSubmitting}
                onValueChange={(value) => {
                  if (value) props.onOptionsChange({ size: String(value) })
                }}
              >
                <SelectTrigger
                  size='sm'
                  aria-label={t('Size')}
                  className='max-w-[170px]'
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {sizeItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>

              <Select
                items={qualityItems}
                value={props.options.quality}
                disabled={props.isSubmitting}
                onValueChange={(value) => {
                  if (value) props.onOptionsChange({ quality: String(value) })
                }}
              >
                <SelectTrigger
                  size='sm'
                  aria-label={t('Quality')}
                  className='max-w-[110px]'
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {qualityItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>

              <Select
                items={countItems}
                value={String(props.options.n)}
                disabled={props.isSubmitting}
                onValueChange={(value) => {
                  if (value) props.onOptionsChange({ n: Number(value) })
                }}
              >
                <SelectTrigger
                  size='sm'
                  aria-label={t('Count')}
                  className='max-w-[120px]'
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {countItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <Button type='submit' size='sm' disabled={!canSubmit}>
              {props.isSubmitting ? <Spinner /> : <Send />}
              <span>{t('Generate')}</span>
            </Button>
          </div>
        </div>
      </form>
    </div>
  )
}
