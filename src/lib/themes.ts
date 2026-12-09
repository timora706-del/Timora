// Timora colour themes.
// Every theme keeps its own colour family, in the same four logo roles:
// deep, main, vivid, pale. Colours are solid and vivid — no dull matte,
// no glow, no neon. Day and Night modes are derived from the same roles.
//
// Default theme = the Timora logo colours.
// NOTE (phase 1): the 7 non-default palettes below are solid vivid colours
// in each family's range, chosen to match the v71 treatment. They must be
// visually checked against the live v75 app and adjusted if they differ.

export type ThemeRoles = {
  deep: string
  main: string
  vivid: string
  pale: string
}

export type ThemeId =
  | 'midnight-ocean'
  | 'lavender-dream'
  | 'forest-green'
  | 'rose-quartz'
  | 'sunset-orange'
  | 'royal-purple'
  | 'minimal-monochrome'
  | 'ocean-breeze'

export type Theme = {
  id: ThemeId
  /** Display name key in the i18n dictionary (themes.<id>). */
  key: ThemeId
  roles: ThemeRoles
}

export const THEMES: Theme[] = [
  {
    id: 'midnight-ocean',
    key: 'midnight-ocean',
    roles: { deep: '#092B78', main: '#1769D2', vivid: '#3998F5', pale: '#A9D4FF' },
  },
  {
    id: 'lavender-dream',
    key: 'lavender-dream',
    roles: { deep: '#4B2E83', main: '#7C5CBF', vivid: '#A78BFA', pale: '#E9E2FF' },
  },
  {
    id: 'forest-green',
    key: 'forest-green',
    roles: { deep: '#14532D', main: '#228B4A', vivid: '#4ADE80', pale: '#D9F2E2' },
  },
  {
    id: 'rose-quartz',
    key: 'rose-quartz',
    roles: { deep: '#7A2E4A', main: '#C25B7E', vivid: '#F08BB0', pale: '#FBE3EC' },
  },
  {
    id: 'sunset-orange',
    key: 'sunset-orange',
    roles: { deep: '#7A3A12', main: '#D96C1E', vivid: '#FF9A3D', pale: '#FFE4CC' },
  },
  {
    id: 'royal-purple',
    key: 'royal-purple',
    roles: { deep: '#3D1F6E', main: '#6A2FBF', vivid: '#9B6BEF', pale: '#E7DBFF' },
  },
  {
    id: 'minimal-monochrome',
    key: 'minimal-monochrome',
    roles: { deep: '#171717', main: '#525252', vivid: '#A3A3A3', pale: '#F5F5F5' },
  },
  {
    id: 'ocean-breeze',
    key: 'ocean-breeze',
    roles: { deep: '#0B4F5C', main: '#14919B', vivid: '#42C6D9', pale: '#DDF8FA' },
  },
]

export const DEFAULT_THEME_ID: ThemeId = 'midnight-ocean'

export function getTheme(id: ThemeId): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0]
}

/**
 * CSS custom properties for a theme + mode. Day mode is the default:
 * white background, dark text. Night mode: deep navy background, pale text.
 * Accent surfaces always use the theme's main/vivid roles.
 */
export function themeCssVars(theme: Theme, night: boolean): Record<string, string> {
  const { deep, main, vivid, pale } = theme.roles
  if (night) {
    return {
      '--c-deep': deep,
      '--c-main': main,
      '--c-vivid': vivid,
      '--c-pale': pale,
      '--bg': '#0E1B33',
      '--bg-soft': '#16264A',
      '--surface': '#1B2F57',
      '--surface-2': '#243862',
      '--text': '#F7FAFC',
      '--text-dim': '#C4D3EA',
      '--border': '#2E4A7A',
      '--accent': vivid,
      '--accent-text': '#FFFFFF',
      '--on-deep': '#FFFFFF',
    }
  }
  return {
    '--c-deep': deep,
    '--c-main': main,
    '--c-vivid': vivid,
    '--c-pale': pale,
    '--bg': '#F7FAFC',
    '--bg-soft': '#FFFFFF',
    '--surface': '#FFFFFF',
    '--surface-2': '#EDF2FA',
    '--text': '#14243D',
    '--text-dim': '#5A6B85',
    '--border': '#D8E2F0',
    '--accent': main,
    '--accent-text': '#FFFFFF',
    '--on-deep': '#FFFFFF',
  }
}
