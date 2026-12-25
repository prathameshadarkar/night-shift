// The phone build runs the scripted stand-in only. The adapter for a real AI model, and the
// library it needs, are left out of the app altogether: there is no key on a phone to use it with,
// and with it gone nothing in the app is able to call out.
function absent(): never {
  throw new Error('The real AI model is not part of the phone app. It runs the scripted stand-in only.');
}

export class ClaudeModel {
  constructor() {
    absent();
  }
}

export class ClaudeDeadlineReader {
  constructor() {
    absent();
  }
}

export function claudeRanker(): never {
  return absent();
}
