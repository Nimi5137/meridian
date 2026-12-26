import {describe,it,expect} from 'vitest';
import {commissionForEligibleRevenue,estimateMonthlyContribution,breakEvenSubscribers} from '../src/lib/affiliates/calculations';
describe('affiliate financial calculations',()=>{
 it('calculates configurable commissions in integer minor units',()=>{expect(commissionForEligibleRevenue(10000,2500)).toBe(2500);expect(commissionForEligibleRevenue(10000,1500)).toBe(1500);expect(commissionForEligibleRevenue(10000,0)).toBe(0);});
 it('estimates monthly contribution after VAT, processing, affiliate and AI costs',()=>{expect(estimateMonthlyContribution({priceMinor:2499,taxBps:2000,processingBps:1500,commissionBps:1500,aiCostMinor:200})).toBe(1196);});
 it('returns break-even subscribers or null when contribution is non-positive',()=>{expect(breakEvenSubscribers(100000,2500)).toBe(40);expect(breakEvenSubscribers(100000,0)).toBeNull();expect(breakEvenSubscribers(0,0)).toBe(0);});
 it('rejects invalid commission inputs',()=>{expect(()=>commissionForEligibleRevenue(-1,1500)).toThrow();expect(()=>commissionForEligibleRevenue(100,10001)).toThrow();});
});
