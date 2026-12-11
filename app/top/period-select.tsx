'use client'

import { ChevronDownIcon } from '@heroicons/react/20/solid'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'

import type { ListeningPeriod } from '@/app/_lib/listenbrainz-history'

const PERIODS: Array<{ value: ListeningPeriod; label: string }> = [
  { value: 'all_time', label: 'All time' },
  { value: 'this_week', label: 'This week' },
  { value: 'this_month', label: 'This month' },
  { value: 'this_quarter', label: 'This quarter' },
  { value: 'this_90_days', label: 'Last 90 days' },
  { value: 'this_year', label: 'This year' },
]

export default function PeriodSelect({ value }: { value: ListeningPeriod }) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  return (
    <label className='relative inline-flex items-center text-xs text-rurikon-300'>
      <span className='sr-only'>Listening time range</span>
      <select
        value={value}
        disabled={isPending}
        onChange={(event) => {
          const nextPeriod = event.currentTarget.value
          startTransition(() => {
            router.replace(`/top?period=${nextPeriod}`, { scroll: false })
          })
        }}
        className='cursor-pointer appearance-none bg-transparent py-1 pr-5 text-right text-xs text-rurikon-300 outline-none hover:text-rurikon-500 focus-visible:text-rurikon-600 disabled:cursor-wait disabled:opacity-60'
      >
        {PERIODS.map((period) => (
          <option key={period.value} value={period.value}>
            {period.label}
          </option>
        ))}
      </select>
      <ChevronDownIcon aria-hidden='true' className='pointer-events-none absolute right-0 h-3.5 w-3.5' />
      <span role='status' aria-live='polite' className='ml-2 min-w-12 text-right text-[11px] text-rurikon-300'>
        {isPending ? 'Loading…' : ''}
      </span>
    </label>
  )
}
