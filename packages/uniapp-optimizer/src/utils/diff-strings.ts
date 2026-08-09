export function diffStrings(strA: string, strB: string) {
  const lenA = strA.length
  const lenB = strB.length

  let prefixLength = 0
  while (prefixLength < lenA && prefixLength < lenB && strA[prefixLength] === strB[prefixLength]) {
    prefixLength++
  }

  let suffixLength = 0
  while (
    suffixLength < lenA - prefixLength
    && suffixLength < lenB - prefixLength
    && strA[lenA - 1 - suffixLength] === strB[lenB - 1 - suffixLength]
  ) {
    suffixLength++
  }

  return {
    prefix: strA.slice(0, prefixLength),
    suffix: strA.slice(lenA - suffixLength),
    diffA: strA.slice(prefixLength, lenA - suffixLength),
    diffB: strB.slice(prefixLength, lenB - suffixLength),
    start: prefixLength,
    endA: lenA - suffixLength,
    endB: lenB - suffixLength,
  }
}
