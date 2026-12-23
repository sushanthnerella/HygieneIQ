import '../modules';
import { prisma } from '../db';
import { seedDemo } from './index';

const t = Date.now();
seedDemo().then((id) => console.log(`Demo Bistro is ready (${id}) in ${((Date.now() - t) / 1000).toFixed(1)} s`)).catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
