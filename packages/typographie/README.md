# @vignettes/typographie

French orthotypography applied to rendered text: a non-breaking space before the double punctuation marks, French quotes, and the spacing the language asks for.

```ts
import { vFrenchTypography } from '@vignettes/typographie'

app.directive('french-typography', vFrenchTypography)
```

```vue
<div v-french-typography="lang.startsWith('fr')">
…
</div>
```

The directive treats the text of its element, with the content added later, and skips code and form fields. `v-french-typography="false"` leaves the text as it is, for a deck in another language.

`@vignettes/nuxt` registers it for you.
