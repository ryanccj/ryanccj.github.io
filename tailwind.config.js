// @ts-check
const { fontFamily } = require('tailwindcss/defaultTheme')
const colors = require('tailwindcss/colors')

/** @type {import("tailwindcss/types").Config } */
module.exports = {
  content: [
    './node_modules/pliny/**/*.js',
    './app/**/*.{js,ts,jsx,tsx}',
    './pages/**/*.{js,ts,tsx}',
    './components/**/*.{js,ts,tsx}',
    './layouts/**/*.{js,ts,tsx}',
    './data/**/*.mdx',
  ],
  darkMode: 'class',
  theme: {
    extend: {
      lineHeight: {
        11: '2.75rem',
        12: '3rem',
        13: '3.25rem',
        14: '3.5rem',
      },
      fontFamily: {
        sans: ['var(--font-space-grotesk)', ...fontFamily.sans],
        serif: ['var(--font-newsreader)', ...fontFamily.serif],
      },
      colors: {
        primary: colors.neutral,
        gray: colors.gray,
        paper: {
          bg: '#ffffff',
          surface: '#f9fafb',
          hover: '#f3f4f6',
          border: '#e5e7eb',
          text: '#111827',
          body: '#4b5563',
          muted: '#6b7280',
        },
        onedark: {
          bg: '#282c34',
          surface: '#21252b',
          elevated: '#2f343f',
          hover: '#383e4a',
          border: '#3e4451',
          text: '#dcdfe4',
          body: '#abb2bf',
          muted: '#8b92a0',
        },
        logo: {
          DEFAULT: '#7a755f',
          dark: '#c2b99b',
        },
      },
      typography: ({ theme }) => ({
        DEFAULT: {
          css: {
            color: '#374151',
            a: {
              color: theme('colors.primary.600'),
              '&:hover': {
                color: theme('colors.primary.800'),
              },
              code: { color: theme('colors.primary.500') },
            },
            'h1,h2': {
              color: '#111827',
              fontWeight: '700',
              letterSpacing: theme('letterSpacing.tight'),
            },
            h3: {
              color: '#111827',
              fontWeight: '600',
            },
            strong: {
              color: '#111827',
            },
            blockquote: {
              color: '#4b5563',
              borderLeftColor: '#e5e7eb',
            },
            hr: {
              borderColor: '#e5e7eb',
            },
            code: {
              color: theme('colors.indigo.500'),
            },
          },
        },
        invert: {
          css: {
            color: '#abb2bf',
            a: {
              color: theme('colors.primary.400'),
              '&:hover': {
                color: theme('colors.primary.300'),
              },
              code: { color: theme('colors.primary.400') },
            },
            'h1,h2,h3,h4,h5,h6': {
              color: '#e6e9ef',
            },
            strong: {
              color: '#e6e9ef',
            },
            blockquote: {
              color: '#8b92a0',
              borderLeftColor: '#3e4451',
            },
            hr: {
              borderColor: '#3e4451',
            },
            pre: {
              backgroundColor: '#21252b',
              border: '1px solid #3e4451',
            },
          },
        },
      }),
    },
  },
  plugins: [require('@tailwindcss/forms'), require('@tailwindcss/typography')],
}
