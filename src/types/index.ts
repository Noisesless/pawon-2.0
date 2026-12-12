export interface PortableBlock {
  _type: string
  [key: string]: any
}

export interface Vendor {
  _id: string;
  name: string;
  slug: string;
  phone: string;
  address?: string;
  dusun?: string | null;
  logo?: string;
  description?: string;
  isVerified?: boolean;
  isOpen?: boolean;
  closingMessage?: string;
  pin?: string;
  ratingAvg?: number;
  ratingCount?: number;
  latitude?: number | null;
  longitude?: number | null;
}

export interface Category {
  _id: string;
  name: string;
  slug: string;
  image?: string;
  targetType?: 'product' | 'service' | 'all';
  productCount?: number;
  serviceCount?: number;
}

export interface Product {
  _id: string;
  name: string;
  slug: string;
  price: number;
  stock: number;
  image: string;
  description?: string;
  vendor: Vendor;
  categories?: Category[];
  isBestSeller?: boolean;
  isPromo?: boolean;
  promoDiscount?: number;
}

export interface Banner {
  _id: string;
  title: string;
  imageDesktop: string;
  imageMobile: string;
  link?: string;
}

export type PriceType = 'fixed' | 'starting_from' | 'hourly' | 'negotiable';

export interface Service {
  _id: string;
  name: string;
  slug: string;
  price: number;
  priceType: PriceType;
  image: string;
  description?: string;
  vendor: Vendor;
  categories?: Category[];
  isBestSeller?: boolean;
  isPromo?: boolean;
  promoDiscount?: number;
}

export interface OrderFormData {
  name: string;
  phone: string;
  address: string;
  paymentMethod?: 'cod' | 'qris';
}

export interface Article {
  _id: string;
  title: string;
  slug: string;
  publishedAt: string;
  category: 'pelatihan' | 'pengumuman' | 'panduan';
  image: string;
  excerpt?: string;
  content: PortableBlock[];
}

export interface IncubatorService {
  _id: string;
  title: string;
  slug: string;
  description: string;
  iconName: string;
  order: number;
}
