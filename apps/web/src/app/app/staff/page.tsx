'use client';
import { PageHead } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { StaffPeople } from './people';
export default function StaffPage() {
  const t = useT();
  return <><PageHead title={t('Staff')} /><StaffPeople /></>;
}
