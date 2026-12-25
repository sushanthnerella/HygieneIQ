import type { Metadata } from 'next';
import Link from 'next/link';
import { GUIDE, type Topic } from '@/lib/guide';
import pictures from '../../../public/guide/sizes.json';

export const metadata: Metadata = { title: 'How to use HygieneIQ', description: 'Create your restaurant, add your menu and staff, connect CCTV, and run the day.' };
export const dynamic = 'force-static';

/** **words** are the names of buttons and fields. */
const rich = (s: string) => s.split('**').map((x, i) => (i % 2 ? <strong key={i}>{x}</strong> : x));
const sizes = pictures as unknown as Record<string, [number, number] | undefined>;
const Steps = ({ list }: { list: string[] }) => <ol className="mt-3 list-decimal space-y-2 pl-6 marker:font-bold marker:text-leaf">{list.map((s) => <li key={s} className="pl-1">{rich(s)}</li>)}</ol>;

function Section({ x }: { x: Topic }) {
  const size = x.picture && sizes[x.picture.file];
  return (
    <article id={x.id} className="scroll-mt-20 border-t border-line py-8 print:break-inside-avoid-page">
      <h3 className="text-2xl font-bold">{x.title}</h3>
      {x.intro && <p className="mt-2 text-lg text-muted">{x.intro}</p>}
      {x.steps && <Steps list={x.steps} />}
      {x.picture && size && <img src={`/guide/${x.picture.file}.webp`} alt={x.picture.alt} width={size[0]} height={size[1]} loading="lazy" style={{ maxWidth: size[0] }} className="mt-5 h-auto w-full rounded-xl border border-line" />}
      {x.parts?.map((p) => <div key={p.title} className="mt-6">{p.title && <h4 className="text-lg font-semibold">{p.title}</h4>}{p.text && <p className="mt-2">{rich(p.text)}</p>}{p.steps && <Steps list={p.steps} />}
        {p.table && <div className="mt-3 overflow-x-auto"><table className="w-full text-left"><thead><tr className="border-b border-line text-sm text-muted">{p.table.head.map((h) => <th key={h} className="py-2 pr-4 font-medium">{h}</th>)}</tr></thead><tbody className="divide-y divide-line">{p.table.rows.map((r) => <tr key={r[0]} className="align-top">{r.map((c, i) => <td key={c} className={i ? 'py-2.5' : 'w-2/5 py-2.5 pr-4 font-medium'}>{c}</td>)}</tr>)}</tbody></table></div>}</div>)}
      {x.notes && <ul className="mt-5 space-y-2 rounded-lg bg-mint p-4">{x.notes.map((n) => <li key={n}>{rich(n)}</li>)}</ul>}
    </article>
  );
}
export default function GuidePage() {
  return (
    <div className="bg-white">
      <header className="bg-bottle text-white"><div className="mx-auto max-w-6xl px-5 py-10"><Link href="/" className="font-bold print:hidden">HygieneIQ</Link><h1 className="mt-4 text-4xl font-bold sm:text-5xl">How to use HygieneIQ</h1><p className="mt-3 max-w-[60ch] text-lg text-white/80">Start your restaurant, take orders, connect your CCTV and close the day. You can do all of it yourself.</p>
        <div className="no-print mt-6 flex flex-wrap gap-3"><Link href="/signup" className="inline-flex min-h-11 items-center rounded-lg bg-turmeric px-5 font-semibold text-ink">Add your restaurant</Link><Link href="/login" className="inline-flex min-h-11 items-center rounded-lg border border-white/30 px-5 font-semibold">Sign in</Link></div></div></header>
      <div className="mx-auto max-w-6xl gap-12 px-5 lg:grid lg:grid-cols-[15rem_1fr]">
        <nav aria-label="Topics" className="no-print py-8 lg:sticky lg:top-0 lg:max-h-dvh lg:self-start lg:overflow-y-auto">{GUIDE.map((g) => <div key={g.group} className="mb-4"><p className="text-sm text-muted">{g.group}</p><ul>{g.topics.map((x) => <li key={x.id}><a href={`#${x.id}`} className="flex min-h-10 items-center font-medium text-leaf-dark hover:underline">{x.title}</a></li>)}</ul></div>)}</nav>
        <main className="max-w-3xl pb-16">{GUIDE.map((g) => <section key={g.group}><h2 className="pt-8 pb-3 text-lg font-semibold text-turmeric-ink">{g.group}</h2>{g.topics.map((x) => <Section key={x.id} x={x} />)}</section>)}</main>
      </div>
    </div>
  );
}
