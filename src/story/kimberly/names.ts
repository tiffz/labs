/**
 * The Kimberly System - Name Generators
 * 
 * Functions for generating character names, organized by style and gender.
 */

import { pick } from './core';

// Modern common names
const modernFemaleNames = [
  'Kimberly', 'Emma', 'Olivia', 'Sophia', 'Isabella', 'Mia', 'Charlotte', 'Amelia',
  'Harper', 'Evelyn', 'Abigail', 'Emily', 'Elizabeth', 'Sofia', 'Avery', 'Ella'
];

const modernMaleNames = [
  'Liam', 'Noah', 'Oliver', 'James', 'Elijah', 'William', 'Henry', 'Lucas',
  'Benjamin', 'Theodore', 'Jack', 'Alexander', 'Owen', 'Sebastian', 'Michael', 'Daniel'
];

// Fantasy/literary names
const fantasyFemaleNames = [
  'Aria', 'Seraphina', 'Celestia', 'Aurora', 'Elara', 'Lyra', 'Thalia', 'Calliope',
  'Isolde', 'Morgana', 'Rowena', 'Guinevere', 'Ophelia', 'Cordelia', 'Rosalind', 'Portia'
];

const fantasyMaleNames = [
  'Orion', 'Cassius', 'Lysander', 'Evander', 'Thaddeus', 'Silas', 'Atticus', 'Magnus',
  'Lucian', 'Adrian', 'Jasper', 'Sebastian', 'Dorian', 'Tristan', 'Alaric', 'Caspian'
];

// Gender-neutral names
const neutralNames = [
  'Alex', 'Jordan', 'Taylor', 'Morgan', 'Casey', 'Riley', 'Avery', 'Quinn',
  'Sage', 'River', 'Phoenix', 'Rowan', 'Charlie', 'Sam', 'Jamie', 'Drew'
];

/**
 * Generates a modern, common female name
 * Example: "Kimberly"
 */
export function Kimberly(): string {
  return pick(modernFemaleNames);
}

/**
 * Generates a modern, common male name
 * Example: "Liam"
 */
export function Liam(): string {
  return pick(modernMaleNames);
}

/**
 * Generates a fantasy/literary female name
 * Example: "Aria"
 */
export function Aria(): string {
  return pick(fantasyFemaleNames);
}

/**
 * Generates a fantasy/literary male name
 * Example: "Cassius"
 */
export function Cassius(): string {
  return pick(fantasyMaleNames);
}

/**
 * Generates a gender-neutral name
 * Example: "Alex"
 */
export function Alex(): string {
  return pick(neutralNames);
}
