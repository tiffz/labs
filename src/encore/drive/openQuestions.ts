import type { OpenQuestion } from '../db/encoreDb';
import { sameJson } from '../utils/sameJson';
import { askableName } from './askable';
import { isEmpty, replaceAt, valueAt, type Clash } from './mergeThreeWay';

/** The row as Drive holds it until somebody answers. */
export function withDriveValues<T>(row: T, questions: readonly OpenQuestion[]): T {
  return questions.reduce((next, { path, others }) => replaceAt(next, path, others[0]), row);
}

/**
 * What is left to ask about a thing that Drive no longer has. `held` is the value that Drive held: it went
 * with the thing. A value that Drive never held is still somebody's, and waits.
 */
export function askWithoutDrive(question: OpenQuestion, held: unknown): OpenQuestion[] {
  const [first, ...others] = question.others;
  if (!sameJson(first, held)) return [question];
  return others.length > 0 ? [{ ...question, others }] : [];
}

/** True when the thing that the question is about, such as a video, is still in `row`. */
function hasPlaceFor(row: unknown, { path }: OpenQuestion): boolean {
  return valueAt(row, path.slice(0, -1)) !== undefined;
}

/** Ask about each clash that a person has to decide. `others` says which values wait beside the one here. */
export function askAbout(
  row: Pick<OpenQuestion, 'kind' | 'rowId'>,
  questions: readonly OpenQuestion[],
  clashes: readonly Clash[],
  others: (clash: Clash, open: unknown[]) => unknown[],
): OpenQuestion[] {
  const asked = [...questions];
  for (const clash of clashes) {
    if (!askableName(row.kind, clash.path)) continue;
    const at = asked.findIndex(({ path }) => sameJson(path, clash.path));
    const question = { ...row, path: clash.path, others: others(clash, asked[at]?.others ?? []) };
    if (at < 0) asked.push(question);
    else asked[at] = question;
  }
  return asked;
}

/** Close the questions that have answered themselves: one side is empty, or both hold the same. */
export function settle<T>(row: T, questions: readonly OpenQuestion[]): { row: T; questions: OpenQuestion[] } {
  let settled = row;
  const open: OpenQuestion[] = [];
  for (const question of questions) {
    if (!hasPlaceFor(settled, question)) continue;
    const filled = question.others.filter((value) => !isEmpty(value));
    if (isEmpty(valueAt(settled, question.path)) && filled.length > 0) {
      settled = replaceAt(settled, question.path, filled[0]);
    }
    const here = valueAt(settled, question.path);
    const others = filled.filter((value) => !sameJson(value, here));
    if (others.length > 0) open.push({ ...question, others });
  }
  return { row: settled, questions: open };
}
