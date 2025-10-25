export function roundToCents(value: number): number {
  return Math.round(value)
}

export function formatCurrency(amountCents: number, currency: string): string {
  return (amountCents / 100).toLocaleString('en-US', {
    style: 'currency',
    currency,
  })
}
