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
import { Download, ImagePlus } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'

import { studioAssetDownloadName, studioAssetSrc } from '../lib/task'
import type { StudioImageAsset } from '../types'

interface ImageStudioLightboxProps {
  asset: StudioImageAsset | null
  prompt?: string
  onOpenChange: (open: boolean) => void
  onUseAsReference: (asset: StudioImageAsset) => void
}

export function ImageStudioLightbox(props: ImageStudioLightboxProps) {
  const { t } = useTranslation()
  const asset = props.asset
  const src = asset ? studioAssetSrc(asset) : ''

  return (
    <Dialog open={Boolean(asset)} onOpenChange={props.onOpenChange}>
      <DialogContent className='gap-3 p-3 sm:max-w-4xl'>
        <DialogTitle className='sr-only'>{t('Preview')}</DialogTitle>
        <DialogDescription className='sr-only'>
          {asset?.revised_prompt || props.prompt || t('Image Studio')}
        </DialogDescription>
        {src ? (
          <img
            src={src}
            alt={asset?.revised_prompt || props.prompt || t('Image Studio')}
            className='max-h-[75vh] w-full rounded-lg bg-black/5 object-contain'
          />
        ) : null}
        {asset && src ? (
          <div className='flex flex-wrap items-center justify-end gap-2'>
            <Button
              type='button'
              variant='outline'
              size='sm'
              render={
                <a
                  href={src}
                  download={studioAssetDownloadName(asset, 0)}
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
              size='sm'
              onClick={() => {
                props.onUseAsReference(asset)
                props.onOpenChange(false)
              }}
            >
              <ImagePlus />
              <span>{t('Use as reference')}</span>
            </Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
