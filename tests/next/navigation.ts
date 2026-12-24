export class Redirect extends Error { constructor(readonly to: string) { super('redirect ' + to); } }
export class NotFound extends Error {}
export function redirect(to: string): never { throw new Redirect(to); }
export function notFound(): never { throw new NotFound('not found'); }
