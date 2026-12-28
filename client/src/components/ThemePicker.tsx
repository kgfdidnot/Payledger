import { useEffect, useState } from 'react';

export type ThemeId = 'light' | 'dark' | 'blue' | 'sky' | 'purple';

const THEMES: Array<{ id: ThemeId; label: string; swatch: string }> = [
  { id: 'light', label: 'Light', swatch: '#0b9b63' },
  { id: 'dark', label: 'Dark', swatch: '#1e293b' },
  { id: 'blue', label: 'Blue', swatch: '#2563eb' },
  { id: 'sky', label: 'Light Blue', swatch: '#0574a8' },
  { id: 'purple', label: 'Purple', swatch: '#7c3aed' },
];

export function ThemePicker({ className = '' }: { className?: string }) {
  const [theme, setTheme] = useState<ThemeId>(() => {
    try {
      return (localStorage.getItem('payledger_theme') as ThemeId) || 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.dataset.t = theme;
    try {
      localStorage.setItem('payledger_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  return (
    <div className={`theme-picker ${className}`} role="group" aria-label="Color theme">
      {THEMES.map((t) => (
        <button
          key={t.id}
          type="button"
          title={t.label}
          aria-label={`${t.label} theme`}
          aria-pressed={theme === t.id}
          className={`theme-dot ${theme === t.id ? 'active' : ''}`}
          style={{ background: t.swatch }}
          onClick={() => setTheme(t.id)}
        />
      ))}
    </div>
  );
}
