import { useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Tag, X } from 'lucide-react'
import { marketingApi } from '@/api/crm'
import { useAuthStore } from '@/stores/authStore'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { getErrorMessage, money } from '@/utils/format'

export interface Rewards { couponCode: string; couponDiscount: number; points: number; pointsValue: number }
export const noRewards: Rewards = { couponCode: '', couponDiscount: 0, points: 0, pointsValue: 0 }

interface LoyaltySettings { enabled?: boolean; point_value?: number; min_redeem?: number }

/**
 * Coupon code and loyalty points for a sale. The amounts shown are a preview;
 * the server checks the code and the points again when the sale is saved.
 */
export function RewardsFields({ amount, customerPoints, hasCustomer, value, onChange, compact }: {
  amount: number; customerPoints: number; hasCustomer: boolean; value: Rewards; onChange: (r: Rewards) => void; compact?: boolean
}) {
  const business = useAuthStore((s) => s.currentBusiness)
  const loyalty = ((business?.settings as Record<string, unknown> | undefined)?.loyalty ?? {}) as LoyaltySettings
  const pointValue = Number(loyalty.point_value ?? 1)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')

  const check = useMutation({
    mutationFn: (c: string) => marketingApi.checkCoupon(c, amount),
    onSuccess: (r) => { setError(''); onChange({ ...value, couponCode: r.data.code, couponDiscount: r.data.discount }) },
    onError: (e: unknown) => { setError(getErrorMessage(e, 'That code does not work.')); onChange({ ...value, couponCode: '', couponDiscount: 0 }) },
  })

  // The basket changed: a percent coupon is worth a different amount now.
  useEffect(() => {
    if (value.couponCode && amount > 0) check.mutate(value.couponCode)
    if (value.couponCode && amount <= 0) onChange({ ...value, couponDiscount: 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount])

  // A different customer: their points are not this customer's.
  useEffect(() => {
    if (value.points > customerPoints) onChange({ ...value, points: 0, pointsValue: 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerPoints])

  const setPoints = (raw: string) => {
    const p = Math.max(0, Math.min(Math.floor(Number(raw) || 0), customerPoints))
    onChange({ ...value, points: p, pointsValue: Math.round(p * pointValue * 100) / 100 })
  }
  const showPoints = loyalty.enabled && hasCustomer && customerPoints > 0

  return (
    <div className={compact ? 'space-y-2' : 'space-y-4'}>
      {value.couponCode ? (
        <div className="flex items-center justify-between rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
          <span className="flex items-center gap-2"><Tag className="h-4 w-4" aria-hidden="true" /> {value.couponCode}: -{money(value.couponDiscount)}</span>
          <button type="button" aria-label="Remove coupon" className="rounded p-1 hover:bg-green-100"
                  onClick={() => { setCode(''); onChange({ ...value, couponCode: '', couponDiscount: 0 }) }}><X className="h-4 w-4" /></button>
        </div>
      ) : (
        <form className="flex items-start gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim()) check.mutate(code.trim()) }}>
          <div className="flex-1">
            <Input aria-label="Coupon code" placeholder="Coupon code" value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setError('') }} error={error || undefined} />
          </div>
          <Button type="submit" variant="secondary" loading={check.isPending} disabled={!code.trim() || amount <= 0}>Apply</Button>
        </form>
      )}
      {showPoints && (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="text-gray-500">Use points <span className="text-xs">({customerPoints.toLocaleString()} available)</span></span>
          <div className="flex items-center gap-2">
            {value.pointsValue > 0 && <span className="text-green-700">-{money(value.pointsValue)}</span>}
            <div className="w-24"><Input type="number" min="0" max={customerPoints} step="1" aria-label="Points to use" value={value.points || ''} onChange={(e) => setPoints(e.target.value)} /></div>
          </div>
        </div>
      )}
    </div>
  )
}
