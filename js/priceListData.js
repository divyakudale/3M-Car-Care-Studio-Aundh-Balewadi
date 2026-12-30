// Official 3M Car Care Studio Aundh-Balewadi Price List from Price_List_2a005a13.pdf.
// All amounts converted to integer paise (INR * 100).

function seg(small, medium, large, xlarge) {
  return {
    SMALL: Math.round(small * 100),
    MEDIUM: Math.round(medium * 100),
    LARGE: Math.round(large * 100),
    XLARGE: Math.round(xlarge * 100),
  };
}

function p(rupees) {
  return Math.round(rupees * 100);
}

export const OFFICIAL_PRICE_LIST_VERSION = 2;

export const OFFICIAL_SERVICES_CATALOG = [
  // Interior Treatment (Page 1)
  { name: 'Int - Premium', category: 'Interior', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(2100, 2800, 3500, 4200), isActive: true },
  { name: 'Int - Premium Plus', category: 'Interior', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(3500, 4500, 5500, 6500), isActive: true },
  { name: 'Int - Antibacterial', category: 'Interior', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(2800, 3600, 4900, 6000), isActive: true },
  { name: 'Int - Antibacterial Plus', category: 'Interior', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(4000, 5100, 6900, 8400), isActive: true },

  // Exterior Treatment (Page 1)
  { name: 'Exterior - UV', category: 'Exterior', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(1600, 1800, 2100, 2400), isActive: true },
  { name: 'Gloss Boost Neo', category: 'Exterior', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(8800, 11600, 13800, 15400), isActive: true },
  { name: 'Gloss Boost', category: 'Exterior', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(12000, 14000, 16500, 18000), isActive: true },
  { name: 'Paint Sealant Advance', category: 'Exterior', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(6200, 8100, 10000, 11900), isActive: true },

  // Glass, Cleaning & Exterior Special (Page 1)
  { name: 'Ceramic Glass Shield (New)', category: 'Glass', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(2700, 3100, 3500, 3800), isActive: true },
  { name: 'Ceramic Glass Shield (Old)', category: 'Glass', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(5000, 5500, 6000, 6500), isActive: true },
  { name: 'Glass Polish Front', category: 'Glass', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(1500, 1800, 2000, 2200), isActive: true },
  { name: 'Glass Polish F + R', category: 'Glass', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(2900, 3000, 3500, 4000), isActive: true },
  { name: 'Carpet Vacuuming & Cleaning', category: 'Interior', itemKind: 'SERVICE', pricingType: 'FIXED', basePrice: p(200), segmentPrices: seg(200, 200, 200, 200), isActive: true },
  { name: '1 Seat Cleaning', category: 'Interior', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(300, 500, 500, 500), isActive: true },
  { name: 'Exterior - Superb', category: 'Exterior', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(4000, 5000, 6000, 6500), isActive: true },
  { name: 'Ext - Alloy Wheel Cleaning', category: 'Exterior', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(1400, 1400, 1600, 1600), isActive: true },
  { name: 'Exterior - Trizact', category: 'Exterior', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(0, 13700, 15600, 17800), isActive: true },

  // Anti-Rust Coating, Engine & Products (Page 1)
  { name: 'Anti-Rust Coating 2Y', category: 'Anti-Rust', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(2500, 3100, 4300, 4600), isActive: true },
  { name: 'Anti-Rust Coating 5Y', category: 'Anti-Rust', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(5100, 5900, 7100, 7400), isActive: true },
  { name: 'Silencer Coating', category: 'Anti-Rust', itemKind: 'SERVICE', pricingType: 'FIXED', basePrice: p(1500), segmentPrices: seg(1500, 1500, 1500, 1500), isActive: true },
  { name: 'Rodent Coating', category: 'Anti-Rust', itemKind: 'SERVICE', pricingType: 'FIXED', basePrice: p(1400), segmentPrices: seg(1400, 1400, 1400, 1400), isActive: true },
  { name: 'HRS', category: 'Exterior', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(2000, 2000, 2300, 2600), isActive: true },
  { name: '3M Nomad Mats', category: 'Product', itemKind: 'PRODUCT', pricingType: 'PER_SQFT', basePrice: p(400), segmentPrices: seg(0, 0, 0, 0), isActive: true },
  { name: '5 Point Correction', category: 'Exterior', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(600, 700, 800, 900), isActive: true },
  { name: 'A/C Vent Cleaning - Front', category: 'Interior', itemKind: 'SERVICE', pricingType: 'FIXED', basePrice: p(1600), segmentPrices: seg(1600, 1600, 1600, 1600), isActive: true },
  { name: 'A/C Vent Cleaning - F & R', category: 'Interior', itemKind: 'SERVICE', pricingType: 'FIXED', basePrice: p(2800), segmentPrices: seg(2800, 2800, 2800, 2800), isActive: true },

  // Wash & Combo Package (Page 1)
  { name: 'Wash (Mon to Fri)', category: 'Wash', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(500, 600, 700, 800), isActive: true },
  { name: 'Wash (Sat to Sun)', category: 'Wash', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(700, 800, 1000, 1200), isActive: true },
  { name: 'Exterior - Superb & Interior Premium Combo', category: 'Combo', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(6000, 7000, 7500, 8500), isActive: true },

  // Ceramic & Graphene Coatings (Page 2)
  { name: 'Ceramic Classic', category: 'Ceramic', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(14000, 16000, 18000, 20000), isActive: true },
  { name: 'Ceramic Coating', category: 'Ceramic', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(20000, 23000, 26000, 29000), isActive: true },
  { name: 'Graphene Shield Coating (Tier 1)', category: 'Graphene', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(24000, 27000, 31000, 34000), isActive: true },
  { name: 'Graphene Shield Coating (Tier 2)', category: 'Graphene', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(32000, 37000, 42000, 47000), isActive: true },

  // Paint Protection Film (Page 2)
  { name: 'PPF 50 Gloss - 5 Years', category: 'PPF', itemKind: 'SERVICE', pricingType: 'PER_SQFT', basePrice: p(590), segmentPrices: seg(0, 0, 0, 0), isActive: true },
  { name: 'PPF 100 Gloss - 7 Years', category: 'PPF', itemKind: 'SERVICE', pricingType: 'PER_SQFT', basePrice: p(725), segmentPrices: seg(0, 0, 0, 0), isActive: true },
  { name: 'PPF 150 Gloss - 10 Years', category: 'PPF', itemKind: 'SERVICE', pricingType: 'PER_SQFT', basePrice: p(1200), segmentPrices: seg(0, 0, 0, 0), isActive: true },
  { name: 'PPF Matte Finish - 10 Years', category: 'PPF', itemKind: 'SERVICE', pricingType: 'PER_SQFT', basePrice: p(1000), segmentPrices: seg(0, 0, 0, 0), isActive: true },

  // CR 70 Sunfilm — Crystalline Solar Film (Page 2)
  { name: 'CR 70 Front', category: 'Sunfilm', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(12600, 13700, 14200, 15200), isActive: true },
  { name: 'CR 70 Front + 4W', category: 'Sunfilm', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(32600, 35700, 37800, 41200), isActive: true },
  { name: 'CR 70 Rear', category: 'Sunfilm', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(9800, 10400, 11200, 12400), isActive: true },
  { name: 'CR 70 Rear + 4W', category: 'Sunfilm', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(27800, 30400, 31500, 34600), isActive: true },
  { name: 'CR 70 Full Car', category: 'Sunfilm', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(42400, 46100, 49000, 53600), isActive: true },
  { name: 'CR 70 Single Window', category: 'Sunfilm', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(5000, 5500, 5900, 6500), isActive: true },

  // IM 70 Sunfilm (Page 2)
  { name: 'IM 70 Front', category: 'Sunfilm', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(7000, 7500, 8000, 8500), isActive: true },
  { name: 'IM 70 Front + 4W', category: 'Sunfilm', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(19000, 19500, 20000, 20500), isActive: true },
  { name: 'IM 70 Rear', category: 'Sunfilm', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(5000, 5000, 5000, 5000), isActive: true },
  { name: 'IM 70 Rear + 4W', category: 'Sunfilm', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(17000, 17000, 17000, 17000), isActive: true },
  { name: 'IM 70 Full Car', category: 'Sunfilm', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(24000, 24500, 25000, 25500), isActive: true },
  { name: 'IM 70 Single Window', category: 'Sunfilm', itemKind: 'SERVICE', pricingType: 'PER_SEGMENT', basePrice: 0, segmentPrices: seg(3000, 3000, 3000, 3000), isActive: true },
];
