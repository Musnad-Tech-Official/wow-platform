'use strict';

// Register every context before any page creation or sign-in can fail.
// Keep unverified sessions out of the caller's usable session map.
async function registerQASession({ sessionList, context, roleKey, userId, origin, email, login, subjectOf }) {
  const session = { context, roleKey, userId, origin, authPage: null };
  sessionList.push(session);
  session.authPage = await context.newPage();
  const initialToken = await login(session.authPage, origin, email);
  if (subjectOf(initialToken) !== userId) {
    throw Error('Subject mismatch for ' + roleKey);
  }
  return session;
}

// A failed sign-out or context close must not skip subsequent sessions.
// Return failure rather than treating an attempted sign-out as confirmation.
async function cleanupQASessions(sessionList, endSession) {
  let cleanupFailed = false;
  for (const s of sessionList) {
    if (s.authPage) {
      try {
        await endSession(s.authPage);
      } catch {
        cleanupFailed = true;
      }
    }
    try {
      await s.context.close();
    } catch {
      cleanupFailed = true;
    }
  }
  return cleanupFailed;
}

module.exports = { registerQASession, cleanupQASessions };
