// The looks of Nuxt UI that the editor relies on, in the application of each host.
export default defineAppConfig({
  ui: {
    // At Nuxt UI's 75 %, a disabled button reads as active in dark mode.
    button: {
      slots: {
        base: 'disabled:opacity-50 aria-disabled:opacity-50',
      },
    },
    // A long tooltip wraps inside the window, a phone's included.
    tooltip: {
      slots: {
        content: 'h-auto max-w-[min(24rem,calc(100vw-2rem))]',
        text: 'whitespace-normal',
      },
    },
  },
})
