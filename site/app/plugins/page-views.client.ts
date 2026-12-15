import { currentVisit, pageViewEvent, sendToUmami, startsPageView } from '../../../layers/studio/src/utils/page-view'

/**
 * Sends the view of each page of the site, on a build that sets
 * `NUXT_PUBLIC_UMAMI_HOST`. A page whose meta says `sendsItsView` sends its own.
 * The server answers an address without a file by `404.html`, which starts this
 * application: it counts nothing, since the address may be one that a person
 * wrote in a frame or a link of the sandbox.
 */
export default defineNuxtPlugin(() => {
  const { host, websiteId } = useRuntimeConfig().public.umami
  if (host && websiteId && useNuxtApp().payload.serverRendered) {
    useRouter().afterEach((to, _from, failure) => {
      if (!failure && startsPageView(to.path) && !to.meta.sendsItsView)
        sendToUmami(host, pageViewEvent({ url: to.path, title: to.path }, currentVisit(websiteId)))
    })
  }
})
