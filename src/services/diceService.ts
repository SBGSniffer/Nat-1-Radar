import { DiceRoll } from '@dice-roller/rpg-dice-roller';

export interface DiceResult {
  formula: string;
  total: number;
  breakdown: string;
}

export function rollDice(formula: string): DiceResult {
  const result = new DiceRoll(formula);
  return {
    formula,
    total: result.total,
    breakdown: result.output,
  };
}
