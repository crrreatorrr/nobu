// Owner-approved extensions change only their own local layout.
export const LAYOUT = Object.freeze({ 1: 2, 2: 2, 3: 2 });
// Advance only after the owner confirms the matching hub variants are deployed.
// Merging the hub PR alone does not establish production readiness.
export const HUB_LAYOUT = Object.freeze({ 1: 2, 2: 2, 3: 2 });
// The number of the course behind each trial variant (trialVariant() in trials.js). A layout names a board; this
// tells whether two ghosts ran the same route. Raise it when a change to the level can change a time.
// tests/trial-course.test.js notices such a change and says what to do.
export const COURSE = Object.freeze({ '1v2': 1, '2v2': 1, '3v2': 1, 4: 1, 6: 1, 5: 1 });
/** The course number of a trial variant, or null for one that cannot be played now (a Classic layout). */
export const courseNumber = (variant) => Object.hasOwn(COURSE, variant) ? COURSE[variant] : null;
