import type { z } from 'zod'

/** The data properties of a schema, as `event.property: type`, unions and optional values unwrapped. */
export function propertyTypes(schema: z.ZodType, at: string): string[] {
  const def = (schema as unknown as { _zod: { def: { type: string, options?: z.ZodType[], shape?: Record<string, z.ZodType>, innerType?: z.ZodType } } })._zod.def
  if (def.type === 'union')
    return def.options!.flatMap(option => propertyTypes(option, at))
  if (def.type === 'object')
    return Object.entries(def.shape!).flatMap(([key, value]) => propertyTypes(value, `${at}.${key}`))
  if (def.type === 'optional')
    return propertyTypes(def.innerType!, at)
  return [`${at}: ${def.type}`]
}
