import { ObjectId } from "mongodb";

export interface User {
  _id: ObjectId;
  email: string;
  passwordHash: string;
  username: string;
  role: "user" | "admin";
  status: "active" | "suspended";
  emailVerified: boolean;
  planId: ObjectId | null;
  planExpiresAt: Date | null;
  trialUsed: boolean;
  createdAt: Date;
  verifyTokenHash?: string;
  verifyTokenExpires?: Date;
  resetTokenHash?: string;
  resetTokenExpires?: Date;
  reminded7For?: Date;
  reminded1For?: Date;
}

export interface Plan {
  _id: ObjectId;
  name: string;
  priceMonthly: number;
  priceYearly: number;
  /** Batas link aktif PER TREE. */
  maxLinks: number;
  /** Batas jumlah tree (halaman) per akun. Paket lama tanpa field ini = 1. */
  maxTrees?: number;
  analyticsLevel: "none" | "basic" | "full";
  /** id tema yang boleh dipakai; "*" = semua. Tema non-premium selalu boleh. */
  allowedThemes: string[];
  removeBranding: boolean;
  trialDays: number;
  isActive: boolean;
  isFree: boolean;
}

/** Tema = konfigurasi JSON, bukan template kode. */
export interface ThemeConfig {
  bgType: "solid" | "gradient" | "3d";
  bg1: string;
  bg2: string;
  text: string;
  buttonBg: string;
  buttonText: string;
  buttonRadius: number;
  buttonStyle: "solid" | "outline" | "3d";
  font: "poppins" | "serif" | "mono" | "system";
  tilt: boolean;
}

export interface Theme {
  _id: ObjectId;
  name: string;
  config: ThemeConfig;
  isPremium: boolean;
}

/** Satu "tree" = satu halaman publik /:username. Satu akun bisa punya beberapa. */
export interface Profile {
  _id: ObjectId;
  userId: ObjectId;
  username: string;
  /** Tree utama memakai username akun dan tidak bisa dihapus. */
  isPrimary: boolean;
  /** Dinonaktifkan karena melebihi batas tree paket (tidak dihapus). */
  disabledByPlan?: boolean;
  createdAt?: Date;
  displayName: string;
  bio: string;
  avatarUrl: string;
  themeId: ObjectId | null;
  themeOverrides: Partial<ThemeConfig>;
  customDomain: string | null;
}

export interface LinkDoc {
  _id: ObjectId;
  userId: ObjectId;
  /** Tree pemilik link. */
  profileId: ObjectId;
  title: string;
  url: string;
  order: number;
  isActive: boolean;
  type: "link" | "header" | "social";
  clickCount: number;
  disabledByPlan?: boolean;
}

export interface Order {
  _id: ObjectId;
  userId: ObjectId;
  planId: ObjectId;
  planName: string;
  period: "monthly" | "yearly";
  amount: number;
  midtransOrderId: string;
  snapToken?: string;
  status: "pending" | "settlement" | "expire" | "cancel";
  paymentType?: string;
  paidAt?: Date;
  processed: boolean;
  createdAt: Date;
}

export interface Settings {
  freeModeGlobal: boolean;
  reservedUsernames: string[];
  gracePeriodDays: number;
  /** Saklar pembayaran Midtrans. Mati = tombol Bayar nonaktif dan /api/orders menolak. */
  paymentsEnabled: boolean;
}
