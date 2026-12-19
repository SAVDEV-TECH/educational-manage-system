import type { FastifyReply } from "fastify";

interface FastifyCookieSerializeOptions {
  domain?: string;
  encode?: (val: string) => string;
  expires?: Date;
  httpOnly?: boolean;
  maxAge?: number;
  partitioned?: boolean;
  path?: string;
  sameSite?: "lax" | "none" | "strict" | boolean;
  priority?: "low" | "medium" | "high";
  secure?: boolean | "auto";
  signed?: boolean;
}

declare module "fastify" {
  interface FastifyRequest {
    cookies: { [cookieName: string]: string | undefined };
  }

  interface FastifyReply {
    setCookie(name: string, value: string, options?: FastifyCookieSerializeOptions): FastifyReply;
    clearCookie(name: string, options?: FastifyCookieSerializeOptions): this;
  }
}

export {};
