'use client';
import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from 'react';
import { hi } from './hi';
import { te } from './te';

export type Lang = 'en' | 'hi' | 'te';
export const LANGS: { key: Lang; label: string }[] = [{ key: 'en', label: 'English' }, { key: 'hi', label: 'हिन्दी' }, { key: 'te', label: 'తెలుగు' }];
const dicts: Record<Lang, Record<string, string>> = { en: {}, hi, te };

export type T = (text: string, vars?: Record<string, string | number>) => string;
/** The English text is the key, so a missing translation shows English rather than a code. */
export function translate(lang: Lang, text: string, vars?: Record<string, string | number>): string {
  const s = dicts[lang][text] ?? text;
  const out = vars ? s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? '')) : s;
  return lang === 'en' && vars ? singular(out) : out;
}
/** "1 days" reads badly; covers the counted words this app uses. */
export const singular = (s: string) => s.replace(/\b1 (day|bill|guest|waiter|check|table|rating|seat|request|checklist|task)s\b/g, '1 $1');
const Ctx = createContext<{ lang: Lang; setLang(l: Lang): void; t: T }>({ lang: 'en', setLang() {}, t: (s, v) => translate('en', s, v) });

const listeners = new Set<() => void>();
const read = (): Lang => { const l = localStorage.getItem('hiq-lang'); return l === 'hi' || l === 'te' ? l : 'en'; };
export function I18n({ children }: { children: React.ReactNode }) {
  const lang = useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, read, () => 'en' as Lang);
  const setLang = useCallback((l: Lang) => { localStorage.setItem('hiq-lang', l); document.documentElement.lang = l; listeners.forEach((f) => f()); }, []);
  const v = useMemo(() => ({ lang, setLang, t: ((s, x) => translate(lang, s, x)) as T }), [lang, setLang]);
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
export const useI18n = () => useContext(Ctx);
export const useT = () => useContext(Ctx).t;
/** Menu text: the translated field when the restaurant filled it in, otherwise English. */
export const localName = (lang: Lang, x: { name: string; nameHi?: string; nameTe?: string }) => (lang === 'hi' && x.nameHi) || (lang === 'te' && x.nameTe) || x.name;
