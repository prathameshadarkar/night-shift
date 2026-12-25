// How a screen says "go somewhere else" or "there is no such page" while it is being built.
export class RedirectSignal extends Error {
  constructor(readonly url: string) {
    super(`Redirect to ${url}`);
  }
}

export class NotFoundSignal extends Error {
  constructor() {
    super('Not found');
  }
}
