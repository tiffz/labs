/**
 * The Kimberly System - Adjective Generators
 * 
 * Functions for generating descriptive adjectives, organized by theme.
 */

import { pick } from './core';

// Evil/villainous adjectives
const evilAdjectives = [
  'sinister', 'malevolent', 'wicked', 'cruel', 'ruthless', 'tyrannical', 'corrupted',
  'vicious', 'merciless', 'treacherous', 'vengeful', 'sadistic', 'manipulative',
  'cold-blooded', 'heartless', 'nefarious', 'malicious', 'devious', 'calculating'
];

/**
 * Generates an evil/villainous adjective
 * Example: "evil" → "sinister", "malevolent", "wicked"
 */
export function evil(): string {
  return pick(evilAdjectives);
}
