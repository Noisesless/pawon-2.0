import type { MetadataRoute } from "next";
import { db } from "@/db";
import { articles, incubatorServices, products, services, vendors } from "@/db/schema";

type SlugItem = { slug: string; updatedAt: Date | null };

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://pawon.pondokrejo.id";
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: baseUrl, lastModified: now, changeFrequency: "daily", priority: 1.0 },
    { url: `${baseUrl}/products`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${baseUrl}/services`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${baseUrl}/vendors`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${baseUrl}/categories`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${baseUrl}/info`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${baseUrl}/inkubator`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${baseUrl}/register-vendor`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${baseUrl}/register-courier`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${baseUrl}/manual/pembeli`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    { url: `${baseUrl}/manual/penjual`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    { url: `${baseUrl}/manual/kurir`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
  ];

  try {
    const [productRows, serviceRows, vendorRows, articleRows, incubatorRows] = await Promise.all([
      db.select({ slug: products.slug, updatedAt: products.updatedAt }).from(products),
      db.select({ slug: services.slug, updatedAt: services.updatedAt }).from(services),
      db.select({ slug: vendors.slug, updatedAt: vendors.updatedAt }).from(vendors),
      db.select({ slug: articles.slug, updatedAt: articles.updatedAt }).from(articles),
      db.select({ slug: incubatorServices.slug }).from(incubatorServices),
    ]);

    const mapItems = (
      items: SlugItem[],
      prefix: string,
      priority: number,
      changeFrequency: "daily" | "weekly"
    ): MetadataRoute.Sitemap =>
      items.map((item) => ({
        url: `${baseUrl}${prefix}/${item.slug}`,
        lastModified: item.updatedAt ? new Date(item.updatedAt) : now,
        changeFrequency,
        priority,
      }));

    const incubatorItems: SlugItem[] = incubatorRows.map((row) => ({ slug: row.slug, updatedAt: null }));

    return [
      ...staticRoutes,
      ...mapItems(productRows, "/product", 0.85, "daily"),
      ...mapItems(serviceRows, "/service", 0.85, "daily"),
      ...mapItems(vendorRows, "/vendor", 0.85, "weekly"),
      ...mapItems(articleRows, "/info", 0.75, "weekly"),
      ...mapItems(incubatorItems, "/inkubator", 0.7, "weekly"),
    ];
  } catch (error) {
    console.error("sitemap fetch error:", error);
    return staticRoutes;
  }
}