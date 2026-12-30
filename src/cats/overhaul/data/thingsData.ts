export interface ThingData {
  id: string;
  name: string;
  description: string;
  icon: string; // Material Design icon name
  category: 'feeding' | 'environment';
  basePrice: number; // Base price in treats
  /** Each one costs this many times the last. Steep, because every one of them stands in the room. */
  priceMultiplier: number;
  /** Each one after the first makes all of them this much better. */
  extraMultiplier: number;
  effectType: 'love_per_treat' | 'treat_consumption_rate' | 'auto_love_rate';
  baseEffect: number; // Base effect value
}

export const thingsData: ThingData[] = [
  // Feeding category - improve treat to love conversion
  {
    id: 'ceramic_bowl',
    name: 'Ceramic Bowl',
    description: 'Holds treats.',
    icon: 'dining',
    category: 'feeding',
    basePrice: 15,
    priceMultiplier: 8,
    extraMultiplier: 1.8,
    effectType: 'treat_consumption_rate',
    baseEffect: 1, // +1 treat consumed per feeding action
  },
  {
    id: 'slow_feeder',
    name: 'Slow Feeder',
    description: 'A maze with dinner in it.',
    icon: 'schedule',
    category: 'feeding',
    basePrice: 50,
    priceMultiplier: 12,
    extraMultiplier: 1.8,
    effectType: 'love_per_treat',
    baseEffect: 1, // +1 love per treat
  },
  {
    id: 'automatic_dispenser',
    name: 'Treat Dispenser',
    description: 'Never late.',
    icon: 'precision_manufacturing',
    category: 'feeding',
    basePrice: 200,
    priceMultiplier: 12,
    extraMultiplier: 1.8,
    effectType: 'love_per_treat',
    baseEffect: 2, // +2 love per treat
  },

  // Environment category - generate automatic love
  {
    id: 'cardboard_box',
    name: 'Cardboard Box',
    description: 'You know this box.',
    icon: 'inventory_2',
    category: 'environment',
    basePrice: 25,
    priceMultiplier: 2.2,
    extraMultiplier: 1.25,
    effectType: 'auto_love_rate',
    baseEffect: 1, // +1 love/sec
  },
  {
    id: 'cat_tree',
    name: 'Cat Tree',
    description: 'Beige. Carpeted. Enormous.',
    icon: 'nature',
    category: 'environment',
    basePrice: 100,
    priceMultiplier: 12,
    extraMultiplier: 1.8,
    effectType: 'auto_love_rate',
    baseEffect: 2.0, // +2 love/sec
  },
  {
    id: 'heated_bed',
    name: 'Heated Bed',
    description: 'Warmer than yours.',
    icon: 'hotel',
    category: 'environment',
    basePrice: 300,
    priceMultiplier: 12,
    extraMultiplier: 1.8,
    effectType: 'auto_love_rate',
    baseEffect: 5.0, // +5 love/sec
  },
  {
    id: 'window_perch',
    name: 'Window Perch',
    description: 'Birds, mostly.',
    icon: 'window',
    category: 'environment',
    basePrice: 75,
    priceMultiplier: 12,
    extraMultiplier: 1.8,
    effectType: 'auto_love_rate',
    baseEffect: 1.5, // +1.5 love/sec
  },
  {
    id: 'catnip_garden',
    name: 'Catnip Garden',
    description: 'Legal.',
    icon: 'eco',
    category: 'environment',
    basePrice: 150,
    priceMultiplier: 12,
    extraMultiplier: 1.8,
    effectType: 'auto_love_rate',
    baseEffect: 3.0, // +3 love/sec
  },
];

export const getThingPrice = (thing: ThingData, currentQuantity: number): number => {
  // Calculate price based on quantity owned using compound growth formula
  return Math.floor(thing.basePrice * Math.pow(thing.priceMultiplier, currentQuantity));
};

export const getThingTotalEffect = (thing: ThingData, quantity: number): number =>
  quantity > 0 ? thing.baseEffect * quantity * thing.extraMultiplier ** (quantity - 1) : 0;

export const getThingsByCategory = (category: 'feeding' | 'environment'): ThingData[] => {
  return thingsData.filter(thing => thing.category === category);
}; 