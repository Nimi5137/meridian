import {describe,it,expect} from 'vitest';
import {affiliateApplicationSchema} from '../src/lib/affiliates/application';

const validApplication={
  partnerType:'creator',
  organizationName:null,
  websiteUrl:null,
  primaryChannelUrl:'https://www.youtube.com/@careercreator',
  additionalChannelUrls:['https://www.linkedin.com/in/careercreator'],
  audienceDescription:'I create practical career education for early-career professionals who are navigating their first job search and learning how to present their experience.',
  audienceRegions:['europe','north-america'],
  audienceSize:'1k-10k',
  monthlyTraffic:null,
  promotionMethods:['tutorials','newsletter'],
  promotionPlan:'I will publish an in-depth, clearly disclosed review explaining how Meridian helps users organise a career search, then share practical tutorials in my newsletter for people currently exploring a move.',
  contentExamples:['https://example.com/career-guide'],
  disclosureConfirmed:true,
  truthfulClaimsConfirmed:true,
  policyConfirmed:true,
};

describe('affiliate partner application profile',()=>{
  it('accepts a relevant partner application with optional reach metrics omitted',()=>{
    const result=affiliateApplicationSchema.safeParse({...validApplication,audienceSize:null});
    expect(result.success).toBe(true);
  });

  it('requires a public channel, audience context and a specific promotion plan',()=>{
    const result=affiliateApplicationSchema.safeParse({
      ...validApplication,
      primaryChannelUrl:'',
      audienceDescription:'Career advice.',
      promotionPlan:'I will share a link.',
    });
    expect(result.success).toBe(false);
  });

  it('rejects unsafe or malformed channel and portfolio URLs',()=>{
    expect(affiliateApplicationSchema.safeParse({...validApplication,primaryChannelUrl:'javascript:alert(1)'}).success).toBe(false);
    expect(affiliateApplicationSchema.safeParse({...validApplication,contentExamples:['not a url']}).success).toBe(false);
  });

  it('requires at least one audience region and at least one promotion format',()=>{
    expect(affiliateApplicationSchema.safeParse({...validApplication,audienceRegions:[]}).success).toBe(false);
    expect(affiliateApplicationSchema.safeParse({...validApplication,promotionMethods:[]}).success).toBe(false);
  });

  it('requires affiliate disclosure, truthful claims and policy commitments',()=>{
    expect(affiliateApplicationSchema.safeParse({...validApplication,disclosureConfirmed:false}).success).toBe(false);
    expect(affiliateApplicationSchema.safeParse({...validApplication,truthfulClaimsConfirmed:false}).success).toBe(false);
    expect(affiliateApplicationSchema.safeParse({...validApplication,policyConfirmed:false}).success).toBe(false);
  });

  it('does not require or accept payout account details as part of application data',()=>{
    const result=affiliateApplicationSchema.safeParse({...validApplication,bankAccount:'GB00TEST',cardNumber:'4111111111111111'});
    expect(result.success).toBe(true);
    if(result.success){
      expect('bankAccount' in result.data).toBe(false);
      expect('cardNumber' in result.data).toBe(false);
    }
  });
});
