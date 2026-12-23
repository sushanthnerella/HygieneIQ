'use client';
import { useState } from 'react';
import { PageHead, Tabs } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { StaffPeople } from './people';
import { AttendanceGrid, LeaveInbox, Payroll, Shifts } from './work';
export default function StaffPage() {
  const t = useT();
  const [tab, setTab] = useState<string>('people');
  return <><PageHead title={t('Staff')} /><Tabs value={tab} onChange={setTab} tabs={[{ key: 'people', label: t('People') }, { key: 'shifts', label: t('Shifts and sections') }, { key: 'attendance', label: t('Attendance') }, { key: 'leave', label: t('Leave') }, { key: 'payroll', label: t('Payroll') }]} />
    {tab === 'people' && <StaffPeople />}{tab === 'shifts' && <Shifts />}{tab === 'attendance' && <AttendanceGrid />}{tab === 'leave' && <LeaveInbox />}{tab === 'payroll' && <Payroll />}</>;
}
