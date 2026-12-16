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
export const STUDIO_DEFAULT_MODEL = 'gpt-image-2'
export const STUDIO_DEFAULT_SIZE = 'auto'
export const STUDIO_DEFAULT_QUALITY = 'auto'
export const STUDIO_MAX_IMAGES = 4
export const STUDIO_MAX_REFERENCE_BYTES = 20 * 1024 * 1024

export const DEFAULT_STUDIO_MODELS = [STUDIO_DEFAULT_MODEL]

export const STUDIO_SIZE_OPTIONS = [
  { value: 'auto', ratio: 'auto' },
  { value: '1024x1024', ratio: '1:1' },
  { value: '1024x1536', ratio: '2:3' },
  { value: '1536x1024', ratio: '3:2' },
  { value: '1024x1365', ratio: '3:4' },
  { value: '1365x1024', ratio: '4:3' },
  { value: '1088x1920', ratio: '9:16' },
  { value: '1920x1088', ratio: '16:9' },
] as const

export const STUDIO_QUALITY_OPTIONS = [
  { value: 'auto', labelKey: 'Auto' },
  { value: 'low', labelKey: 'Low' },
  { value: 'medium', labelKey: 'Medium' },
  { value: 'high', labelKey: 'High' },
] as const

export const STUDIO_EXAMPLE_PROMPTS = [
  'A cozy cat cafe on a rainy afternoon, soft window light, film photography',
  'A futuristic city skyline at sunset, cinematic lighting, ultra detailed',
  'A watercolor illustration of a quiet mountain lake with a small wooden boat',
] as const

export const STUDIO_POLL_INTERVAL_MS = 2500
