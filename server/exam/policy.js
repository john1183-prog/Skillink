// Every number the exam engine uses, in one place (E50 to E58). A paper copies what it needs at issue time, so changing
// a number here never changes an attempt that is already running.
const MIN = 60_000;
const DAY = 86_400_000;
export const POLICY = {
  capAttempts: 2, capWindowMs: 30 * DAY,   // the cap: 2 papers per skill in any 30 days (lock, ruling 4)
  exposureStop: 0.8,                       // stop when this share of the live bank has been seen by the candidate
  graceMs: 3 * MIN,                        // late uploads are accepted this long after the server deadline
  msPerQuestion: 2 * MIN,                  // paper time; tuned from pilot data
  passMark: 70,
  mix: [[1, 0.3], [2, 0.5], [3, 0.2]],     // easy, medium, hard share of a paper
  contestWindowMs: 14 * DAY,
  extraTimeOptions: [0, 25, 50, 100],
  maxAnswersPerRequest: 100,
  startsPerIpPerHour: 30,
  startsPerUserPerHour: 30,
  exposureWatch: 0.5,                      // staff are told when this share of a bank was served inside 24 hours
  answerRequestsPer10Min: 600,
  strongPaceMs: 3000, strongPaceMinAnswered: 5,
};
export const TOPIC_LABELS = {
  mcq: 'Core concepts', calc: 'Calculations', predict: 'Reading code and predicting its output',
  spot_bug: 'Finding bugs', order: 'Putting steps in the right order',
};
