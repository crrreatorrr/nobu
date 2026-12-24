// What src/hub/nextSdk.js asks the hub SDK for and an older SDK does not have. Vitest refuses a name that a
// `vi.mock` module lacks, so a test with its own SDK module spreads this one in first.
export const later = {
  beginHubVisit: undefined, reportGoal: undefined, announceEarned: undefined, IMPORT_TEXT: undefined, SESSION_ENDED_TEXT: undefined,
};
