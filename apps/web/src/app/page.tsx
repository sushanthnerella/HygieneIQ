import Link from 'next/link';
import { env, signupOpen } from '@/server/env';
import { btn } from '@/components/ui-classes';

export const dynamic = 'force-dynamic';

export default function Home() {
  return (
    <main className="min-h-dvh bg-bottle text-white">
      <div className="mx-auto flex min-h-dvh max-w-5xl flex-col justify-between gap-12 px-6 py-8">
        <p className="text-xl font-bold">HygieneIQ</p>
        <div className="max-w-2xl">
          <h1 className="text-4xl leading-tight font-bold sm:text-6xl">Run the whole restaurant from one screen.</h1>
          <p className="mt-5 max-w-[55ch] text-lg text-white/80">Table orders, kitchen tickets, GST bills, stock expiry, staff and FSSAI records, for one restaurant or many.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            {env.demo && <Link href="/demo" className={btn('warn', 'lg')}>Open Demo Bistro</Link>}
            <Link href="/login" className={btn(env.demo ? 'plain' : 'warn', 'lg')}>Sign in</Link>
            {signupOpen() && <Link href="/signup" className="inline-flex min-h-14 items-center rounded-lg px-6 text-lg font-semibold text-white underline underline-offset-4 hover:bg-bottle-2">Add your restaurant</Link>}
          </div>
        </div>
        <p><Link href="/guide" className="inline-flex min-h-11 items-center font-semibold text-white underline underline-offset-4">How to use HygieneIQ</Link></p>
        <p className="max-w-[80ch] text-sm text-white/65">HygieneIQ helps you stay inspection-ready. It is not a food-safety certification or legal, tax or payroll advice.</p>
      </div>
    </main>
  );
}
