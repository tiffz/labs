export interface Award {
  id: string;
  title: string;
  description: string;
  /** Shown until you earn it. */
  hint: string;
  type: 'special_action' | 'hidden_discovery' | 'secret_interaction';
  target?: {
    actionType?: 'nose_click' | 'happy_jump' | 'ear_wiggle' | 'cheek_pet';
    count?: number;
  };
  icon: string;
  color: string;
  isSecret: boolean; // Awards are hidden until unlocked
}

export const gameAwards: Award[] = [
  {
    id: 'boop_achievement',
    title: 'Boop',
    description: 'Touch the nose once.',
    hint: 'Front and center.',
    type: 'special_action',
    target: {
      actionType: 'nose_click',
      count: 1
    },
    icon: 'touch_app',
    color: '#ff9ec7',
    isSecret: true
  },
  {
    id: 'happy_jump_achievement',
    title: 'A Hop',
    description: 'Your cat hopped.',
    hint: 'All four paws off the floor.',
    type: 'special_action', 
    target: {
      actionType: 'happy_jump',
      count: 1
    },
    icon: 'celebration',
    color: '#4fc3f7',
    isSecret: true
  },
  {
    id: 'ear_whisperer_achievement',
    title: 'Behind the Ear',
    description: 'Touch the ears 10 times.',
    hint: 'The pointy parts.',
    type: 'special_action',
    target: {
      actionType: 'ear_wiggle',
      count: 10
    },
    icon: 'hearing',
    color: '#9c27b0',
    isSecret: true
  },
  {
    id: 'cheek_masseur_achievement',
    title: 'The Good Cheek',
    description: 'Pet the cheeks 25 times.',
    hint: 'Next to the whiskers.',
    type: 'special_action',
    target: {
      actionType: 'cheek_pet',
      count: 25
    },
    icon: 'spa',
    color: '#66bb6a',
    isSecret: true
  }
];
