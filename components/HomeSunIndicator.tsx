'use client'

import { usePathname } from 'next/navigation'
import SunIndicator from './SunIndicator'

export default function HomeSunIndicator() {
  const pathname = usePathname()

  return pathname === '/' ? <SunIndicator placement="logo" /> : null
}
