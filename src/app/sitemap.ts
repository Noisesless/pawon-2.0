import type { MetadataRoute } from "next";
import { client } from "@/sanity/lib/client";

type SlugItem = { slug: string; _updatedAt?: string };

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
    const data = await client.fetch<{
      products: SlugItem[];
      services: SlugItem[];
      vendors: SlugItem[];
      articles: SlugItem[];
      incubators: SlugItem[];
    }>(`{
      "products": *[_type == "product" && !(_id in path("drafts.**")) && defined(slug.current)]{ "slug": slug.current, _updatedAt },
      "services": *[_type == "service" && !(_id in path("drafts.**")) && defined(slug.current)]{ "slug": slug.current, _updatedAt },
      "vendors": *[_type == "vendor" && !(_id in path("drafts.**")) && defined(slug.current)]{ "slug": slug.current, _updatedAt },
      "articles": *[_type == "article" && !(_id in path("drafts.**")) && defined(slug.current)]{ "slug": slug.current, _updatedAt },
      "incubators": *[_type == "incubatorService" && !(_id in path("drafts.**")) && defined(slug.current)]{ "slug": slug.current, _updatedAt }
    }`);

    const mapItems = (
      items: SlugItem[] | undefined,
      prefix: string,
      priority: number,
      changeFrequency: "daily" | "weekly"
    ): MetadataRoute.Sitemap =>
      (items || []).map((item) => ({
        url: `${baseUrl}${prefix}/${item.slug}`,
        lastModified: item._updatedAt ? new Date(item._updatedAt) : now,
        changeFrequency,
        priority,
      }));

    return [
      ...staticRoutes,
      ...mapItems(data?.products, "/product", 0.85, "daily"),
      ...mapItems(data?.services, "/service", 0.85, "daily"),
      ...mapItems(data?.vendors, "/vendor", 0.85, "weekly"),
      ...mapItems(data?.articles, "/info", 0.75, "weekly"),
      ...mapItems(data?.incubators, "/inkubator", 0.7, "weekly"),
    ];
  } catch (error) {
    console.error("sitemap fetch error:", error);
    return staticRoutes;
  }
}
