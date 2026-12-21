'use client'

import dynamic from 'next/dynamic'

/** Browser only. `ssr: false` isn't allowed in a server component, so the page renders this instead. */
export const ConfessionPageLoader = dynamic(
  () => import('@/components/confession/ConfessionPageClient').then((m) => m.ConfessionPageClient),
  { ssr: false, loading: () => <div className="min-h-screen bg-bg" aria-hidden /> },
)
