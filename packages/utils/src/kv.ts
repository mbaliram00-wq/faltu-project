/**
 * Shared KV adapter interfaces for module dependency injection.
 * Structural typing: any object matching the shape satisfies the interface.
 */

/** Plain string get/set — no TTL, no delete. */
export interface StringKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

/** String get/set with required TTL (Redis EX). */
export interface TtlStringKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
}

/** String get/set with required TTL + delete. */
export interface TtlStringKvWithDel {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
  del(key: string): Promise<void>;
}

/** Redis hash surface (hgetall/hset/hdel) + string get/set with TTL. */
export interface HashStringKv {
  hgetall(key: string): Promise<Record<string, string>>;
  hset(key: string, field: string, value: string): Promise<void>;
  hdel(key: string, field: string): Promise<void>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
  expire?(key: string, ttlSec: number): Promise<void>;
}
