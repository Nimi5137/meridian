import {describe,it,expect} from 'vitest';
import {affiliateApplicationSchema} from '../src/lib/affiliates/application';
import {countryOptions,isIsoCountryCode,isoCountryCodes} from '../src/lib/countries';
import {buildSocialProfileUrl,parseAdditionalChannelLines} from '../src/lib/affiliates/social-profiles';

const validApplication={
  partnerType:'creator',
  legalName:'Alex Creator',
  contactEmail:'alex@example.com',
  phoneNumber:'+36 30 123 4567',
  primaryChannelPlatform:'youtube',
  primaryChannelHandle:'careercreator',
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

  it('requires a legal name, contact email and international phone number',()=>{
    expect(affiliateApplicationSchema.safeParse({...validApplication,legalName:''}).success).toBe(false);
    expect(affiliateApplicationSchema.safeParse({...validApplication,contactEmail:'not-an-email'}).success).toBe(false);
    expect(affiliateApplicationSchema.safeParse({...validApplication,phoneNumber:'12345'}).success).toBe(false);
  });

  it('normalizes contact email and phone number before storage',()=>{
    const result=affiliateApplicationSchema.safeParse({...validApplication,contactEmail:'ALEX@EXAMPLE.COM',phoneNumber:'+36 (30) 123-4567'});
    expect(result.success).toBe(true);
    if(result.success){
      expect(result.data.contactEmail).toBe('alex@example.com');
      expect(result.data.phoneNumber).toBe('+36301234567');
    }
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


describe('affiliate social profile handles',()=>{
  it('turns supported @handles into canonical HTTPS profile URLs',()=>{
    expect(buildSocialProfileUrl('instagram','@careercreator')).toBe('https://www.instagram.com/careercreator/');
    expect(buildSocialProfileUrl('youtube','@careercreator')).toBe('https://www.youtube.com/@careercreator');
    expect(buildSocialProfileUrl('linkedin','careercreator')).toBe('https://www.linkedin.com/in/careercreator/');
    expect(buildSocialProfileUrl('x','careercreator')).toBe('https://x.com/careercreator');
  });

  it('accepts a pasted HTTPS link only when it belongs to the selected platform',()=>{
    expect(buildSocialProfileUrl('instagram','https://www.instagram.com/careercreator/')).toBe('https://www.instagram.com/careercreator/');
    expect(buildSocialProfileUrl('instagram','https://example.com/careercreator')).toBeNull();
    expect(buildSocialProfileUrl('website','https://example.com/careercreator')).toBe('https://example.com/careercreator');
    expect(buildSocialProfileUrl('website','javascript:alert(1)')).toBeNull();
  });

  it('parses additional channels as platform tags or complete HTTPS links',()=>{
    expect(parseAdditionalChannelLines('Instagram: @careercreator\\nLinkedIn: careercreator\\nhttps://example.com/articles'))
      .toEqual([
        'https://www.instagram.com/careercreator/',
        'https://www.linkedin.com/in/careercreator/',
        'https://example.com/articles',
      ]);
    expect(parseAdditionalChannelLines('@careercreator')).toBeNull();
    expect(parseAdditionalChannelLines('UnknownNetwork: @careercreator')).toBeNull();
  });
});

describe('affiliate residence country selector',()=>{
  it('offers the complete ISO 3166-1 alpha-2 list as alphabetized country names',()=>{
    expect(isoCountryCodes).toHaveLength(249);
    expect(countryOptions.find(country=>country.value==='HU')?.label).toBe('Hungary');
    expect(countryOptions.find(country=>country.value==='GB')?.label).toBe('United Kingdom');
    expect(countryOptions.find(country=>country.value==='US')?.label).toBe('United States');
    expect(countryOptions.map(country=>country.label)).toEqual(
      [...countryOptions.map(country=>country.label)].sort((a,b)=>a.localeCompare(b,'en')),
    );
  });

  it('accepts only uppercase ISO country codes for registration',()=>{
    expect(isIsoCountryCode('HU')).toBe(true);
    expect(isIsoCountryCode('US')).toBe(true);
    expect(isIsoCountryCode('ZZ')).toBe(false);
    expect(isIsoCountryCode('hu')).toBe(false);
    expect(isIsoCountryCode('+36')).toBe(false);
  });
});
