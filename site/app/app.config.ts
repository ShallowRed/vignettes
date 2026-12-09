export default defineAppConfig({
  docus: {
    locale: 'fr',
  },
  seo: {
    title: 'Vignettes',
  },
  header: {
    title: 'Vignettes',
    logo: {
      light: '/logo/vignettes-logo-couleur.svg',
      dark: '/logo/vignettes-logo-negatif.svg',
      alt: 'Vignettes',
      class: 'h-6',
    },
  },
  github: false,
  ui: {
    colors: {
      primary: 'blue',
      neutral: 'neutral',
    },
    // An inline address, or a package name as a title, breaks at any
    // character, so a long one stays inside a phone screen.
    prose: {
      code: {
        base: 'wrap-anywhere',
      },
      h1: {
        slots: {
          base: 'wrap-anywhere',
        },
      },
      // A group of three cards takes one row on a wide screen.
      cardGroup: {
        base: 'lg:grid-cols-3',
      },
    },
  },
})
