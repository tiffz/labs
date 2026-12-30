export interface Milestone {
  id: string;
  title: string;
  description: string;
  target: {
    currencyType?: 'love' | 'treats';
    amount?: number;
    jobLevel?: number;
    jobId?: string;
    thingId?: string;
  };
  icon: string;
  color: string;
}

export interface MilestoneGroup {
  id: string;
  name: string;
  description: string;
  icon: string;
  color: string;
  milestones: Milestone[];
}

// Love Milestones - Progressive love accumulation
const loveMilestones: Milestone[] = [
  {
    id: 'love_10',
    title: 'Noticed',
    description: 'Reach 10 love',
    target: {
      currencyType: 'love',
      amount: 10
    },
    icon: 'favorite',
    color: '#e8a1c4'
  },
  {
    id: 'love_100',
    title: 'Tolerated',
    description: 'Reach 100 love',
    target: {
      currencyType: 'love',
      amount: 100
    },
    icon: 'favorite',
    color: '#e8a1c4'
  },
  {
    id: 'love_1000',
    title: 'Sat Near',
    description: 'Reach 1,000 love',
    target: {
      currencyType: 'love',
      amount: 1000
    },
    icon: 'favorite',
    color: '#e8a1c4'
  },
  {
    id: 'love_10000',
    title: 'Sat On',
    description: 'Reach 10,000 love',
    target: {
      currencyType: 'love',
      amount: 10000
    },
    icon: 'favorite',
    color: '#e8a1c4'
  },
  {
    id: 'love_100000',
    title: 'Followed',
    description: 'Reach 100,000 love',
    target: {
      currencyType: 'love',
      amount: 100000
    },
    icon: 'favorite',
    color: '#e8a1c4'
  },
  {
    id: 'love_1000000',
    title: 'Slow Blink',
    description: 'Reach 1,000,000 love',
    target: {
      currencyType: 'love',
      amount: 1000000
    },
    icon: 'favorite',
    color: '#e8a1c4'
  }
];

// Treats Milestones - Progressive treat accumulation
const treatsMilestones: Milestone[] = [
  {
    id: 'treats_10',
    title: 'A Handful',
    description: 'Reach 10 treats',
    target: {
      currencyType: 'treats',
      amount: 10
    },
    icon: 'restaurant',
    color: '#f2b366'
  },
  {
    id: 'treats_100',
    title: 'A Drawer',
    description: 'Reach 100 treats',
    target: {
      currencyType: 'treats',
      amount: 100
    },
    icon: 'restaurant',
    color: '#f2b366'
  },
  {
    id: 'treats_1000',
    title: 'A Cupboard',
    description: 'Reach 1,000 treats',
    target: {
      currencyType: 'treats',
      amount: 1000
    },
    icon: 'restaurant',
    color: '#f2b366'
  },
  {
    id: 'treats_10000',
    title: 'A Garage',
    description: 'Reach 10,000 treats',
    target: {
      currencyType: 'treats',
      amount: 10000
    },
    icon: 'restaurant',
    color: '#f2b366'
  },
  {
    id: 'treats_100000',
    title: 'A Warehouse',
    description: 'Reach 100,000 treats',
    target: {
      currencyType: 'treats',
      amount: 100000
    },
    icon: 'restaurant',
    color: '#f2b366'
  },
  {
    id: 'treats_1000000',
    title: 'A Port',
    description: 'Reach 1,000,000 treats',
    target: {
      currencyType: 'treats',
      amount: 1000000
    },
    icon: 'restaurant',
    color: '#f2b366'
  }
];

// Career Milestones - Progressive job advancement
const careerMilestones: Milestone[] = [
  {
    id: 'first_job',
    title: 'First Day',
    description: 'Get your first job',
    target: {
      jobId: 'box_factory'
    },
    icon: 'work',
    color: '#7db8e8'
  },
  {
    id: 'first_promotion',
    title: 'Moving Up',
    description: 'Get promoted',
    target: {
      jobLevel: 2
    },
    icon: 'work',
    color: '#7db8e8'
  },
  {
    id: 'job_level_5',
    title: 'Has a Mug',
    description: 'Reach level 5 in any job',
    target: {
      jobLevel: 5
    },
    icon: 'work',
    color: '#7db8e8'
  },
  {
    id: 'job_level_10',
    title: 'Has a Window',
    description: 'Reach level 10 in any job',
    target: {
      jobLevel: 10
    },
    icon: 'work',
    color: '#7db8e8'
  },
  {
    id: 'job_level_13',
    title: 'Has a Portrait',
    description: 'Reach level 13 in any job',
    target: {
      jobLevel: 13
    },
    icon: 'work',
    color: '#7db8e8'
  },
];

// Shopping Milestones - Progressive purchase achievements
const shoppingMilestones: Milestone[] = [
  {
    id: 'first_food_bowl',
    title: 'Decorative',
    description: 'Buy a bowl',
    target: {
      thingId: 'ceramic_bowl'
    },
    icon: 'shopping_cart',
    color: '#98d9a3'
  },
  {
    id: 'first_box',
    title: 'Fits',
    description: 'Buy a cardboard box',
    target: {
      thingId: 'cardboard_box'
    },
    icon: 'shopping_cart',
    color: '#98d9a3'
  },
];

export const milestoneGroups: MilestoneGroup[] = [
  {
    id: 'love_milestones',
    name: 'Love Milestones',
    description: 'Progressive achievements for accumulating love',
    icon: 'favorite',
    color: '#e8a1c4',
    milestones: loveMilestones
  },
  {
    id: 'treats_milestones',
    name: 'Treats Milestones', 
    description: 'Progressive achievements for accumulating treats',
    icon: 'restaurant',
    color: '#f2b366',
    milestones: treatsMilestones
  },
  {
    id: 'career_milestones',
    name: 'Career Milestones',
    description: 'Progressive achievements for job advancement',
    icon: 'work',
    color: '#7db8e8',
    milestones: careerMilestones
  },
  {
    id: 'shopping_milestones',
    name: 'Shopping Milestones',
    description: 'Progressive achievements for purchasing items',
    icon: 'shopping_cart',
    color: '#98d9a3',
    milestones: shoppingMilestones
  }
];

// Get all milestones flattened for compatibility with existing merit system
export const allMilestones: Milestone[] = milestoneGroups.flatMap(group => group.milestones);