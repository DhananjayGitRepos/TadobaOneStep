// Polyfills for modern JS APIs used by pdfjs-dist v6 on older mobile WebViews and browsers.

type PromiseResolvers<T> = {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
};

const promiseCtor = Promise as PromiseConstructor & {
  withResolvers?: <T>() => PromiseResolvers<T>;
};

if (typeof promiseCtor.withResolvers !== 'function') {
  promiseCtor.withResolvers = function withResolvers<T>(): PromiseResolvers<T> {
    let resolve!: (value: T | PromiseLike<T>) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };
}

const urlCtor = URL as typeof URL & {
  parse?: (url: string | URL, base?: string | URL) => URL | null;
};

if (typeof urlCtor.parse !== 'function') {
  urlCtor.parse = function parseUrl(url: string | URL, base?: string | URL): URL | null {
    try {
      return base !== undefined ? new URL(url, base) : new URL(url);
    } catch {
      return null;
    }
  };
}

const uint8Ctor = Uint8Array as Uint8ArrayConstructor & {
  fromBase64?: (base64: string) => Uint8Array;
};

if (typeof uint8Ctor.fromBase64 !== 'function') {
  uint8Ctor.fromBase64 = function fromBase64(base64: string): Uint8Array {
    const normalized = base64.replace(/[\r\n\s]/g, '').replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLen);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  };
}
