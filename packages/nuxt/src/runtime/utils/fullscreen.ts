/** Gives the full screen to the whole page, with what the host shows beside the slides. */
export function toggleFullscreen() {
  if (document.fullscreenElement)
    document.exitFullscreen()
  else
    document.documentElement.requestFullscreen()
}
