import type { RouteLocationNormalized } from 'vue-router'

const inSandbox = (route: RouteLocationNormalized) => String(route.name).startsWith('bac-a-sable')

/**
 * Loads a new document when a visitor enters or leaves the sandbox: the policy
 * of its pages, which a meta element sets, and their icon settings hold for the
 * whole life of a document.
 */
export default defineNuxtRouteMiddleware((to, from) => {
  if (import.meta.client && !useNuxtApp().isHydrating && inSandbox(to) !== inSandbox(from))
    return navigateTo(to.fullPath, { external: true })
})
