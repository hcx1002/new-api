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
import { Plus, Trash2, X } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import type { StudioConversation } from '../types'

interface ImageStudioHistoryProps {
  conversations: StudioConversation[]
  activeId: string | null
  onSelect: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => void
  onClose?: () => void
}

export function ImageStudioHistory(props: ImageStudioHistoryProps) {
  const { t } = useTranslation()
  const sorted = useMemo(
    () =>
      [...props.conversations].sort(
        (left, right) => right.updatedAt - left.updatedAt
      ),
    [props.conversations]
  )

  return (
    <div className='flex h-full min-h-0 w-full flex-col'>
      <div className='flex items-center justify-between gap-2 border-b px-3 py-3'>
        <span className='text-sm font-semibold'>{t('History')}</span>
        <div className='flex items-center gap-1'>
          <Button size='sm' variant='outline' onClick={props.onNew}>
            <Plus />
            <span>{t('New Chat')}</span>
          </Button>
          {props.onClose ? (
            <Button
              type='button'
              variant='ghost'
              size='icon-sm'
              aria-label={t('Close')}
              title={t('Close')}
              onClick={props.onClose}
            >
              <X />
            </Button>
          ) : null}
        </div>
      </div>
      <div className='min-h-0 flex-1 overflow-y-auto p-2'>
        {sorted.length === 0 ? (
          <p className='text-muted-foreground px-2 py-6 text-center text-xs'>
            {t('No conversations yet')}
          </p>
        ) : (
          <ul className='flex flex-col gap-1'>
            {sorted.map((conversation) => (
              <li
                key={conversation.id}
                className='group relative flex items-center'
              >
                <button
                  type='button'
                  onClick={() => props.onSelect(conversation.id)}
                  title={conversation.title || t('New Chat')}
                  className={cn(
                    'flex min-w-0 flex-1 items-center rounded-lg py-2 pr-9 pl-2.5 text-left text-sm transition-colors',
                    conversation.id === props.activeId
                      ? 'bg-muted text-foreground font-medium'
                      : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                  )}
                >
                  <span className='truncate'>
                    {conversation.title || t('New Chat')}
                  </span>
                </button>
                <Button
                  type='button'
                  variant='ghost'
                  size='icon-sm'
                  className='absolute right-1 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100'
                  aria-label={t('Delete conversation')}
                  title={t('Delete conversation')}
                  onClick={() => props.onDelete(conversation.id)}
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
