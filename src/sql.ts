export function sql(strings: TemplateStringsArray, ...values: unknown[]): string {
  const text = strings.reduce((acc, part, index) => {
    const value = index < values.length ? String(values[index]) : ''
    return acc + part + value
  }, '')
  return text
}
