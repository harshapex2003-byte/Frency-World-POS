import crypto from 'node:crypto';
import type { Category, Product, ServiceItem, UserSummary } from '@frency/shared';
import type { LocalDatabase } from '../db/sqliteAdapter';

export class InventoryService {
  constructor(private readonly db: LocalDatabase) {}

  listProducts(filters: { search?: string; categoryId?: string; onlyLowStock?: boolean; includeInactive?: boolean } = {}): Product[] {
    const clauses: string[] = ['1=1'];
    const params: unknown[] = [];

    if (!filters.includeInactive) {
      clauses.push('p.is_active = 1');
    }
    if (filters.categoryId) {
      clauses.push('p.category_id = ?');
      params.push(filters.categoryId);
    }
    if (filters.onlyLowStock) {
      clauses.push('p.stock_qty <= p.min_stock_level');
    }
    if (filters.search) {
      clauses.push('(p.name LIKE ? OR p.name_si LIKE ? OR p.sku LIKE ? OR p.barcode LIKE ?)');
      const q = `%${filters.search}%`;
      params.push(q, q, q, q);
    }

    const rows = this.db
      .prepare(
        `SELECT p.*, c.name as category_name, b.name as brand_name, s.name as supplier_name
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         LEFT JOIN brands b ON b.id = p.brand_id
         LEFT JOIN suppliers s ON s.id = p.supplier_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY p.is_frequently_sold DESC, p.name ASC`
      )
      .all(...params);

    return rows.map((r) => this.mapProduct(r));
  }

  findByBarcode(barcode: string): Product | null {
    const clean = barcode.trim();
    if (!clean) return null;
    const row = this.db
      .prepare(
        `SELECT p.*, c.name as category_name, b.name as brand_name, s.name as supplier_name
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         LEFT JOIN brands b ON b.id = p.brand_id
         LEFT JOIN suppliers s ON s.id = p.supplier_id
         WHERE p.is_active = 1 AND (p.barcode = ? OR p.sku = ? OR EXISTS (SELECT 1 FROM product_barcodes pb WHERE pb.product_id = p.id AND pb.barcode = ?))
         LIMIT 1`
      )
      .get(clean, clean, clean);
    return row ? this.mapProduct(row) : null;
  }

  generateUniqueBarcode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      // Internal EAN-13 style prefix 200 (store internal) + 9 digits + check digit
      const body = `200${Math.floor(100000000 + Math.random() * 899999999)}`;
      let sum = 0;
      for (let i = 0; i < 12; i++) {
        sum += Number(body[i]) * (i % 2 === 0 ? 1 : 3);
      }
      const check = (10 - (sum % 10)) % 10;
      const code = `${body}${check}`;
      const exists = this.db.prepare('SELECT id FROM products WHERE barcode = ?').get(code);
      if (!exists) return code;
    }
    return `FW${Date.now()}`;
  }

  upsertProduct(actor: UserSummary, input: Omit<Product, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Product {
    const now = new Date().toISOString();
    const id = input.id || crypto.randomUUID();
    const barcode = input.barcode.trim() || this.generateUniqueBarcode();
    const thumbHash = input.thumbnailHash ??
      (input.thumbnailDataUrl ? crypto.createHash('sha256').update(input.thumbnailDataUrl).digest('hex').slice(0, 32) : null);

    // Unique barcode validation
    const dupBarcode = this.db
      .prepare('SELECT id FROM products WHERE barcode = ? AND id != ?')
      .get(barcode, id);
    if (dupBarcode) {
      throw new Error(`Barcode '${barcode}' is already assigned to another product.`);
    }

    const existing = this.db.prepare('SELECT * FROM products WHERE id = ?').get(id);

    this.db.transaction(() => {
      if (existing) {
        if (
          Number(existing.purchase_price_cents) !== input.purchasePriceCents ||
          Number(existing.retail_price_cents) !== input.retailPriceCents
        ) {
          this.db
            .prepare(
              `INSERT INTO price_change_history (id, product_id, old_purchase_cents, new_purchase_cents, old_retail_cents, new_retail_cents, changed_by, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              crypto.randomUUID(),
              id,
              Number(existing.purchase_price_cents),
              input.purchasePriceCents,
              Number(existing.retail_price_cents),
              input.retailPriceCents,
              actor.fullName,
              now
            );
        }

        this.db
          .prepare(
            `UPDATE products SET
              name = ?, name_si = ?, sku = ?, barcode = ?, category_id = ?, brand_id = ?, supplier_id = ?,
              purchase_price_cents = ?, retail_price_cents = ?, wholesale_price_cents = ?,
              stock_qty = ?, min_stock_level = ?, unit_of_measure = ?, size = ?, colour = ?,
              variant_group = ?, image_data_url = ?, thumbnail_data_url = ?, thumbnail_hash = ?, thumbnail_url = ?,
              is_frequently_sold = ?, is_active = ?,
              version = COALESCE(version, 1) + 1, updated_at = ?
             WHERE id = ?`
          )
          .run(
            input.name,
            input.nameSi,
            input.sku,
            barcode,
            input.categoryId,
            input.brandId,
            input.supplierId,
            input.purchasePriceCents,
            input.retailPriceCents,
            input.wholesalePriceCents,
            input.stockQty,
            input.minStockLevel,
            input.unitOfMeasure,
            input.size,
            input.colour,
            input.variantGroup,
            input.imageDataUrl,
            input.thumbnailDataUrl ?? null,
            thumbHash,
            input.thumbnailUrl ?? null,
            input.isFrequentlySold ? 1 : 0,
            input.isActive ? 1 : 0,
            now,
            id
          );
      } else {
        this.db
          .prepare(
            `INSERT INTO products (
              id, name, name_si, sku, barcode, category_id, brand_id, supplier_id,
              purchase_price_cents, retail_price_cents, wholesale_price_cents,
              stock_qty, min_stock_level, unit_of_measure, size, colour, variant_group,
              image_data_url, thumbnail_data_url, thumbnail_hash, thumbnail_url,
              is_frequently_sold, is_active, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            id,
            input.name,
            input.nameSi,
            input.sku,
            barcode,
            input.categoryId,
            input.brandId,
            input.supplierId,
            input.purchasePriceCents,
            input.retailPriceCents,
            input.wholesalePriceCents,
            input.stockQty,
            input.minStockLevel,
            input.unitOfMeasure,
            input.size,
            input.colour,
            input.variantGroup,
            input.imageDataUrl,
            input.thumbnailDataUrl ?? null,
            thumbHash,
            input.thumbnailUrl ?? null,
            input.isFrequentlySold ? 1 : 0,
            input.isActive ? 1 : 0,
            now,
            now
          );

        if (input.stockQty > 0) {
          this.db
            .prepare(
              `INSERT INTO stock_movements (
                id, product_id, movement_type, qty_change, previous_qty, new_qty, unit_cost_cents,
                reason, approval_status, performed_by, created_at
              ) VALUES (?, ?, 'ADJUSTMENT_ADD', ?, 0, ?, ?, 'Opening stock', 'APPROVED', ?, ?)`
            )
            .run(crypto.randomUUID(), id, input.stockQty, input.stockQty, input.purchasePriceCents, actor.id, now);
        }
      }

      const saved = this.listProducts({ includeInactive: true }).find((p) => p.id === id);
      const verRow = this.db.prepare('SELECT version FROM products WHERE id = ?').get(id);
      const ver = Number(verRow?.version || 1);
      if (saved) {
        const { imageDataUrl: _localOnly, ...cloudSafe } = saved;
        this.db
          .prepare(
            `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
             VALUES (?, 'PRODUCT', ?, 'UPSERT', ?, ?, 'PENDING', ?)`
          )
          .run(crypto.randomUUID(), id, ver, JSON.stringify({ ...cloudSafe, version: ver, isNew: !existing }), now);
      }
    });

    return this.listProducts({ includeInactive: true }).find((p) => p.id === id)!;
  }

  adjustStock(
    actor: UserSummary,
    input: {
      productId: string;
      movementType: 'PURCHASE' | 'ADJUSTMENT_ADD' | 'ADJUSTMENT_SUB' | 'DAMAGED' | 'MISSING' | 'SUPPLIER_RETURN';
      qty: number;
      unitCostCents?: number;
      reason: string;
    }
  ): void {
    const now = new Date().toISOString();
    const isAddition = input.movementType === 'PURCHASE' || input.movementType === 'ADJUSTMENT_ADD';
    const delta = isAddition ? Math.abs(input.qty) : -Math.abs(input.qty);

    this.db.transaction(() => {
      const prod = this.db.prepare('SELECT stock_qty, purchase_price_cents FROM products WHERE id = ?').get(input.productId);
      if (!prod) throw new Error('Product not found.');
      const prev = Number(prod.stock_qty);
      const next = Math.max(0, prev + delta);
      const unitCost = input.unitCostCents ?? Number(prod.purchase_price_cents);

      this.db
        .prepare('UPDATE products SET stock_qty = ?, purchase_price_cents = ?, version = COALESCE(version, 1) + 1, updated_at = ? WHERE id = ?')
        .run(next, input.movementType === 'PURCHASE' && input.unitCostCents ? input.unitCostCents : Number(prod.purchase_price_cents), now, input.productId);

      const movId = crypto.randomUUID();
      this.db
        .prepare(
          `INSERT INTO stock_movements (
            id, product_id, movement_type, qty_change, previous_qty, new_qty, unit_cost_cents,
            reason, approval_status, performed_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'APPROVED', ?, ?)`
        )
        .run(movId, input.productId, input.movementType, delta, prev, next, unitCost, input.reason, actor.id, now);

      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, idempotency_key, payload_json, status, created_at)
           VALUES (?, 'STOCK_MOVEMENT', ?, 'UPSERT', 1, ?, ?, 'PENDING', ?)`
        )
        .run(
          crypto.randomUUID(),
          movId,
          movId,
          JSON.stringify({
            id: movId,
            productId: input.productId,
            movementType: input.movementType,
            qtyChange: delta,
            previousQty: prev,
            newQty: next,
            unitCostCents: unitCost,
            referenceId: null,
            reason: input.reason,
            performedBy: actor.fullName,
            createdAt: now,
          }),
          now
        );

      if (input.movementType === 'PURCHASE' && input.unitCostCents) {
        this.queueProductSync(input.productId, now);
      }
    });
  }

  receivePurchaseStock(
    actor: UserSummary,
    input: {
      supplierId: string | null;
      paidCents: number;
      notes: string;
      items: Array<{ productId: string; qty: number; unitCostCents: number }>;
    }
  ): string {
    const now = new Date().toISOString();
    const purchaseId = crypto.randomUUID();
    const purchaseNumber = `PO-${Date.now().toString().slice(-8)}`;
    const totalCents = input.items.reduce((s, i) => s + Math.round(i.qty * i.unitCostCents), 0);
    const outstanding = Math.max(0, totalCents - input.paidCents);

    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO purchases (id, purchase_number, supplier_id, total_cents, paid_cents, status, notes, received_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          purchaseId,
          purchaseNumber,
          input.supplierId,
          totalCents,
          input.paidCents,
          outstanding > 0 ? 'PARTIALLY_PAID' : 'PAID',
          input.notes,
          actor.id,
          now
        );

      for (const item of input.items) {
        this.db
          .prepare(
            `INSERT INTO purchase_items (id, purchase_id, product_id, qty, unit_cost_cents, total_cents)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(crypto.randomUUID(), purchaseId, item.productId, item.qty, item.unitCostCents, Math.round(item.qty * item.unitCostCents));

        this.adjustStock(actor, {
          productId: item.productId,
          movementType: 'PURCHASE',
          qty: item.qty,
          unitCostCents: item.unitCostCents,
          reason: `Stock Received ${purchaseNumber}`,
        });
      }

      if (input.supplierId && outstanding > 0) {
        this.db
          .prepare('UPDATE suppliers SET outstanding_balance_cents = outstanding_balance_cents + ?, version = COALESCE(version, 1) + 1, updated_at = ? WHERE id = ?')
          .run(outstanding, now, input.supplierId);
        const sup = this.db.prepare('SELECT * FROM suppliers WHERE id = ?').get(input.supplierId);
        if (sup) {
          this.db
            .prepare(
              `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
               VALUES (?, 'SUPPLIER', ?, 'UPSERT', ?, ?, 'PENDING', ?)`
            )
            .run(
              crypto.randomUUID(),
              input.supplierId,
              Number(sup.version || 1),
              JSON.stringify({
                id: sup.id,
                name: sup.name,
                phone: sup.phone || '',
                address: sup.address || '',
                email: sup.email || '',
                outstanding_balance_cents: Number(sup.outstanding_balance_cents || 0),
                notes: sup.notes || '',
                is_active: Number(sup.is_active) === 1,
                version: Number(sup.version || 1),
                updated_at: now,
              }),
              now
            );
        }
      }
    });

    return purchaseNumber;
  }

  // Physical Stock Counting
  createStockCountSession(actor: UserSummary, scope: 'ALL' | 'CATEGORY', categoryId: string | null, notes: string): string {
    const now = new Date().toISOString();
    const sessionId = crypto.randomUUID();
    const sessionNumber = `CNT-${Date.now().toString().slice(-7)}`;

    const products = this.listProducts({ categoryId: scope === 'CATEGORY' && categoryId ? categoryId : undefined });

    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO stock_count_sessions (id, session_number, scope, category_id, status, notes, created_by, created_at)
           VALUES (?, ?, ?, ?, 'DRAFT', ?, ?, ?)`
        )
        .run(sessionId, sessionNumber, scope, categoryId, notes, actor.id, now);

      for (const p of products) {
        this.db
          .prepare(
            `INSERT INTO stock_count_items (id, session_id, product_id, system_qty, counted_qty, damaged_qty, difference_qty, reason, counted_at)
             VALUES (?, ?, ?, ?, ?, 0, 0, '', ?)`
          )
          .run(crypto.randomUUID(), sessionId, p.id, p.stockQty, p.stockQty, now);
      }
    });

    return sessionId;
  }

  listStockCountSessions(): Record<string, unknown>[] {
    return this.db
      .prepare(
        `SELECT s.*, u.full_name as created_by_name, c.name as category_name
         FROM stock_count_sessions s
         LEFT JOIN users u ON u.id = s.created_by
         LEFT JOIN categories c ON c.id = s.category_id
         ORDER BY s.created_at DESC`
      )
      .all();
  }

  getStockCountItems(sessionId: string): Record<string, unknown>[] {
    return this.db
      .prepare(
        `SELECT sci.*, p.name as product_name, p.sku, p.barcode
         FROM stock_count_items sci
         JOIN products p ON p.id = sci.product_id
         WHERE sci.session_id = ?
         ORDER BY p.name ASC`
      )
      .all(sessionId);
  }

  updateStockCountItem(itemId: string, countedQty: number, damagedQty: number, reason: string): void {
    const row = this.db.prepare('SELECT system_qty FROM stock_count_items WHERE id = ?').get(itemId);
    if (!row) throw new Error('Stock count item not found.');
    const diff = countedQty - Number(row.system_qty);
    this.db
      .prepare('UPDATE stock_count_items SET counted_qty = ?, damaged_qty = ?, difference_qty = ?, reason = ?, counted_at = ? WHERE id = ?')
      .run(countedQty, damagedQty, diff, reason, new Date().toISOString(), itemId);
  }

  submitStockCountSession(sessionId: string): void {
    this.db
      .prepare("UPDATE stock_count_sessions SET status = 'PENDING_APPROVAL', submitted_at = ? WHERE id = ? AND status = 'DRAFT'")
      .run(new Date().toISOString(), sessionId);
  }

  approveStockCountSession(actor: UserSummary, sessionId: string, approve: boolean): void {
    const now = new Date().toISOString();
    const session = this.db.prepare('SELECT * FROM stock_count_sessions WHERE id = ?').get(sessionId);
    if (!session) throw new Error('Stock count session not found.');
    if (String(session.status) !== 'PENDING_APPROVAL') {
      throw new Error('Only pending sessions can be approved or rejected.');
    }

    this.db.transaction(() => {
      if (!approve) {
        this.db
          .prepare("UPDATE stock_count_sessions SET status = 'REJECTED', approved_by = ?, approved_at = ? WHERE id = ?")
          .run(actor.id, now, sessionId);
        return;
      }

      const items = this.db.prepare('SELECT * FROM stock_count_items WHERE session_id = ?').all(sessionId);
      for (const item of items) {
        const diff = Number(item.difference_qty);
        if (diff !== 0) {
          const prod = this.db.prepare('SELECT stock_qty, purchase_price_cents FROM products WHERE id = ?').get(item.product_id);
          if (!prod) continue;
          const prev = Number(prod.stock_qty);
          const next = Number(item.counted_qty);
          this.db.prepare('UPDATE products SET stock_qty = ?, updated_at = ? WHERE id = ?').run(next, now, item.product_id);
          const movId = crypto.randomUUID();
          const qtyChange = next - prev;
          this.db
            .prepare(
              `INSERT INTO stock_movements (
                id, product_id, movement_type, qty_change, previous_qty, new_qty, unit_cost_cents,
                reference_id, reason, approval_status, performed_by, approved_by, created_at
              ) VALUES (?, ?, 'STOCK_COUNT', ?, ?, ?, ?, ?, ?, 'APPROVED', ?, ?, ?)`
            )
            .run(
              movId,
              item.product_id,
              qtyChange,
              prev,
              next,
              Number(prod.purchase_price_cents),
              sessionId,
              String(item.reason || `Physical Count ${session.session_number}`),
              String(session.created_by),
              actor.id,
              now
            );
          this.db
            .prepare(
              `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, idempotency_key, payload_json, status, created_at)
               VALUES (?, 'STOCK_MOVEMENT', ?, 'UPSERT', 1, ?, ?, 'PENDING', ?)`
            )
            .run(
              crypto.randomUUID(),
              movId,
              movId,
              JSON.stringify({
                id: movId,
                productId: item.product_id,
                movementType: 'STOCK_COUNT',
                qtyChange,
                previousQty: prev,
                newQty: next,
                unitCostCents: Number(prod.purchase_price_cents),
                referenceId: sessionId,
                reason: String(item.reason || `Physical Count ${session.session_number}`),
                performedBy: actor.fullName,
                createdAt: now,
              }),
              now
            );
        }
      }

      this.db
        .prepare("UPDATE stock_count_sessions SET status = 'APPROVED', approved_by = ?, approved_at = ? WHERE id = ?")
        .run(actor.id, now, sessionId);

      const savedSession = this.db.prepare('SELECT * FROM stock_count_sessions WHERE id = ?').get(sessionId);
      const savedItems = this.db.prepare('SELECT * FROM stock_count_items WHERE session_id = ?').all(sessionId);
      if (savedSession) {
        this.db
          .prepare(
            `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
             VALUES (?, 'STOCK_COUNT', ?, 'UPSERT', 1, ?, 'PENDING', ?)`
          )
          .run(
            crypto.randomUUID(),
            sessionId,
            JSON.stringify({
              id: savedSession.id,
              session_number: savedSession.session_number,
              scope: savedSession.scope,
              category_id: savedSession.category_id,
              status: savedSession.status,
              notes: savedSession.notes || '',
              items_json: savedItems,
              created_by: savedSession.created_by,
              approved_by: actor.fullName,
              created_at: savedSession.created_at,
              approved_at: savedSession.approved_at,
              updated_at: now,
            }),
            now
          );
      }
    });
  }

  listServices(): ServiceItem[] {
    const rows = this.db.prepare('SELECT * FROM services WHERE is_active = 1 ORDER BY category ASC, name ASC').all();
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      nameSi: String(r.name_si),
      code: String(r.code),
      category: String(r.category),
      pricingUnit: String(r.pricing_unit) as ServiceItem['pricingUnit'],
      defaultPriceCents: Number(r.default_price_cents),
      costEstimateCents: Number(r.cost_estimate_cents),
      materialProductId: r.material_product_id ? String(r.material_product_id) : null,
      materialQtyPerUnit: Number(r.material_qty_per_unit || 0),
      isActive: Number(r.is_active) === 1,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  upsertService(input: Omit<ServiceItem, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): void {
    const now = new Date().toISOString();
    const id = input.id || crypto.randomUUID();
    const existing = this.db.prepare('SELECT id FROM services WHERE id = ?').get(id);
    this.db.transaction(() => {
      if (existing) {
        this.db
          .prepare(
            `UPDATE services SET name = ?, name_si = ?, code = ?, category = ?, pricing_unit = ?,
              default_price_cents = ?, cost_estimate_cents = ?, material_product_id = ?, material_qty_per_unit = ?,
              is_active = ?, version = COALESCE(version, 1) + 1, updated_at = ? WHERE id = ?`
          )
          .run(
            input.name,
            input.nameSi,
            input.code,
            input.category,
            input.pricingUnit,
            input.defaultPriceCents,
            input.costEstimateCents,
            input.materialProductId ?? null,
            input.materialQtyPerUnit,
            input.isActive ? 1 : 0,
            now,
            id
          );
      } else {
        this.db
          .prepare(
            `INSERT INTO services (id, name, name_si, code, category, pricing_unit, default_price_cents, cost_estimate_cents, material_product_id, material_qty_per_unit, is_active, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            id,
            input.name,
            input.nameSi,
            input.code,
            input.category,
            input.pricingUnit,
            input.defaultPriceCents,
            input.costEstimateCents,
            input.materialProductId ?? null,
            input.materialQtyPerUnit,
            input.isActive ? 1 : 0,
            now,
            now
          );
      }
      const saved = this.db.prepare('SELECT * FROM services WHERE id = ?').get(id)!;
      const ver = Number(saved.version || 1);
      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
           VALUES (?, 'SERVICE', ?, 'UPSERT', ?, ?, 'PENDING', ?)`
        )
        .run(
          crypto.randomUUID(),
          id,
          ver,
          JSON.stringify({
            id,
            name: saved.name,
            name_si: saved.name_si || '',
            code: saved.code,
            category: saved.category || 'Printing',
            pricing_unit: saved.pricing_unit,
            default_price_cents: Number(saved.default_price_cents || 0),
            cost_estimate_cents: Number(saved.cost_estimate_cents || 0),
            material_product_id: saved.material_product_id ?? null,
            material_qty_per_unit: Number(saved.material_qty_per_unit || 0),
            is_active: Number(saved.is_active) === 1,
            version: ver,
            updated_at: now,
          }),
          now
        );
    });
  }

  listCategories(includeArchived = false): Category[] {
    const where = includeArchived ? '1=1' : 'c.is_archived = 0';
    const rows = this.db
      .prepare(
        `SELECT c.*, pc.name as parent_name,
          (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_active = 1) as product_count,
          (SELECT COALESCE(SUM(p.stock_qty), 0) FROM products p WHERE p.category_id = c.id AND p.is_active = 1) as total_stock_qty,
          (SELECT COALESCE(SUM(p.stock_qty * p.purchase_price_cents), 0) FROM products p WHERE p.category_id = c.id AND p.is_active = 1) as stock_valuation_cents
         FROM categories c
         LEFT JOIN categories pc ON pc.id = c.parent_id
         WHERE ${where}
         ORDER BY c.display_order ASC, c.name ASC`
      )
      .all();
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      nameSi: String(r.name_si || ''),
      parentId: r.parent_id ? String(r.parent_id) : null,
      parentName: r.parent_name ? String(r.parent_name) : null,
      icon: String(r.icon || 'Tag'),
      color: String(r.color || '#172554'),
      displayOrder: Number(r.display_order || 0),
      isActive: Number(r.is_active ?? 1) === 1,
      isArchived: Number(r.is_archived ?? 0) === 1,
      productCount: Number(r.product_count ?? 0),
      totalStockQty: Number(r.total_stock_qty ?? 0),
      stockValuationCents: Number(r.stock_valuation_cents ?? 0),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at || r.created_at),
    }));
  }

  upsertCategory(input: {
    id?: string;
    name: string;
    nameSi?: string;
    parentId?: string | null;
    icon?: string;
    color?: string;
    displayOrder?: number;
    isActive?: boolean;
    isArchived?: boolean;
  }): Category[] {
    const cleanName = input.name.trim();
    if (!cleanName) throw new Error('Category name is required.');
    const id = input.id || crypto.randomUUID();
    const now = new Date().toISOString();

    const dup = this.db
      .prepare('SELECT id FROM categories WHERE LOWER(name) = LOWER(?) AND id != ?')
      .get(cleanName, id);
    if (dup) throw new Error(`Category "${cleanName}" already exists.`);

    // Prevent circular parent hierarchy
    let cursor = input.parentId || null;
    while (cursor) {
      if (cursor === id) throw new Error('Circular parent category relationship is not allowed.');
      const p = this.db.prepare('SELECT parent_id FROM categories WHERE id = ?').get(cursor);
      cursor = p?.parent_id ? String(p.parent_id) : null;
    }

    const existing = this.db.prepare('SELECT id FROM categories WHERE id = ?').get(id);
    this.db.transaction(() => {
      if (existing) {
        this.db
          .prepare(
            `UPDATE categories SET name = ?, name_si = ?, parent_id = ?, icon = ?, color = ?, display_order = ?, is_active = ?, is_archived = ?, version = COALESCE(version, 1) + 1, updated_at = ?
             WHERE id = ?`
          )
          .run(
            cleanName,
            (input.nameSi || '').trim(),
            input.parentId || null,
            input.icon || 'Tag',
            input.color || '#172554',
            input.displayOrder ?? 0,
            input.isActive !== false ? 1 : 0,
            input.isArchived ? 1 : 0,
            now,
            id
          );
      } else {
        this.db
          .prepare(
            `INSERT INTO categories (id, name, name_si, parent_id, icon, color, display_order, is_active, is_archived, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            id,
            cleanName,
            (input.nameSi || '').trim(),
            input.parentId || null,
            input.icon || 'Tag',
            input.color || '#172554',
            input.displayOrder ?? 0,
            input.isActive !== false ? 1 : 0,
            input.isArchived ? 1 : 0,
            now,
            now
          );
      }

      const catRow = this.db.prepare('SELECT version FROM categories WHERE id = ?').get(id);
      const catVersion = Number(catRow?.version || 1);
      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
           VALUES (?, 'CATEGORY', ?, 'UPSERT', ?, ?, 'PENDING', ?)`
        )
        .run(
          crypto.randomUUID(),
          id,
          catVersion,
          JSON.stringify({
            id,
            name: cleanName,
            name_si: (input.nameSi || '').trim(),
            parent_id: input.parentId || null,
            icon: input.icon || 'Tag',
            color: input.color || '#172554',
            display_order: input.displayOrder ?? 0,
            is_active: input.isActive !== false,
            is_archived: Boolean(input.isArchived),
            version: catVersion,
            updated_at: now,
          }),
          now
        );
    });
    return this.listCategories(true);
  }

  reassignCategoryProducts(fromCategoryId: string, toCategoryId: string | null): number {
    const now = new Date().toISOString();
    const affected = this.db.prepare('SELECT id FROM products WHERE category_id = ?').all(fromCategoryId);
    this.db.transaction(() => {
      this.db
        .prepare('UPDATE products SET category_id = ?, version = COALESCE(version, 1) + 1, updated_at = ? WHERE category_id = ?')
        .run(toCategoryId, now, fromCategoryId);
      for (const r of affected) {
        this.queueProductSync(String(r.id), now);
      }
    });
    return affected.length;
  }

  archiveCategory(id: string, archive: boolean): void {
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db
        .prepare('UPDATE categories SET is_archived = ?, is_active = ?, version = COALESCE(version, 1) + 1, updated_at = ? WHERE id = ?')
        .run(archive ? 1 : 0, archive ? 0 : 1, now, id);
      const c = this.db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
      if (c) {
        const catVersion = Number(c.version || 1);
        this.db
          .prepare(
            `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
             VALUES (?, 'CATEGORY', ?, 'UPSERT', ?, ?, 'PENDING', ?)`
          )
          .run(
            crypto.randomUUID(),
            id,
            catVersion,
            JSON.stringify({
              id: c.id,
              name: c.name,
              name_si: c.name_si || '',
              parent_id: c.parent_id || null,
              icon: c.icon || 'Tag',
              color: c.color || '#172554',
              display_order: Number(c.display_order || 0),
              is_active: Number(c.is_active) === 1,
              is_archived: Number(c.is_archived) === 1,
              version: catVersion,
              updated_at: now,
            }),
            now
          );
      }
    });
  }

  listBrands(): Array<{ id: string; name: string }> {
    return this.db
      .prepare('SELECT * FROM brands ORDER BY name ASC')
      .all()
      .map((r) => ({ id: String(r.id), name: String(r.name) }));
  }

  upsertBrand(name: string): void {
    this.db
      .prepare('INSERT OR IGNORE INTO brands (id, name, created_at) VALUES (?, ?, ?)')
      .run(crypto.randomUUID(), name.trim(), new Date().toISOString());
  }

  listStockMovements(limit = 200): Record<string, unknown>[] {
    return this.db
      .prepare(
        `SELECT sm.*, p.name as product_name, p.sku, u.full_name as user_name
         FROM stock_movements sm
         JOIN products p ON p.id = sm.product_id
         LEFT JOIN users u ON u.id = sm.performed_by
         ORDER BY sm.created_at DESC LIMIT ?`
      )
      .all(limit);
  }

  private queueProductSync(productId: string, now: string): void {
    const saved = this.listProducts({ includeInactive: true }).find((p) => p.id === productId);
    if (!saved) return;
    const verRow = this.db.prepare('SELECT version FROM products WHERE id = ?').get(productId);
    const ver = Number(verRow?.version || 1);
    const { imageDataUrl: _localOnly, ...cloudSafe } = saved;
    this.db
      .prepare(
        `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
         VALUES (?, 'PRODUCT', ?, 'UPSERT', ?, ?, 'PENDING', ?)`
      )
      .run(crypto.randomUUID(), productId, ver, JSON.stringify({ ...cloudSafe, version: ver }), now);
  }

  private mapProduct(r: Record<string, unknown>): Product {
    return {
      id: String(r.id),
      name: String(r.name),
      nameSi: String(r.name_si || ''),
      sku: String(r.sku),
      barcode: String(r.barcode || ''),
      categoryId: r.category_id ? String(r.category_id) : null,
      categoryName: r.category_name ? String(r.category_name) : undefined,
      brandId: r.brand_id ? String(r.brand_id) : null,
      brandName: r.brand_name ? String(r.brand_name) : undefined,
      supplierId: r.supplier_id ? String(r.supplier_id) : null,
      supplierName: r.supplier_name ? String(r.supplier_name) : undefined,
      purchasePriceCents: Number(r.purchase_price_cents),
      retailPriceCents: Number(r.retail_price_cents),
      wholesalePriceCents: r.wholesale_price_cents !== null && r.wholesale_price_cents !== undefined ? Number(r.wholesale_price_cents) : null,
      stockQty: Number(r.stock_qty),
      minStockLevel: Number(r.min_stock_level),
      unitOfMeasure: String(r.unit_of_measure || 'pcs'),
      size: String(r.size || ''),
      colour: String(r.colour || ''),
      variantGroup: String(r.variant_group || ''),
      imageDataUrl: r.image_data_url ? String(r.image_data_url) : null,
      thumbnailDataUrl: r.thumbnail_data_url ? String(r.thumbnail_data_url) : null,
      thumbnailHash: r.thumbnail_hash ? String(r.thumbnail_hash) : null,
      thumbnailUrl: r.thumbnail_url ? String(r.thumbnail_url) : null,
      isFrequentlySold: Number(r.is_frequently_sold) === 1,
      isActive: Number(r.is_active) === 1,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }
}
