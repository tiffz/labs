import { ANATOMY_TERM_LESSONS, getAnatomyTermById } from '../../curriculum/anatomyTerms';

export function getActiveLessonTermId(params: {
  activeTermId: string | null;
  lessonStepIndex: number;
}): string | null {
  const flatSteps = ANATOMY_TERM_LESSONS.flatMap((lesson) => lesson.steps);
  const currentStep = flatSteps[params.lessonStepIndex];
  if (params.activeTermId && getAnatomyTermById(params.activeTermId)) {
    return params.activeTermId;
  }
  return currentStep?.termId ?? null;
}
