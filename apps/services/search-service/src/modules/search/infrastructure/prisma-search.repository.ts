import type {
  CatalogServiceUpdatedEvent,
  ProviderProfileApprovedEvent,
  ProviderProfileRejectedEvent,
  ProviderProfileUpdatedEvent,
  ReviewCreatedEvent,
  SearchProviderResult,
  SearchServiceResult,
} from "@jasakita/contracts";
import { Prisma, PrismaClient } from "../../../generated/client";
import { applyRating } from "../domain/rating";
import type {
  SearchProvidersInput,
  SearchRepository,
  SearchServicesInput,
} from "../application/search.repository";

type ServiceRow = Awaited<ReturnType<PrismaClient["searchService"]["findUniqueOrThrow"]>>;
type ProviderRow = Awaited<ReturnType<PrismaClient["searchProvider"]["findUniqueOrThrow"]>>;

function toServiceResult(row: ServiceRow): SearchServiceResult {
  return {
    serviceId: row.serviceId,
    providerId: row.providerId,
    providerName: row.providerName,
    city: row.city,
    ratingAvg: Number(row.ratingAvg),
    ratingCount: row.ratingCount,
    categoryId: row.categoryId,
    title: row.title,
    description: row.description,
    priceType: row.priceType === "HOURLY" ? "HOURLY" : "FIXED",
    price: row.price,
    updatedAt: row.sourceUpdatedAt.toISOString(),
  };
}

function toProviderResult(row: ProviderRow): SearchProviderResult {
  return {
    providerId: row.providerId,
    displayName: row.displayName,
    city: row.city,
    ratingAvg: Number(row.ratingAvg),
    ratingCount: row.ratingCount,
    verified: row.verified,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PrismaSearchRepository implements SearchRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async indexService(event: CatalogServiceUpdatedEvent): Promise<"processed" | "ignored"> {
    return this.prisma.$transaction(async (tx) => {
      const processed = await tx.processedEvent.findUnique({ where: { eventId: event.eventId } });
      if (processed) return "ignored";

      const data = event.data;
      const existing = await tx.searchService.findUnique({ where: { serviceId: data.serviceId } });
      const incomingAt = new Date(data.updatedAt);
      if (existing && existing.sourceUpdatedAt > incomingAt) {
        await tx.processedEvent.create({
          data: { eventId: event.eventId, eventType: event.eventType },
        });
        return "ignored";
      }

      const provider = await tx.searchProvider.findUnique({
        where: { providerId: data.providerId },
      });
      await tx.searchService.upsert({
        where: { serviceId: data.serviceId },
        create: {
          serviceId: data.serviceId,
          providerId: data.providerId,
          providerName: provider?.displayName ?? null,
          city: provider?.city ?? null,
          ratingAvg: provider?.ratingAvg ?? 0,
          ratingCount: provider?.ratingCount ?? 0,
          categoryId: data.categoryId,
          title: data.title,
          description: data.description,
          priceType: data.priceType,
          price: data.price,
          isActive: data.isActive,
          sourceUpdatedAt: incomingAt,
        },
        update: {
          categoryId: data.categoryId,
          title: data.title,
          description: data.description,
          priceType: data.priceType,
          price: data.price,
          isActive: data.isActive,
          sourceUpdatedAt: incomingAt,
          ...(provider
            ? {
                providerName: provider.displayName,
                city: provider.city,
                ratingAvg: provider.ratingAvg,
                ratingCount: provider.ratingCount,
              }
            : {}),
        },
      });

      await tx.processedEvent.create({
        data: { eventId: event.eventId, eventType: event.eventType },
      });

      return "processed";
    });
  }

  async indexProvider(event: ProviderProfileApprovedEvent): Promise<"processed" | "ignored"> {
    return this.prisma.$transaction(async (tx) => {
      const processed = await tx.processedEvent.findUnique({ where: { eventId: event.eventId } });
      if (processed) return "ignored";

      const data = event.data;
      const ratingAvg = new Prisma.Decimal((data.ratingAvg ?? 0).toFixed(2));
      const ratingCount = data.ratingCount ?? 0;
      const updatedAt = new Date(data.approvedAt);

      await tx.searchProvider.upsert({
        where: { providerId: data.providerId },
        create: {
          providerId: data.providerId,
          displayName: data.displayName,
          city: data.city ?? "",
          ratingAvg,
          ratingCount,
          verified: true,
          updatedAt,
        },
        update: {
          displayName: data.displayName,
          city: data.city ?? "",
          ratingAvg,
          ratingCount,
          verified: true,
          updatedAt,
        },
      });

      await tx.searchService.updateMany({
        where: { providerId: data.providerId },
        data: {
          providerName: data.displayName,
          city: data.city ?? "",
          ratingAvg,
          ratingCount,
          isActive: true,
        },
      });

      await tx.processedEvent.create({
        data: { eventId: event.eventId, eventType: event.eventType },
      });

      return "processed";
    });
  }

  async markProviderRejected(
    event: ProviderProfileRejectedEvent,
  ): Promise<"processed" | "ignored"> {
    return this.prisma.$transaction(async (tx) => {
      const processed = await tx.processedEvent.findUnique({ where: { eventId: event.eventId } });
      if (processed) return "ignored";
      const data = event.data;
      const updatedAt = new Date(data.rejectedAt);
      await tx.searchProvider.updateMany({
        where: { providerId: data.providerId },
        data: { verified: false, updatedAt },
      });
      await tx.searchService.updateMany({
        where: { providerId: data.providerId },
        data: { isActive: false },
      });
      await tx.processedEvent.create({
        data: { eventId: event.eventId, eventType: event.eventType },
      });
      return "processed";
    });
  }

  async updateProviderProfile(
    event: ProviderProfileUpdatedEvent,
  ): Promise<"processed" | "ignored"> {
    return this.prisma.$transaction(async (tx) => {
      const processed = await tx.processedEvent.findUnique({ where: { eventId: event.eventId } });
      if (processed) return "ignored";
      const data = event.data;
      const updatedAt = new Date(data.updatedAt);
      await tx.searchProvider.updateMany({
        where: { providerId: data.providerId },
        data: { displayName: data.displayName, city: data.city ?? "", updatedAt },
      });
      await tx.searchService.updateMany({
        where: { providerId: data.providerId },
        data: { providerName: data.displayName, city: data.city ?? "" },
      });
      await tx.processedEvent.create({
        data: { eventId: event.eventId, eventType: event.eventType },
      });
      return "processed";
    });
  }

  async applyReview(event: ReviewCreatedEvent): Promise<"processed" | "ignored"> {
    return this.prisma.$transaction(async (tx) => {
      const processed = await tx.processedEvent.findUnique({ where: { eventId: event.eventId } });
      if (processed) return "ignored";

      const provider = await tx.searchProvider.findUnique({
        where: { providerId: event.data.providerId },
      });

      if (provider) {
        const next = applyRating(
          { ratingAvg: Number(provider.ratingAvg), ratingCount: provider.ratingCount },
          event.data.rating,
        );
        const ratingAvg = new Prisma.Decimal(next.ratingAvg.toFixed(2));

        await tx.searchProvider.update({
          where: { providerId: provider.providerId },
          data: {
            ratingAvg,
            ratingCount: next.ratingCount,
            updatedAt: new Date(event.data.createdAt),
          },
        });
        await tx.searchService.updateMany({
          where: { providerId: provider.providerId },
          data: { ratingAvg, ratingCount: next.ratingCount },
        });
      }

      await tx.processedEvent.create({
        data: { eventId: event.eventId, eventType: event.eventType },
      });

      return provider ? "processed" : "ignored";
    });
  }

  async searchServices(input: SearchServicesInput) {
    const where: Prisma.SearchServiceWhereInput = {
      isActive: true,
      ...(input.categoryId ? { categoryId: input.categoryId } : {}),
      ...(input.providerId ? { providerId: input.providerId } : {}),
      ...(input.city ? { city: { contains: input.city, mode: "insensitive" } } : {}),
      ...(input.minPrice !== undefined || input.maxPrice !== undefined
        ? {
            price: {
              ...(input.minPrice !== undefined ? { gte: input.minPrice } : {}),
              ...(input.maxPrice !== undefined ? { lte: input.maxPrice } : {}),
            },
          }
        : {}),
      ...(input.q
        ? {
            OR: [
              { title: { contains: input.q, mode: "insensitive" } },
              { description: { contains: input.q, mode: "insensitive" } },
              { providerName: { contains: input.q, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.searchService.findMany({
        where,
        orderBy: [{ ratingAvg: "desc" }, { sourceUpdatedAt: "desc" }],
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
      }),
      this.prisma.searchService.count({ where }),
    ]);

    return { items: rows.map(toServiceResult), total };
  }

  async searchProviders(input: SearchProvidersInput) {
    const where: Prisma.SearchProviderWhereInput = {
      verified: true,
      ...(input.city ? { city: { contains: input.city, mode: "insensitive" } } : {}),
      ...(input.q ? { displayName: { contains: input.q, mode: "insensitive" } } : {}),
    };

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.searchProvider.findMany({
        where,
        orderBy: [{ ratingAvg: "desc" }, { updatedAt: "desc" }],
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
      }),
      this.prisma.searchProvider.count({ where }),
    ]);

    return { items: rows.map(toProviderResult), total };
  }
}
