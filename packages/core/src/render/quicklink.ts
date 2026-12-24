/** "Pressé·e ? Ce qui a changé" gives the prefix "Pressé·e ?" and the label "Ce qui a changé"; none without " ? ". */
export function quicklinkParts(text: string): { prefix: string, label: string } | null {
  const idx = text.indexOf(' ? ')
  if (idx === -1)
    return null
  return { prefix: text.slice(0, idx + 2), label: text.slice(idx + 3) }
}
