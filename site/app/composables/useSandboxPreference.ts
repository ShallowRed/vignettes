import type { Ref } from 'vue'
import { ref, watch } from 'vue'
import { readSandbox, writeSandbox } from '../utils/sandbox-storage'

/** A choice on or off of the sandbox, kept in this browser. `initial` holds until the person makes it. */
export function useSandboxPreference(name: string, initial: boolean): Ref<boolean> {
  const stored = import.meta.client ? readSandbox(name) : null
  const on = ref(stored ? stored === 'true' : initial)
  watch(on, value => writeSandbox(name, String(value)))
  return on
}
