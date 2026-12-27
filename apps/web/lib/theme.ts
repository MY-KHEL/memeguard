export const THEME_KEY = "mg_theme";
export type ThemeMode = "light" | "dark" | "system";

export const THEME_MODES: ThemeMode[] = ["light", "dark", "system"];

export function isThemeMode(value: string | null): value is ThemeMode {
  return value === "light" || value === "dark" || value === "system";
}

const listeners = new Set<() => void>();
/** Used only when the browser refuses storage, so the toggle still works for this visit. */
let unsavedMode: ThemeMode | null = null;

export function readStoredTheme(): ThemeMode {
  if (typeof window === "undefined") return "system";
  if (unsavedMode) return unsavedMode;
  try {
    const raw = window.localStorage.getItem(THEME_KEY);
    return isThemeMode(raw) ? raw : "system";
  } catch {
    return "system";
  }
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function themeIsDark(mode: ThemeMode): boolean {
  if (mode === "dark") return true;
  if (mode === "light") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function applyTheme(mode: ThemeMode): void {
  document.documentElement.classList.toggle("dark", themeIsDark(mode));
}

export function persistTheme(mode: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_KEY, mode);
    unsavedMode = null;
  } catch {
    unsavedMode = mode;
  }
  applyTheme(mode);
  for (const listener of listeners) listener();
}

/** Inline boot script: apply stored theme before first paint. */
export const THEME_BOOT_SCRIPT = `try{var m=localStorage.getItem('${THEME_KEY}');var d=m==='dark'||((m==='system'||!m)&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(m==='light')d=false;document.documentElement.classList.toggle('dark',d)}catch(e){}`;
