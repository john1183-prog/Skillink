import signin from './signin.js';

// The recruiter door: the same sign-in, asking for a recruiter account when the email is new.
export default (ctx) => signin({ ...ctx, door: 'recruiter' });
