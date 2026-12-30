import amqp, {
  type Channel,
  type ChannelModel,
  type ConfirmChannel,
  type ConsumeMessage,
  type Options,
} from "amqplib";
import { randomUUID } from "node:crypto";

const EXCHANGE = "jasakita.events";
const DLX = "jasakita.events.dlx";
const DEFAULT_MAX_RETRIES = 3;
const BASE_RETRY_DELAY_MS = 2_000;

export type EventHandler = (event: unknown, raw: ConsumeMessage) => Promise<void>;

export type Subscription = {
  queue: string;
  bindingKeys: string[];
  handler: EventHandler;
  maxRetries: number;
};

export type ConsumeOptions = {
  /** Number of delayed retries before a message is moved to the queue DLQ. */
  maxRetries?: number;
};

export type BrokerMetrics = {
  onConsumed(eventType: string, result: "processed" | "failed" | "dlq"): void;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * RabbitMQ adapter shared by every service.
 *
 * - Publishing uses a confirm channel, so `publish()` resolves only after the
 *   broker acknowledged the message. This is required for a correct
 *   transactional outbox (never mark a row published before broker ack).
 * - Consumers retry failed messages through a per-queue delay queue with
 *   exponential backoff and then dead-letter them after `maxRetries`.
 * - Consumers are restored automatically after a reconnect.
 */
export class RabbitBroker {
  private connection?: ChannelModel;
  private publishChannel?: ConfirmChannel;
  private consumeChannel?: Channel;
  private connectPromise?: Promise<void>;
  private closing = false;
  private readonly subscriptions = new Map<string, Subscription>();
  private readonly consumerTags = new Map<string, string>();
  private readonly metrics?: BrokerMetrics;

  constructor(
    private readonly url: string,
    options: { metrics?: BrokerMetrics } = {},
  ) {
    this.metrics = options.metrics;
  }

  async connect(): Promise<void> {
    if (this.connection && this.publishChannel && this.consumeChannel) return;
    if (this.connectPromise) return this.connectPromise;

    this.connectPromise = this.doConnect().finally(() => {
      this.connectPromise = undefined;
    });
    return this.connectPromise;
  }

  private async doConnect(): Promise<void> {
    const connection = await amqp.connect(this.url);
    this.connection = connection;

    connection.on("close", () => {
      this.resetChannels();
      if (!this.closing) {
        setTimeout(() => void this.connect().catch(() => undefined), 3_000).unref();
      }
    });
    connection.on("error", () => {
      this.resetChannels();
    });

    const publishChannel = await connection.createConfirmChannel();
    const consumeChannel = await connection.createChannel();
    this.publishChannel = publishChannel;
    this.consumeChannel = consumeChannel;

    await publishChannel.assertExchange(EXCHANGE, "topic", { durable: true });
    await publishChannel.assertExchange(DLX, "topic", { durable: true });
    await consumeChannel.assertExchange(EXCHANGE, "topic", { durable: true });
    await consumeChannel.assertExchange(DLX, "topic", { durable: true });

    for (const subscription of this.subscriptions.values()) {
      await this.setupConsumer(subscription);
    }
  }

  private resetChannels(): void {
    this.publishChannel = undefined;
    this.consumeChannel = undefined;
    this.connection = undefined;
    this.consumerTags.clear();
  }

  async connectWithRetry(maxAttempts = 10): Promise<void> {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        await this.connect();
        return;
      } catch {
        if (attempt === maxAttempts) throw new Error("RabbitMQ tidak dapat dihubungi");
        await sleep(Math.min(1_000 * 2 ** attempt, 30_000));
      }
    }
  }

  async publish(eventType: string, event: unknown): Promise<void> {
    await this.connect();
    const channel = this.publishChannel;
    if (!channel) throw new Error("Broker belum terhubung");

    const payload = Buffer.from(JSON.stringify(event));
    const messageId = (event as { eventId?: string }).eventId ?? randomUUID();

    await new Promise<void>((resolve, reject) => {
      const writable = channel.publish(
        EXCHANGE,
        eventType,
        payload,
        {
          persistent: true,
          contentType: "application/json",
          messageId,
          type: eventType,
          timestamp: Date.now(),
        },
        (error) => {
          if (error) reject(error);
          else resolve();
        },
      );

      if (!writable) {
        channel.once("drain", () => undefined);
      }
    });
  }

  async consume(
    queue: string,
    bindingKeys: string[],
    handler: EventHandler,
    options: ConsumeOptions = {},
  ): Promise<void> {
    const wasConnected = Boolean(this.publishChannel && this.consumeChannel);
    const subscription: Subscription = {
      queue,
      bindingKeys,
      handler,
      maxRetries: options.maxRetries ?? DEFAULT_MAX_RETRIES,
    };
    this.subscriptions.set(queue, subscription);

    await this.connect();

    if (wasConnected || !this.consumerTags.has(queue)) {
      await this.setupConsumer(subscription);
    }
  }

  private async setupConsumer(subscription: Subscription): Promise<void> {
    const channel = this.consumeChannel;
    if (!channel) throw new Error("Broker belum terhubung");

    const dlq = `${subscription.queue}.dlq`;
    const retryQueue = `${subscription.queue}.retry`;
    const deadLetterRoutingKey = `dlq.${subscription.queue}`;

    await channel.assertQueue(dlq, { durable: true });
    // Bind only this queue's dead letters (avoid # fan-out to every DLQ).
    await channel.bindQueue(dlq, DLX, deadLetterRoutingKey);
    await channel.assertQueue(subscription.queue, {
      durable: true,
      deadLetterExchange: DLX,
      deadLetterRoutingKey,
    });
    await channel.assertQueue(retryQueue, {
      durable: true,
      arguments: {
        "x-dead-letter-exchange": "",
        "x-dead-letter-routing-key": subscription.queue,
      },
    });

    for (const key of subscription.bindingKeys) {
      await channel.bindQueue(subscription.queue, EXCHANGE, key);
    }

    await channel.prefetch(10);

    const previousTag = this.consumerTags.get(subscription.queue);
    if (previousTag) {
      try {
        await channel.cancel(previousTag);
      } catch {
        // Consumer may already be gone after a reconnect.
      }
      this.consumerTags.delete(subscription.queue);
    }

    const { consumerTag } = await channel.consume(subscription.queue, (message) => {
      if (!message) return;
      void this.handleMessage(channel, subscription, message);
    });
    this.consumerTags.set(subscription.queue, consumerTag);
  }

  private async handleMessage(
    channel: Channel,
    subscription: Subscription,
    message: ConsumeMessage,
  ): Promise<void> {
    let eventType = message.properties.type ?? "unknown";
    try {
      const event = JSON.parse(message.content.toString("utf8"));
      const fromPayload = (event as { eventType?: unknown } | null)?.eventType;
      if (typeof fromPayload === "string" && fromPayload.length > 0) eventType = fromPayload;
      await subscription.handler(event, message);
    } catch {
      this.metrics?.onConsumed(eventType, "failed");
      await this.retryOrDeadLetter(channel, subscription, message, eventType);
      return;
    }

    try {
      channel.ack(message);
      this.metrics?.onConsumed(eventType, "processed");
    } catch {
      // Channel closed while handling; message will be redelivered.
    }
  }

  private async retryOrDeadLetter(
    channel: Channel,
    subscription: Subscription,
    message: ConsumeMessage,
    eventType: string,
  ): Promise<void> {
    const headers = message.properties.headers ?? {};
    const attempts = Number(headers["x-retry-count"] ?? 0);
    const maxRetries = subscription.maxRetries;

    if (!Number.isFinite(attempts) || attempts >= maxRetries || !this.publishChannel) {
      channel.nack(message, false, false);
      this.metrics?.onConsumed(eventType, "dlq");
      return;
    }

    const delay = BASE_RETRY_DELAY_MS * 2 ** attempts;
    const options: Options.Publish = {
      persistent: true,
      contentType: message.properties.contentType ?? "application/json",
      messageId: message.properties.messageId,
      timestamp: Date.now(),
      expiration: String(delay),
      headers: {
        ...headers,
        "x-retry-count": attempts + 1,
      },
    };

    try {
      await new Promise<void>((resolve, reject) => {
        this.publishChannel!.publish(
          "",
          `${subscription.queue}.retry`,
          message.content,
          options,
          (error) => {
            if (error) reject(error);
            else resolve();
          },
        );
      });
      channel.ack(message);
    } catch {
      channel.nack(message, false, false);
      this.metrics?.onConsumed(eventType, "dlq");
    }
  }

  async close(): Promise<void> {
    this.closing = true;
    try {
      await this.consumeChannel?.close();
      await this.publishChannel?.close();
      await this.connection?.close();
    } catch {
      // ignore shutdown errors
    } finally {
      this.resetChannels();
    }
  }
}
