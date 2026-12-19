export interface BillingSubscriptionEntitlement {
  status: string;
  price_id: string;
  current_period_end?: string | null;
}

export function hasPaidAiEntitlement(
  subscriptions: BillingSubscriptionEntitlement[],
  configuredPriceIds: string[],
  now: Date | number = Date.now(),
): boolean {
  const nowMs = typeof now === 'number' ? now : now.getTime();
  return subscriptions.some((subscription) => {
    if (!['active', 'trialing'].includes(subscription.status)) return false;
    if (!configuredPriceIds.includes(subscription.price_id)) return false;
    if (!subscription.current_period_end) return false;
    const periodEnd = Date.parse(subscription.current_period_end);
    return Number.isFinite(periodEnd) && periodEnd > nowMs;
  });
}
