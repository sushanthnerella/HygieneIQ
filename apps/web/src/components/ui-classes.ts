export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export const tones = {
  primary: 'bg-leaf text-white hover:bg-leaf-dark', plain: 'bg-white text-ink border border-line hover:bg-mint',
  danger: 'bg-chilli text-white hover:brightness-90', warn: 'bg-turmeric text-ink hover:brightness-95', ghost: 'text-leaf hover:bg-mint',
};
export const sizes = { sm: 'min-h-9 px-3 text-sm', md: 'min-h-11 px-4', lg: 'min-h-14 px-6 text-lg' };
export const btn = (tone: keyof typeof tones = 'primary', size: keyof typeof sizes = 'md') =>
  cx('inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors disabled:opacity-50 whitespace-nowrap', tones[tone], sizes[size]);
