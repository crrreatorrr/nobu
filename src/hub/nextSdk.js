// What hub SDK 0.17.0 adds. The vendored 0.16.1 has none of it: then these are undefined, whoever uses
// one looks for it first, and the game is as it was. With 0.17.0 vendored this file can go, and its
// users import from the SDK.
import * as hubSdk from '@metaverse/hub-sdk';

export const { beginHubVisit, reportGoal, announceEarned, IMPORT_TEXT, SESSION_ENDED_TEXT } = { ...hubSdk };
