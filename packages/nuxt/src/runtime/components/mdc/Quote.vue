<script setup lang="ts">
import { useDeckImageUrl } from '../../composables/useDeckImageUrl.ts'

interface Props {
  /**
   * Name of the person quoted.
   * @fr Nom de la personne citée.
   */
  author?: string
  /**
   * Role of the person quoted, under the name.
   * @fr Fonction de la personne citée, sous son nom.
   */
  role?: string
  /**
   * Address of a portrait beside the name.
   * @fr Adresse d'un portrait affiché à côté du nom.
   */
  avatar?: string
}

const props = defineProps<Props>()

defineSlots<{
  /**
   * The quote, in markdown.
   * @fr La citation, en markdown.
   */
  default?: () => unknown
}>()

const imageUrl = useDeckImageUrl()
</script>

<template>
  <blockquote class="quote">
    <div class="quote-content">
      <slot />
    </div>
    <footer
      v-if="props.author"
      class="quote-footer"
    >
      <img
        v-if="props.avatar"
        :src="imageUrl(props.avatar)"
        :alt="props.author"
        class="quote-avatar"
      >
      <div class="quote-attribution">
        <cite class="quote-author">{{ props.author }}</cite>
        <span
          v-if="props.role"
          class="quote-role"
        >{{ props.role }}</span>
      </div>
    </footer>
  </blockquote>
</template>

<style scoped>
/* After the DSFR quote: an opening mark in the accent color, the words in bold,
   the author and a role under them. The mark, the words and the author stand on
   the same left edge. The theme's rule for markdown blockquotes is reset here. */
.quote {
  width: auto;
  margin: 1.5em 0;
  padding: 0;
  border: 0;
  background: none;
  font-style: normal;
  color: var(--text-title);
}

/* Remix Icon `double-quotes-l`. */
.quote::before {
  content: '';
  display: block;
  width: 2em;
  height: 1.5em;
  margin-bottom: 0.5em;
  background: var(--accent);
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='3 4.8 18 13.7'%3E%3Cpath d='M4.583 17.321C3.553 16.227 3 15 3 13.011c0-3.5 2.457-6.637 6.03-8.188l.893 1.378c-3.335 1.804-3.987 4.145-4.247 5.621c.537-.278 1.24-.375 1.929-.311c1.804.167 3.226 1.648 3.226 3.489a3.5 3.5 0 0 1-3.5 3.5a3.87 3.87 0 0 1-2.748-1.179m10 0C13.553 16.227 13 15 13 13.011c0-3.5 2.457-6.637 6.03-8.188l.893 1.378c-3.335 1.804-3.987 4.145-4.247 5.621c.537-.278 1.24-.375 1.929-.311c1.804.167 3.226 1.648 3.226 3.489a3.5 3.5 0 0 1-3.5 3.5a3.87 3.87 0 0 1-2.748-1.179'/%3E%3C/svg%3E") left / contain no-repeat;
}

.quote-content {
  max-width: var(--measure);
  font-size: var(--text-step-1);
  font-weight: 700;
}

.quote-content :deep(p) {
  margin: 0;
  line-height: var(--leading);
}

.quote-footer {
  display: flex;
  align-items: center;
  gap: 1em;
  margin-top: 1em;
  font-size: var(--text-small);
  line-height: var(--leading-small);
}

.quote-avatar {
  width: 2.6667em;
  height: 2.6667em;
  border-radius: 50%;
  object-fit: cover;
}

.quote-attribution {
  display: flex;
  flex-direction: column;
}

.quote-author {
  font-style: normal;
  font-weight: 700;
  color: var(--text-title);
}

.quote-role {
  color: var(--text-mention);
}
</style>
