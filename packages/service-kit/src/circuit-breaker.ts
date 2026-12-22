export type CircuitState = "closed" | "open" | "half-open";

export type CircuitBreakerOptions = {
  /** Name used in logs, errors and metrics. */
  name?: string;
  /** Consecutive failures that open the circuit. Defaults to 5. */
  failureThreshold?: number;
  /** Successful probes required to close a half-open circuit. Defaults to 2. */
  successThreshold?: number;
  /** Time in milliseconds before an open circuit allows a probe. Defaults to 30s. */
  cooldownMs?: number;
  /** Clock injection for tests. */
  now?: () => number;
  /** Optional observer for state transitions (metrics/logging). */
  onStateChange?: (name: string, state: CircuitState) => void;
};

export type AcquireResult = { allowed: true } | { allowed: false; retryAfterMs: number };

const DEFAULT_FAILURE_THRESHOLD = 5;
const DEFAULT_SUCCESS_THRESHOLD = 2;
const DEFAULT_COOLDOWN_MS = 30_000;

/** Thrown when a request is rejected because the circuit is open. */
export class CircuitOpenError extends Error {
  constructor(
    readonly circuitName: string,
    readonly retryAfterMs: number,
  ) {
    super(
      `Circuit ${circuitName} terbuka; coba lagi dalam ${Math.max(1, Math.ceil(retryAfterMs / 1000))} detik`,
    );
    this.name = "CircuitOpenError";
  }
}

/**
 * Small dependency-free circuit breaker.
 *
 * The circuit opens after `failureThreshold` consecutive failures, rejects all
 * calls while open, then lets a single probe through after `cooldownMs`. A
 * failed probe re-opens the circuit immediately; `successThreshold` successful
 * probes close it again.
 */
export class CircuitBreaker {
  readonly name: string;
  private readonly failureThreshold: number;
  private readonly successThreshold: number;
  private readonly cooldownMs: number;
  private readonly now: () => number;
  private readonly onStateChange?: (name: string, state: CircuitState) => void;

  private state: CircuitState = "closed";
  private failures = 0;
  private successes = 0;
  private openedAt = 0;
  private probeInFlight = false;

  constructor(options: CircuitBreakerOptions = {}) {
    this.name = options.name ?? "upstream";
    this.failureThreshold = Math.max(1, options.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD);
    this.successThreshold = Math.max(1, options.successThreshold ?? DEFAULT_SUCCESS_THRESHOLD);
    this.cooldownMs = Math.max(1, options.cooldownMs ?? DEFAULT_COOLDOWN_MS);
    this.now = options.now ?? Date.now;
    this.onStateChange = options.onStateChange;
  }

  get currentState(): CircuitState {
    return this.state;
  }

  /** Returns whether a call may proceed, transitioning open -> half-open. */
  tryAcquire(): AcquireResult {
    if (this.state === "open") {
      const elapsed = this.now() - this.openedAt;
      if (elapsed < this.cooldownMs) {
        return { allowed: false, retryAfterMs: this.cooldownMs - elapsed };
      }
      this.state = "half-open";
      this.successes = 0;
      this.probeInFlight = false;
      this.onStateChange?.(this.name, this.state);
    }

    if (this.state === "half-open") {
      if (this.probeInFlight) return { allowed: false, retryAfterMs: 1_000 };
      this.probeInFlight = true;
    }

    return { allowed: true };
  }

  recordSuccess(): void {
    if (this.state === "half-open") {
      this.probeInFlight = false;
      this.successes += 1;
      if (this.successes >= this.successThreshold) this.close();
      return;
    }

    this.failures = 0;
  }

  recordFailure(): void {
    if (this.state === "half-open") {
      this.probeInFlight = false;
      this.open();
      return;
    }

    this.failures += 1;
    if (this.failures >= this.failureThreshold) this.open();
  }

  /** Convenience wrapper that records the outcome of `fn`. */
  async execute<T>(
    fn: () => Promise<T>,
    isFailure: (error: unknown) => boolean = () => true,
  ): Promise<T> {
    const permit = this.tryAcquire();
    if (!permit.allowed) throw new CircuitOpenError(this.name, permit.retryAfterMs);

    try {
      const result = await fn();
      this.recordSuccess();
      return result;
    } catch (error) {
      if (isFailure(error)) this.recordFailure();
      else this.recordSuccess();
      throw error;
    }
  }

  /** Resets the circuit to closed. Mainly useful for tests and admin tooling. */
  reset(): void {
    this.close();
  }

  private open(): void {
    this.state = "open";
    this.openedAt = this.now();
    this.failures = 0;
    this.successes = 0;
    this.probeInFlight = false;
    this.onStateChange?.(this.name, this.state);
  }

  private close(): void {
    this.state = "closed";
    this.failures = 0;
    this.successes = 0;
    this.probeInFlight = false;
    this.onStateChange?.(this.name, this.state);
  }
}
