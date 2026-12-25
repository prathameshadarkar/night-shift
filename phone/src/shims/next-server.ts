// The one thing the app's small data addresses use from Next's server: a reply made from data.
export class NextResponse extends Response {
  static json(data: unknown, init?: ResponseInit): NextResponse {
    return new NextResponse(JSON.stringify(data), { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } });
  }
}
