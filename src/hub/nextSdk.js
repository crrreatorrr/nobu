// What hub SDK 0.17.0 adds. The vendored 0.16.1 has none of it: then these are undefined, whoever uses
// one looks for it first, and the game is as it was. With 0.17.0 vendored this file can go, and its
// users import from the SDK.
import * as hubSdk from '@metaverse/hub-sdk';

// One by one: a spread of the namespace would put the whole SDK into the bundle.
export const beginHubVisit = hubSdk.beginHubVisit;
export const reportGoal = hubSdk.reportGoal;
export const announceEarned = hubSdk.announceEarned;
export const IMPORT_TEXT = hubSdk.IMPORT_TEXT;
export const SESSION_ENDED_TEXT = hubSdk.SESSION_ENDED_TEXT;
