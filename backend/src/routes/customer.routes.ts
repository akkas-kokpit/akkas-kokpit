import { Router } from "express";

import { prisma } from "../config/env.js";
import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { normalizeSearch } from "../utils/customer-search.js";

const isTcLike = (value: string | null) => /^\d{11}$/.test(value ?? "");

/** Firma (cari) listesi: formlarda firma adı önerisi için */
export const customerRouter = Router();

customerRouter.use(authenticate, requirePasswordChanged);

/**
 * GET /api/customers/search?q=akk&limit=10
 * Ad, ünvan, vergi no, ilçe ve şehirde arar. Büyük/küçük harf ve Türkçe karakter fark etmez.
 * TC Kimlik No döndürülmez. Teklif hazırlama izni olanlar da kullanır.
 */
customerRouter.get(
  "/search",
  // Teklif hazırlayan da firma seçebilsin
  requirePermission("companies:suggest", "offers:create"),
  async (req, res, next) => {
    try {
      const q = normalizeSearch(String(req.query.q ?? "")).slice(0, 100);
      const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 25);

      if (q.length < 2) {
        res.status(200).json({ customers: [] });
        return;
      }

      const words = q.split(" ").filter(Boolean).slice(0, 6);
      const rows = await prisma.customer.findMany({
        where: {
          isActive: true,
          AND: words.map((word) => ({ searchText: { contains: word } })),
        },
        select: {
          id: true,
          name: true,
          title: true,
          address1: true,
          address2: true,
          district: true,
          city: true,
          taxOffice: true,
          taxNumber: true,
        },
        orderBy: { name: "asc" },
        take: 100,
      });

      // Adı aranan metinle başlayanlar öne
      const startsWith = (value: string | null) => normalizeSearch(value ?? "").startsWith(q);
      const customers = rows
        .map((row) => ({
          rank: startsWith(row.name) ? 0 : startsWith(row.title) ? 1 : 2,
          row,
        }))
        .sort((a, b) => a.rank - b.rank)
        .slice(0, limit)
        .map(({ row }) => ({
          ...row,
          // 11 haneli "vergi no" şahıs firmasında TC'dir: gösterme
          taxNumber: isTcLike(row.taxNumber) ? null : row.taxNumber,
          /** Formlardaki tek satırlık adres alanı için birleşik adres */
          fullAddress: [
            row.address1,
            row.address2,
            [row.district, row.city].filter(Boolean).join(" / "),
          ]
            .filter(Boolean)
            .join(" "),
        }));

      res.status(200).json({ customers });
    } catch (error) {
      next(error);
    }
  },
);