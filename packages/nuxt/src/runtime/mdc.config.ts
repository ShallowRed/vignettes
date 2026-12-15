import { defineConfig } from '@nuxtjs/mdc/config'
import { codeRolesTransformer } from '@vignettes/core/render'

// Code tokens get the class of their role, which the deck's code theme colors
// (frontmatter `code`). The parse of a deck names ROLES_THEME in its themes (DECK_CODE_THEME).
export default defineConfig({
  shiki: {
    transformers: [codeRolesTransformer()],
  },
})
