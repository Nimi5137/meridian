import {z} from 'zod';

export const partnerTypes = [
  {value:'creator',label:'Content creator'},
  {value:'publisher',label:'Publisher / blogger'},
  {value:'educator',label:'Educator / coach'},
  {value:'community',label:'Community leader'},
  {value:'agency',label:'Agency / consultancy'},
  {value:'career-services',label:'Career services professional'},
  {value:'integrator',label:'Technology / integration partner'},
  {value:'other',label:'Other'},
] as const;

export const promotionMethods = [
  {value:'editorial',label:'Editorial articles and reviews'},
  {value:'tutorials',label:'Tutorials and educational content'},
  {value:'social',label:'Social media posts and short-form video'},
  {value:'newsletter',label:'Email newsletter'},
  {value:'podcast',label:'Podcast / video channel'},
  {value:'courses',label:'Courses, workshops and events'},
  {value:'community',label:'Online community'},
  {value:'paid-media',label:'Paid media (with clear disclosure)'},
  {value:'other',label:'Other'},
] as const;

export const audienceRegions = [
  {value:'worldwide',label:'Worldwide / global'},
  {value:'europe',label:'Europe'},
  {value:'north-america',label:'North America'},
  {value:'latin-america',label:'Latin America'},
  {value:'asia-pacific',label:'Asia-Pacific'},
  {value:'middle-east-africa',label:'Middle East and Africa'},
  {value:'uk-ireland',label:'United Kingdom and Ireland'},
  {value:'other',label:'Other / mixed'},
] as const;

export const audienceSizeRanges = [
  {value:'under-1k',label:'Under 1,000'},
  {value:'1k-10k',label:'1,000–10,000'},
  {value:'10k-50k',label:'10,000–50,000'},
  {value:'50k-250k',label:'50,000–250,000'},
  {value:'250k-1m',label:'250,000–1 million'},
  {value:'over-1m',label:'Over 1 million'},
  {value:'not-tracked',label:'Not tracked / prefer not to say'},
] as const;

export const trafficRanges = [
  {value:'under-1k',label:'Under 1,000'},
  {value:'1k-10k',label:'1,000–10,000'},
  {value:'10k-50k',label:'10,000–50,000'},
  {value:'50k-250k',label:'50,000–250,000'},
  {value:'over-250k',label:'Over 250,000'},
  {value:'not-tracked',label:'Not tracked / not applicable'},
] as const;

const webUrl = z.string().trim().url().max(500).refine(value => /^https?:\/\//i.test(value), 'Use a full http or https link.');

export const affiliateApplicationSchema = z.object({
  partnerType: z.enum(partnerTypes.map(item => item.value) as [string, ...string[]]),
  organizationName: z.string().trim().max(120).nullable().optional(),
  websiteUrl: webUrl.nullable().optional(),
  primaryChannelUrl: webUrl,
  additionalChannelUrls: z.array(webUrl).max(8),
  audienceDescription: z.string().trim().min(40).max(1200),
  audienceRegions: z.array(z.enum(audienceRegions.map(item => item.value) as [string, ...string[]])).min(1).max(8),
  audienceSize: z.enum(audienceSizeRanges.map(item => item.value) as [string, ...string[]]).nullable().optional(),
  monthlyTraffic: z.enum(trafficRanges.map(item => item.value) as [string, ...string[]]).nullable().optional(),
  promotionMethods: z.array(z.enum(promotionMethods.map(item => item.value) as [string, ...string[]])).min(1).max(9),
  promotionPlan: z.string().trim().min(50).max(1800),
  contentExamples: z.array(webUrl).max(5),
  disclosureConfirmed: z.literal(true),
  truthfulClaimsConfirmed: z.literal(true),
  policyConfirmed: z.literal(true),
});

export type AffiliateApplicationProfile = z.infer<typeof affiliateApplicationSchema>;
