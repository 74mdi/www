'use client'

import dynamic from 'next/dynamic'

const ListenBrainzStatus = dynamic(
  () =>
    import('@/components/listenbrainz-status').then((module) => module.ListenBrainzStatus),
  {
    ssr: false,
    loading: () => <HomeListenBrainzFallback />,
  },
)

function HomeListenBrainzFallback() {
  return (
    <section className='mt-4'>
      <p className='m-0 text-rurikon-400'>Loading ListenBrainz status...</p>
    </section>
  )
}

export default function HomeListenBrainzDeferred() {
  return <ListenBrainzStatus />
}
