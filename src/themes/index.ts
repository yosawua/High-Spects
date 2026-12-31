import.meta.glob('./*.css', { eager: true })

export const themes = [
  {
    id: 'neon-pixel',
    name: 'Neón pixel',
    preview: ['background', 'panel', 'accent', 'secondary'],
  },
  {
    id: 'gris-aqua',
    name: 'Gris aqua',
    preview: ['background', 'panel', 'accent', 'secondary'],
  },
] as const

export type ThemeId = (typeof themes)[number]['id']

export const DEFAULT_THEME: ThemeId = 'neon-pixel'
export const THEME_STORAGE_KEY = 'high-spects-theme'

export function isThemeId(value: string | null | undefined): value is ThemeId {
  return themes.some((theme) => theme.id === value)
}

export function getStoredTheme(): ThemeId {
  try {
    const storedTheme = localStorage.getItem(THEME_STORAGE_KEY)
    return isThemeId(storedTheme) ? storedTheme : DEFAULT_THEME
  } catch {
    return DEFAULT_THEME
  }
}

export function applyTheme(theme: ThemeId) {
  document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // The profile remains the durable preference when browser storage is unavailable.
  }
}
