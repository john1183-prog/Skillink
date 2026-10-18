// SAMPLE CONTENT for the skeleton only. Real careers, roadmaps and questions arrive as
// versioned, reviewed content packs (milestone 4). Nothing here is verified or authoritative.
export const roadmapSample = [
  { id: 'circuit-analysis', name: 'Circuit analysis', method: 'Calculation quiz', state: 'practice' },
  { id: 'embedded-c', name: 'Embedded C basics', method: 'Project rubric', state: 'todo' },
  { id: 'signals', name: 'Signals and systems', method: 'Calculation quiz', state: 'todo' },
  { id: 'plc', name: 'PLC ladder logic', method: 'Project rubric', state: 'todo' },
];

export const practiceSample = {
  id: 'rl-circuit',
  title: 'Circuit analysis',
  questions: [
    {
      text: 'A 12 V source drives a 4 Ω resistor in series with a 2 H inductor. What is the time constant?',
      mathml: '<math display="block"><mi>τ</mi><mo>=</mo><mfrac><mi>L</mi><mi>R</mi></mfrac></math>',
      options: ['0.5 s', '2 s', '8 s', '24 s'],
      answer: 0,
      why: 'τ = L/R = 2 H ÷ 4 Ω = 0.5 s.',
    },
    {
      text: 'A 12 V source is connected across a 6 Ω resistor. What current flows?',
      options: ['0.5 A', '2 A', '6 A', '72 A'],
      answer: 1,
      why: 'I = V/R = 12 V ÷ 6 Ω = 2 A.',
    },
    {
      text: 'A 10 Ω and a 15 Ω resistor are connected in parallel. What is the equivalent resistance?',
      options: ['25 Ω', '12.5 Ω', '6 Ω', '5 Ω'],
      answer: 2,
      why: '(10 × 15) ÷ (10 + 15) = 6 Ω.',
    },
  ],
};
