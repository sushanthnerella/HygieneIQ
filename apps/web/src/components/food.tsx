/** Placeholder dish art (PRD §15 allows placeholders). One drawing per dish family, coloured by dish. */
const palettes = ['#d9822b', '#b5432a', '#d6a419', '#7d9a35', '#a8562e', '#c66a3d'];
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export function DishArt({ name, art, className }: { name: string; art: string; className?: string }) {
  const h = hash(name);
  const c = palettes[h % palettes.length];
  const bits = Array.from({ length: 7 }, (_, i) => ({ x: 38 + ((h >> (i * 3)) % 24), y: 40 + ((h >> (i * 2 + 1)) % 20) }));
  return (
    <svg viewBox="0 0 100 100" className={className} role="img" aria-label={name}>
      <rect width="100" height="100" fill="#e9efe9" />
      {art === 'glass' ? (<>
        <path d="M34 22h32l-5 58a5 5 0 0 1-5 4H44a5 5 0 0 1-5-4z" fill="#fff" />
        <path d="M37 38h26l-3.6 41a3 3 0 0 1-3 2.6H43.6a3 3 0 0 1-3-2.6z" fill={c} /><circle cx="46" cy="44" r="2.5" fill="#fff" opacity=".6" /><circle cx="54" cy="50" r="2" fill="#fff" opacity=".6" />
        <path d="M58 12 53 40" stroke="#1d6f50" strokeWidth="3" strokeLinecap="round" />
      </>) : (<>
        <circle cx="50" cy="52" r="37" fill="#fff" /><circle cx="50" cy="52" r="30" fill="#f1f4f1" />
        {art === 'bread' && <><ellipse cx="45" cy="50" rx="20" ry="15" fill="#e2b56c" transform="rotate(-18 45 50)" /><ellipse cx="55" cy="56" rx="19" ry="14" fill="#edc583" transform="rotate(12 55 56)" />{bits.map((b, i) => <circle key={i} cx={b.x + 4} cy={b.y + 6} r="1.8" fill="#a8743a" />)}</>}
        {art === 'dosa' && <><path d="M22 60 74 34a6 6 0 0 1 6 10L30 70a6 6 0 0 1-8-10z" fill="#dc9f4a" /><path d="M28 62 74 40" stroke="#b97a2b" strokeWidth="2" /><circle cx="64" cy="66" r="8" fill="#fff" stroke="#d8dfdb" /><circle cx="64" cy="66" r="6" fill="#7d9a35" /></>}
        {art === 'rice' && <><ellipse cx="50" cy="54" rx="25" ry="20" fill="#f0cd72" />{bits.map((b, i) => <rect key={i} x={b.x} y={b.y + 4} width="7" height="5" rx="2" fill={i % 2 ? c : '#7d9a35'} transform={`rotate(${i * 40} ${b.x} ${b.y})`} />)}</>}
        {art === 'skewer' && [38, 52, 66].map((y) => <g key={y}><path d={`M22 ${y}h56`} stroke="#8a6b4a" strokeWidth="2" />{[32, 45, 58].map((x) => <rect key={x} x={x} y={y - 5} width="10" height="10" rx="2.5" fill={c} />)}</g>)}
        {art === 'sweet' && <>{[[42, 48], [58, 50], [49, 62]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="9.5" fill="#9c4f22" stroke="#c98647" strokeWidth="2" />)}</>}
        {!['bread', 'dosa', 'rice', 'skewer', 'sweet'].includes(art) && <><circle cx="50" cy="52" r="24" fill={c} />{bits.map((b, i) => <circle key={i} cx={b.x} cy={b.y + 6} r="4" fill={i % 3 ? '#fbe3b6' : '#4f7a35'} />)}<path d="M36 48c8-8 20-8 28 0" stroke="#fff" strokeOpacity=".5" strokeWidth="2.5" fill="none" strokeLinecap="round" /></>}
      </>)}
    </svg>
  );
}
export function DishPhoto({ item, className }: { item: { name: string; art: string; photoFileId?: string | null }; className?: string }) {
  return item.photoFileId
    ? <img src={`/api/public/photo/${item.photoFileId}`} alt={item.name} loading="lazy" className={`object-cover ${className ?? ''}`} />
    : <DishArt name={item.name} art={item.art} className={className} />;
}
/** The square veg / non-veg / egg mark used on Indian menus, with a text label for screen readers. */
export function DietMark({ diet }: { diet: string }) {
  const [c, label] = diet === 'veg' ? ['#1d7a3e', 'Veg'] : diet === 'egg' ? ['#c98a00', 'Contains egg'] : ['#a3271b', 'Non-veg'];
  return <svg viewBox="0 0 16 16" className="size-4 shrink-0" role="img" aria-label={label}><rect x="1" y="1" width="14" height="14" fill="#fff" stroke={c} strokeWidth="1.8" />{diet === 'nonveg' ? <path d="M8 4l4.2 7.6H3.8z" fill={c} /> : <circle cx="8" cy="8" r="3.6" fill={c} />}</svg>;
}
