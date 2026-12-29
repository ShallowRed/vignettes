export default defineAppConfig({
  ui: {
    colors: {
      primary: 'blue',
      neutral: 'neutral',
    },
    // A long title wraps before the button that closes the window.
    modal: {
      slots: {
        wrapper: 'min-w-0 pe-10',
      },
    },
    slideover: {
      slots: {
        wrapper: 'min-w-0 pe-10',
      },
    },
    radioGroup: {
      variants: {
        variant: {
          // In dark mode, the default border has the color of the page background.
          card: { item: 'cursor-pointer transition-colors hover:bg-elevated/50 dark:not-has-data-[state=checked]:border-accented' },
        },
      },
    },
  },
})
