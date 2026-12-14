<script setup lang="ts">
import { useThemeIcon } from '../../utils/theme-icon.ts'

interface Props {
  /**
   * Iconify name of the icon, `ri:home-line`, in a collection of the theme of the deck; the Remix class `ri-home-line` works too, its first hyphen read as the colon.
   * @symbol icon
   * @fr Nom Iconify de l'icône, `ri:home-line`, dans une collection du thème de la présentation ; la classe Remix `ri-home-line` fonctionne aussi, son premier tiret lu comme les deux-points.
   */
  name: string
  /**
   * CSS size of the icon.
   * @fr Taille CSS de l'icône.
   */
  size?: string | number
}

const props = withDefaults(defineProps<Props>(), {
  size: '1.2em',
})

// `:i` without a name, as while its attributes are typed, draws nothing.
const iconName = useThemeIcon(() => props.name)
</script>

<template>
  <Icon
    v-if="iconName"
    :name="iconName"
    :size="String(props.size)"
    class="inline-icon"
    mode="svg"
  />
</template>

<style scoped>
.inline-icon {
  display: inline;
  width: .85em;
  height: .85em;
  vertical-align: -0.125em;
}
</style>
