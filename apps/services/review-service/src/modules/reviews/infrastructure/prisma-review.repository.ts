import { Prisma, PrismaClient } from "../../../generated/client";
import { Review } from "../domain/review.entity";
import { ReviewAlreadyExistsError } from "../domain/review.errors";
import type {
  EligibilityInput,
  OutboxEventInput,
  ReviewRepository,
} from "../application/review.repository";

type ReviewRow = Awaited<ReturnType<PrismaClient["review"]["findUniqueOrThrow"]>>;

function toDomain(row: ReviewRow): Review {
  return Review.fromPersistence({
    id: row.id,
    orderId: row.orderId,
    customerId: row.customerId,
    providerId: row.providerId,
    rating: row.rating,
    comment: row.comment,
    createdAt: row.createdAt,
  });
}

export class PrismaReviewRepository implements ReviewRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async registerEligibility(input: EligibilityInput): Promise<"processed" | "ignored"> {
    return this.prisma.$transaction(async (tx) => {
      const processed = await tx.processedEvent.findUnique({
        where: { eventId: input.eventId },
      });
      if (processed) return "ignored";

      await tx.reviewEligibility.upsert({
        where: { orderId: input.orderId },
        create: {
          orderId: input.orderId,
          customerId: input.customerId,
          providerId: input.providerId,
          completedAt: input.completedAt,
        },
        update: {},
      });

      await tx.processedEvent.create({
        data: { eventId: input.eventId, eventType: input.eventType },
      });

      return "processed";
    });
  }

  async findEligibility(orderId: string) {
    const row = await this.prisma.reviewEligibility.findUnique({
      where: { orderId },
      select: { orderId: true, customerId: true, providerId: true },
    });
    return row;
  }

  async create(review: Review, outbox: OutboxEventInput[]): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.review.create({
          data: {
            id: review.id,
            orderId: review.orderId,
            customerId: review.customerId,
            providerId: review.providerId,
            rating: review.rating,
            comment: review.comment,
          },
        });

        for (const event of outbox) {
          await tx.outboxEvent.create({
            data: {
              aggregateType: "Review",
              aggregateId: review.id,
              eventType: event.eventType,
              payload: event.payload as Prisma.InputJsonValue,
            },
          });
        }
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ReviewAlreadyExistsError(review.orderId);
      }
      throw error;
    }
  }

  async findById(id: string): Promise<Review | null> {
    const row = await this.prisma.review.findUnique({ where: { id } });
    return row ? toDomain(row) : null;
  }

  async findByOrderId(orderId: string): Promise<Review | null> {
    const row = await this.prisma.review.findUnique({ where: { orderId } });
    return row ? toDomain(row) : null;
  }

  async listByProvider(providerId: string, page: number, pageSize: number) {
    const where: Prisma.ReviewWhereInput = { providerId };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.review.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.review.count({ where }),
    ]);
    return { items: rows.map(toDomain), total };
  }
}
