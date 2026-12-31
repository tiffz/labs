interface InterviewResult {
  success: boolean;
  /** Why not. Missing when you are hired. */
  message?: string;
  loveCost: number;
}

// Short, punchy rejection reasons (quotes added by UI). Two lines at most, so the card keeps its height
export const rejectionReasons = [
  "We're allergic to cats",
  "You talked about cats too much",
  "Your only experience is one cat",
  "You fell asleep in the waiting room",
  "Petting cats isn't a real skill",
  "You showed us the cat twice",
  "Stop petting our office plants",
  "Nap time isn't a company value",
  "Your phone meowed for an hour",
  "Health plan doesn't cover vet bills",
  "Cover letter was just cat photos",
  "You asked for the cat's birthday off",
  "You can't pet the interviewer",
  "Your references are all cats",
  "Your shirt was covered in cat hair",
  "Your 5 year goal was to pet your cat",
  "You meowed at the interviewer",
  "Cat photos aren't a portfolio"
];

interface InterviewConfig {
  baseLoveCost: number;
  successRate: number; // Probability of success (0.0 to 1.0)
}

// Interview configurations per job type
const interviewConfigs: { [jobId: string]: InterviewConfig } = {
  box_factory: {
    baseLoveCost: 5,
    successRate: 1, // After two rejections, always. Nothing runs by itself until you are hired.
  },
  software_developer: {
    baseLoveCost: 150,
    successRate: 0.30, // Gentler progression
  },
  librarian: {
    baseLoveCost: 600,
    successRate: 0.25, // More accessible early game
  },
  chef: {
    baseLoveCost: 2500,
    successRate: 0.22, // Creative field is competitive
  },
  artist: {
    baseLoveCost: 8000,
    successRate: 0.20, // Artistic talent valued
  },
  detective: {
    baseLoveCost: 25000,
    successRate: 0.18, // Requires specialized skills
  },
  scientist: {
    baseLoveCost: 80000,
    successRate: 0.15, // Highly competitive field
  },
  astronaut: {
    baseLoveCost: 250000,
    successRate: 0.12, // Elite profession
  },
  entrepreneur: {
    baseLoveCost: 800000,
    successRate: 0.10, // High risk, high reward
  },
};

// Default config for unknown jobs
const defaultInterviewConfig: InterviewConfig = {
  baseLoveCost: 15,
  successRate: 0.18,
};

export function getInterviewConfig(jobId: string): InterviewConfig {
  return interviewConfigs[jobId] || defaultInterviewConfig;
}

/** You pay once for each job, so the price on the button is all it costs. Asking again is free. */
export function calculateInterviewCost(jobId: string, rejections = 0): number {
  return rejections > 0 ? 0 : getInterviewConfig(jobId).baseLoveCost;
}

export function canAffordInterview(currentLove: number, jobId: string, rejections = 0): boolean {
  return currentLove >= calculateInterviewCost(jobId, rejections);
}

/** Everyone gets the first job on the third try, and nobody fails forever. */
const FIRST_JOB_REJECTIONS = 2;
const MAX_REJECTIONS = 3;

/** What nobody has told you yet since the page opened. A line comes back only after all the others. */
let unheard: string[] = [];

function pickReason(lastReason?: string): string {
  if (unheard.length === 0) unheard = [...rejectionReasons];
  const choices = unheard.filter((reason) => reason !== lastReason);
  const pool = choices.length > 0 ? choices : rejectionReasons.filter((reason) => reason !== lastReason);
  const reason = pool[Math.floor(Math.random() * pool.length)];
  unheard = unheard.filter((other) => other !== reason);
  return reason;
}

function isHired(jobId: string, rejections: number, successRate: number): boolean {
  if (rejections >= MAX_REJECTIONS) return true;
  if (jobId === 'box_factory' && rejections < FIRST_JOB_REJECTIONS) return false;
  return Math.random() < successRate;
}

export function performInterview(
  jobId: string,
  rejections = FIRST_JOB_REJECTIONS,
  lastReason?: string
): InterviewResult {
  const config = getInterviewConfig(jobId);
  const loveCost = calculateInterviewCost(jobId, rejections);
  
  // Roll for success
  const success = isHired(jobId, rejections, config.successRate);
  
  const message = success ? undefined : pickReason(lastReason);

  return {
    success,
    message,
    loveCost,
  };
} 