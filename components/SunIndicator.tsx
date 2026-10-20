'use client'

import { useId } from 'react'

interface Props {
  placement?: 'nav' | 'logo'
}

export default function SunIndicator({ placement = 'nav' }: Props) {
  const id = useId()
  const gradientId = `${id}-sun-fade`
  const maskId = `${id}-sun-mask`

  return (
    <span aria-hidden="true" className={`sun-indicator sun-indicator--${placement}`}>
      <svg
        viewBox="0 0 32 32"
        fill="currentColor"
        focusable="false"
        className="block h-full w-full"
      >
        <defs>
          {/* Fade the disc and rays together where the sun meets the mountain or label. */}
          <radialGradient id={gradientId} gradientUnits="userSpaceOnUse" cx="25" cy="25" r="22">
            <stop offset="24%" stopColor="black" />
            <stop offset="62%" stopColor="#888" />
            <stop offset="100%" stopColor="white" />
          </radialGradient>
          <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
            <rect width="32" height="32" fill={`url(#${gradientId})`} />
          </mask>
        </defs>
        <g mask={`url(#${maskId})`}>
          <circle cx="16" cy="16" r="9.5" />
          <path
            d="M16 1v3 M28 16h3 M16 28v3 M1 16h3 M7.5 7.5 5.7 5.7 M24.5 7.5l1.8-1.8 M24.5 24.5l1.8 1.8 M7.5 24.5l-1.8 1.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </g>
      </svg>
    </span>
  )
}
