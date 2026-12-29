export default defineAppConfig({
  ui: {
    colors: {
      primary: 'blue',
      neutral: 'neutral',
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
