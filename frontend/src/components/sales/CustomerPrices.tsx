import { useQuery } from '@tanstack/react-query'
import { priceListApi } from '@/api/wholesale'
import type { Customer } from '@/api/sales'

/** The chosen customer's price list. The server applies it to lines without a price, so forms must show the same. */
// eslint-disable-next-line react-refresh/only-export-components
export function useCustomerPrices(customer: Customer | null) {
  const q = useQuery({
    queryKey: ['customer-prices', customer?.id], enabled: !!customer, retry: 1,
    queryFn: () => priceListApi.forCustomer(customer!.id),
  })
  return {
    prices: customer ? q.data : null,
    ready: !customer || q.data !== undefined,
    loading: !!customer && q.data === undefined && q.isFetching,
    failed: !!customer && q.data === undefined && q.isError && !q.isFetching,
    retry: () => { void q.refetch() },
  }
}

export function PricesNotice({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  if (!failed) return null
  return (
    <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
      Could not load this customer’s prices, so the amounts here may be wrong.{' '}
      <button type="button" onClick={onRetry} className="font-medium underline">Try again</button>
    </p>
  )
}
