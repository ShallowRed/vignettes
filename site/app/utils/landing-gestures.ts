import type { Component } from 'vue'
import Agent from '../components/landing/gesture/Agent.vue'
import Components from '../components/landing/gesture/Components.vue'
import Pdf from '../components/landing/gesture/Pdf.vue'
import Present from '../components/landing/gesture/Present.vue'
import Publish from '../components/landing/gesture/Publish.vue'
import Shared from '../components/landing/gesture/Shared.vue'
import Theme from '../components/landing/gesture/Theme.vue'
import Write from '../components/landing/gesture/Write.vue'

/** The gestures a line of `::landing-row` names in `gesture`: a component that takes `active`, with the props that set it. */
export const LANDING_GESTURES: Record<string, { is: Component, props?: Record<string, unknown> }> = {
  agent: { is: Agent },
  chart: { is: Components, props: { kind: 'chart' } },
  diagram: { is: Components, props: { kind: 'diagram' } },
  pdf: { is: Pdf },
  present: { is: Present },
  publish: { is: Publish },
  screen: { is: Components, props: { kind: 'screen' } },
  shared: { is: Shared },
  theme: { is: Theme },
  write: { is: Write },
}
