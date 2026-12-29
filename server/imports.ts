/** Bulk import from Excel. The preview and the import run the same checks, so a row the preview accepts is a row that saves. */
import type { Express } from "express";
import multer from "multer";
import { inArray, sql } from "drizzle-orm";
import { contacts, tenantAssignments, users, type Block, type Property } from "@shared/schema";
import { normalizePhoneForStorage } from "@shared/phoneCountryCodes";
import { db } from "./db";
import { isAuthenticated, requireCompanyModule, requireRole } from "./auth";
import { unknownPasswordHash } from "./loginProtection";
import { storage } from "./storage";

type Entity = "tenants" | "properties" | "blocks" | "assets";
type Problem = { column: string; message: string };
type Column = { name: string; example: string; required?: boolean };

const TEMPLATES: Record<Entity, Column[]> = {
  tenants: [
    { name: "firstName", example: "John", required: true },
    { name: "lastName", example: "Doe", required: true },
    { name: "email", example: "john.doe@example.com", required: true },
    { name: "phone", example: "+44 7123 456789" },
    { name: "propertyName", example: "Flat 1A, Oak House" },
    { name: "leaseStartDate", example: "2026-01-01" },
    { name: "leaseEndDate", example: "2026-12-31" },
    { name: "monthlyRent", example: "950.00" },
    { name: "depositAmount", example: "1095.00" },
    { name: "rentDueDay", example: "1" },
    { name: "notes", example: "Example tenant notes" },
  ],
  properties: [
    { name: "name", example: "Flat 1A", required: true },
    { name: "address", example: "123 High Street, London, SW1A 1AA", required: true },
    { name: "blockName", example: "Oak House" },
    { name: "propertyType", example: "apartment" },
    { name: "sqft", example: "850" },
  ],
  blocks: [
    { name: "name", example: "Oak House", required: true },
    { name: "address", example: "100 High Street, London, SW1A 1AA", required: true },
    { name: "notes", example: "Main residential block" },
  ],
  assets: [
    { name: "propertyName", example: "Flat 1A, Oak House", required: true },
    { name: "name", example: "Samsung Refrigerator", required: true },
    { name: "category", example: "Appliances" },
    { name: "location", example: "Kitchen" },
    { name: "condition", example: "5", required: true },
    { name: "cleanliness", example: "5" },
    { name: "serialNumber", example: "RF123456" },
    { name: "modelNumber", example: "RS27T5200SR" },
    { name: "supplier", example: "Currys" },
    { name: "purchasePrice", example: "799.99" },
    { name: "notes", example: "Under warranty" },
  ],
};

const INSTRUCTIONS = [
  "Import Instructions",
  "",
  "1. Fields marked with * are required",
  "2. Delete the example row before importing your data",
  "3. Dates should be Excel dates or typed as YYYY-MM-DD",
  "4. Condition: 1=Needs replacement, 2=Poor, 3=Fair, 4=Good, 5=Excellent",
  "5. Cleanliness: 1 or 2=Needs cleaning, 3=Acceptable, 4=Clean, 5=Very clean",
  "6. Property and block names must match existing records, and only one record may have that name",
  "7. Each tenant needs their own email address that isn't already used in Inspect360",
  "8. Rent, deposit and rent due day (1 to 28) are optional. Rent needs a lease start date",
  "9. Imported tenants aren't emailed. They set a password with \"Forgot password\" on the login page",
];

const CONDITION = { 1: "needs_replacement", 2: "poor", 3: "fair", 4: "good", 5: "excellent" } as const;
const CLEANLINESS = { 1: "needs_cleaning", 2: "needs_cleaning", 3: "acceptable", 4: "clean", 5: "very_clean" } as const;

const isEntity = (value: string): value is Entity => Object.hasOwn(TEMPLATES, value);
const key = (name: string) => name.replace(/[*\s]/g, "").toLowerCase();
const startOfToday = () => new Date(new Date().toISOString().slice(0, 10));

class BadFile extends Error {}

/** One spreadsheet row. Reading a cell notes what is wrong with it. */
class Row {
  problems: Problem[] = [];
  constructor(readonly rowNum: number, private cells: Record<string, unknown>, private date1904: boolean) {}

  fail(column: string, message: string): null {
    this.problems.push({ column, message });
    return null;
  }

  text(column: string, max = 10_000): string | null {
    const value = String(this.cells[key(column)] ?? "").trim();
    if (value.length > max) return this.fail(column, `Must be ${max} characters or fewer`);
    return value || null;
  }

  required(column: string, label: string, max = 255): string {
    const before = this.problems.length;
    const value = this.text(column, max);
    if (!value && this.problems.length === before) this.fail(column, `${label} is required`);
    return value ?? "";
  }

  date(column: string): Date | null {
    const raw = this.cells[key(column)];
    let date: Date | null = null;
    if (typeof raw === "number") {
      // Excel keeps dates as a count of days.
      date = new Date(Date.UTC(1899, 11, 30) + Math.floor(raw + (this.date1904 ? 1462 : 0)) * 86_400_000);
    } else {
      const text = this.text(column);
      if (!text) return null;
      const typed = /^(\d{4}-\d{2}-\d{2})(T[\d:.]+Z?)?$/.exec(text)?.[1];
      if (typed) date = new Date(typed);
      // 2026-02-31 would otherwise quietly become 3 March.
      if (!typed || Number.isNaN(date!.getTime()) || date!.toISOString().slice(0, 10) !== typed) {
        return this.fail(column, `"${text}" isn't a date. Use an Excel date or type it as YYYY-MM-DD`);
      }
    }
    const year = date!.getUTCFullYear();
    return year >= 1950 && year <= 2150 ? date : this.fail(column, "This date doesn't look right. Use an Excel date or type it as YYYY-MM-DD");
  }

  money(column: string): string | null {
    const text = this.text(column);
    if (!text) return null;
    const plain = text.replace(/^[£$€]\s*/, "");
    if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(plain)) return this.fail(column, `"${text}" isn't an amount. Use a number such as 950.00`);
    const amount = Number(plain.replace(/,/g, ""));
    return amount < 100_000_000 ? amount.toFixed(2) : this.fail(column, "This amount is too large");
  }

  whole(column: string, min: number, max: number): number | null {
    const text = this.text(column);
    if (!text) return null;
    const value = Number(text);
    return Number.isInteger(value) && value >= min && value <= max ? value : this.fail(column, `Must be a whole number from ${min} to ${max}`);
  }

  /** The one record with this name. */
  named<T extends { name: string }>(column: string, label: string, records: Map<string, T[]>): T | null {
    const name = this.text(column);
    if (!name) return null;
    const found = records.get(name.toLowerCase()) ?? [];
    if (found.length === 1) return found[0];
    return this.fail(column, found.length ? `${found.length} ${label === "Property" ? "properties" : "blocks"} are called "${name}". Give each its own name first` : `${label} "${name}" not found`);
  }

  has(column: string) {
    return !!String(this.cells[key(column)] ?? "").trim();
  }
}

async function readRows(entity: Entity, buffer: Buffer): Promise<{ rows: Row[]; ignoredColumns: string[] }> {
  const XLSX = await import("xlsx");
  let sheet, date1904, lines: unknown[][];
  try {
    const workbook = XLSX.read(buffer, { type: "buffer" });
    sheet = workbook.Sheets[workbook.SheetNames[0]];
    date1904 = !!workbook.Workbook?.WBProps?.date1904;
    lines = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: true });
  } catch {
    throw new BadFile("This file couldn't be read. Save it as an Excel file (.xlsx) and try again");
  }
  const firstRow = sheet["!ref"] ? XLSX.utils.decode_range(sheet["!ref"]).s.r + 1 : 1;
  const headers = Array.from(lines[0] ?? [], (h) => String(h ?? "").trim());
  const known = new Set(TEMPLATES[entity].map((c) => key(c.name)));
  const missing = TEMPLATES[entity].filter((c) => c.required && !headers.some((h) => key(h) === key(c.name)));
  if (missing.length) throw new BadFile(`The first row must have these columns: ${missing.map((c) => c.name).join(", ")}. Download the template to see the layout`);

  const rows = lines.slice(1).flatMap((line, i) => {
    if (!line?.some((cell) => String(cell ?? "").trim())) return [];
    const cells = Object.fromEntries(headers.flatMap((h, c) => (known.has(key(h)) ? [[key(h), line[c]]] : [])));
    return [new Row(firstRow + 1 + i, cells, date1904)];
  });
  if (!rows.length) throw new BadFile("The file has no rows to import");
  return { rows, ignoredColumns: headers.filter((h) => h && !known.has(key(h))) };
}

type Context = { organizationId: string; userId: string; properties: Map<string, Property[]>; blocks: Map<string, Block[]>; takenEmails: Set<string> };
/** `save` returns a warning when the record is in but something about it needs attention. */
type Ready = { rowNum: number; data: Record<string, unknown>; startedLeaseWithRent?: boolean; save: () => Promise<string | void> };

const byName = <T extends { name: string }>(records: T[]) => {
  const map = new Map<string, T[]>();
  for (const record of records) {
    const name = record.name.trim().toLowerCase();
    map.set(name, [...(map.get(name) ?? []), record]);
  }
  return map;
};

function checkTenant(row: Row, c: Context): Omit<Ready, "rowNum"> {
  const firstName = row.required("firstName", "First name");
  const lastName = row.required("lastName", "Last name");
  const email = row.required("email", "Email").toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) row.fail("email", "Invalid email format");
  else if (c.takenEmails.has(email)) row.fail("email", "This email is already used by another account or another row in this file");
  if (email) c.takenEmails.add(email);
  const phone = row.text("phone", 50);
  const property = row.named("propertyName", "Property", c.properties);
  const leaseStartDate = row.date("leaseStartDate");
  const leaseEndDate = row.date("leaseEndDate");
  const monthlyRent = row.money("monthlyRent");
  const depositAmount = row.money("depositAmount");
  const rentDueDay = row.whole("rentDueDay", 1, 28);
  const notes = row.text("notes");
  if (leaseStartDate && leaseEndDate && leaseEndDate < leaseStartDate) row.fail("leaseEndDate", "The lease ends before it starts");
  if (Number(monthlyRent) > 0 && !row.has("leaseStartDate")) row.fail("leaseStartDate", "Rent needs a lease start date");
  const tenancyColumn = ["leaseStartDate", "leaseEndDate", "monthlyRent", "depositAmount", "rentDueDay", "notes"].find((name) => row.has(name));
  if (tenancyColumn && !row.has("propertyName")) row.fail("propertyName", `Add the property, or ${tenancyColumn} can't be saved`);

  return {
    data: {
      firstName, lastName, email, phone, propertyName: property?.name,
      leaseStartDate: leaseStartDate?.toISOString().slice(0, 10), leaseEndDate: leaseEndDate?.toISOString().slice(0, 10),
      monthlyRent, depositAmount, rentDueDay, notes,
    },
    startedLeaseWithRent: Number(monthlyRent) > 0 && !!leaseStartDate && leaseStartDate < startOfToday(),
    save: async () => {
      // Their own random password, which nobody knows: they choose one with "Forgot password".
      const password = await unknownPasswordHash();
      const phoneNumber = normalizePhoneForStorage(phone);
      const { organizationId } = c;
      const assignment = await db.transaction(async (tx) => {
        const [tenant] = await tx.insert(users).values({
          username: email, email, password, firstName, lastName, phone: phoneNumber, role: "tenant", organizationId, isActive: true, onboardingCompleted: false,
        }).returning();
        await tx.insert(contacts).values({
          organizationId, type: "tenant", firstName, lastName, email, phone: phoneNumber, linkedUserId: tenant.id, notes: "Created by tenant import",
        });
        if (!property) return null;
        const [created] = await tx.insert(tenantAssignments).values({
          organizationId, tenantId: tenant.id, propertyId: property.id, leaseStartDate, leaseEndDate, monthlyRent, depositAmount, rentDueDay: rentDueDay ?? 1, notes, isActive: true,
        }).returning();
        return created;
      });
      if (!assignment) return;
      try {
        const { generateRentPeriodsForAssignment, muteRemindersForPastRent } = await import("./propertyFinanceService");
        await generateRentPeriodsForAssignment(assignment.id);
        await muteRemindersForPastRent(assignment.id);
        const { ensureRentAccountForAssignment } = await import("./rent/service");
        await ensureRentAccountForAssignment(assignment.id, c.userId);
      } catch (error) {
        console.error("[imports] Rent setup failed for tenancy", assignment.id, error);
        return "The tenant and tenancy were added, but the rent wasn't fully set up. Check it on the property";
      }
    },
  };
}

function checkProperty(row: Row, c: Context): Omit<Ready, "rowNum"> {
  const name = row.required("name", "Property name");
  const address = row.required("address", "Address", 1000);
  const block = row.named("blockName", "Block", c.blocks);
  const propertyType = row.text("propertyType", 255);
  const sqft = row.whole("sqft", 1, 10_000_000);
  return {
    data: { name, address, blockName: block?.name, propertyType, sqft },
    save: async () => {
      const { assertCanAddProperty } = await import("./billing/planLimits");
      const limit = await assertCanAddProperty(c.organizationId, block?.id);
      if (!limit.ok) throw new RowError(limit.message);
      await storage.createProperty({ organizationId: c.organizationId, name, address, blockId: block?.id ?? null, propertyType, sqft });
    },
  };
}

function checkBlock(row: Row, c: Context): Omit<Ready, "rowNum"> {
  const name = row.required("name", "Block name");
  const address = row.required("address", "Address", 1000);
  const notes = row.text("notes");
  return { data: { name, address, notes }, save: async () => void (await storage.createBlock({ organizationId: c.organizationId, name, address, notes })) };
}

function checkAsset(row: Row, c: Context): Omit<Ready, "rowNum"> {
  if (!row.has("propertyName")) row.fail("propertyName", "Property name is required");
  const property = row.named("propertyName", "Property", c.properties);
  const name = row.required("name", "Asset name");
  if (!row.has("condition")) row.fail("condition", "Condition is required (1 to 5)");
  const condition = row.whole("condition", 1, 5) as keyof typeof CONDITION | null;
  const cleanliness = row.whole("cleanliness", 1, 5) as keyof typeof CLEANLINESS | null;
  const purchasePrice = row.money("purchasePrice");
  const [category, location, serialNumber, modelNumber, supplier] = ["category", "location", "serialNumber", "modelNumber", "supplier"].map((column) => row.text(column, 255));
  const description = row.text("notes");
  return {
    data: { propertyName: property?.name, name, category, location, condition, cleanliness, serialNumber, modelNumber, supplier, purchasePrice, notes: description },
    save: async () => void (await storage.createAssetInventory({
      organizationId: c.organizationId, propertyId: property!.id, name, category, location,
      condition: CONDITION[condition!], cleanliness: cleanliness ? CLEANLINESS[cleanliness] : null,
      serialNumber, modelNumber, supplier, purchasePrice, description,
    })),
  };
}

const CHECKS = { tenants: checkTenant, properties: checkProperty, blocks: checkBlock, assets: checkAsset };

/** A reason worth showing to the person importing. */
class RowError extends Error {}

async function check(entity: Entity, buffer: Buffer, user: { id: string; organizationId: string }) {
  const { rows, ignoredColumns } = await readRows(entity, buffer);
  const emails = entity === "tenants" ? Array.from(new Set(rows.map((r) => (r.text("email") ?? "").toLowerCase()).filter(Boolean))) : [];
  const taken: { value: string }[] = [];
  for (let i = 0; i < emails.length; i += 500) {
    const some = emails.slice(i, i + 500);
    for (const column of [users.email, users.username]) {
      taken.push(...(await db.select({ value: column }).from(users).where(inArray(sql`lower(${column})`, some))));
    }
  }
  for (const row of rows) row.problems = [];
  const context: Context = {
    organizationId: user.organizationId,
    userId: user.id,
    properties: byName(await storage.getPropertiesByOrganization(user.organizationId)),
    blocks: byName(await storage.getBlocksByOrganization(user.organizationId)),
    takenEmails: new Set(taken.map((t) => t.value.toLowerCase())),
  };
  const ready: Ready[] = [];
  const errors: (Problem & { row: number })[] = [];
  let badRows = 0;
  for (const row of rows) {
    const checked = CHECKS[entity](row, context);
    if (row.problems.length) {
      badRows++;
      errors.push(...row.problems.map((p) => ({ row: row.rowNum, ...p })));
    } else ready.push({ rowNum: row.rowNum, ...checked });
  }
  return { total: rows.length, ready, badRows, errors, ignoredColumns };
}

export function registerImportRoutes(app: Express) {
  const file = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } }).single("file");
  const upload = (req: any, res: any, next: any) =>
    file(req, res, (error: any) => (error ? res.status(400).json({ message: error.code === "LIMIT_FILE_SIZE" ? "The file is too large. The limit is 10 MB" : "The file couldn't be uploaded" }) : next()));
  const tenanciesOn = requireCompanyModule("tenancies");
  const allowed = [
    isAuthenticated,
    requireRole("owner", "clerk"),
    (req: any, res: any, next: any) => {
      if (!isEntity(req.params.entity)) return res.status(400).json({ message: "Invalid entity type. Valid types: tenants, properties, blocks, assets" });
      return req.params.entity === "tenants" ? tenanciesOn(req, res, next) : next();
    },
  ];
  const handle = (what: string, run: (req: any, res: any, user: { id: string; organizationId: string }) => Promise<unknown>) => async (req: any, res: any) => {
    try {
      const user = await storage.getUser(req.user.id);
      if (!user?.organizationId) return res.status(403).json({ message: "User not in organization" });
      if (!req.file) return res.status(400).json({ message: "No file uploaded" });
      await run(req, res, { id: user.id, organizationId: user.organizationId });
    } catch (error) {
      if (error instanceof BadFile) return res.status(400).json({ message: error.message });
      console.error(`[imports] ${what} failed:`, error);
      res.status(500).json({ message: `Failed to ${what}` });
    }
  };

  app.get("/api/imports/templates/:entity", ...allowed, async (req: any, res) => {
    try {
      const entity = req.params.entity as Entity;
      const columns = TEMPLATES[entity];
      const XLSX = await import("xlsx");
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([columns.map((c) => c.name + (c.required ? "*" : "")), columns.map((c) => c.example)]), "Import Data");
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(INSTRUCTIONS.map((line) => [line])), "Instructions");
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", `attachment; filename="${entity}_import_template.xlsx"`);
      res.send(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
    } catch (error) {
      console.error("Error generating template:", error);
      res.status(500).json({ message: "Failed to generate template" });
    }
  });

  app.post("/api/imports/:entity/validate", ...allowed, upload, handle("check the file", async (req, res, user) => {
    const result = await check(req.params.entity, req.file.buffer, user);
    const notes: string[] = [];
    if (result.ignoredColumns.length) notes.push(`These columns aren't recognised and won't be imported: ${result.ignoredColumns.join(", ")}.`);
    const started = result.ready.filter((r) => r.startedLeaseWithRent).length;
    if (started) {
      notes.push(`${started} ${started === 1 ? "lease has" : "leases have"} already started. Rent due since then will show as unpaid until you record the payments. Tenants won't get automatic late-rent messages about it.`);
    }
    res.json({
      totalRows: result.total,
      validRows: result.ready.length,
      errorCount: result.badRows,
      errors: result.errors.slice(0, 100),
      notes,
      preview: result.ready.slice(0, 10).map(({ rowNum, data }) => ({ rowNum, data })),
    });
  }));

  app.post("/api/imports/:entity/commit", ...allowed, upload, handle("import the file", async (req, res, user) => {
    const result = await check(req.params.entity, req.file.buffer, user);
    const errors = result.errors.map((e) => ({ row: e.row, message: `${e.column}: ${e.message}` }));
    const warnings: { row: number; message: string }[] = [];
    let imported = 0;
    let failed = result.badRows;
    for (const row of result.ready) {
      try {
        const warning = await row.save();
        if (warning) warnings.push({ row: row.rowNum, message: warning });
        imported++;
      } catch (error: any) {
        failed++;
        if (!(error instanceof RowError)) console.error(`[imports] Row ${row.rowNum} failed:`, error);
        const taken = (error?.code ?? error?.cause?.code) === "23505";
        errors.push({ row: row.rowNum, message: error instanceof RowError ? error.message : taken ? "This record already exists" : "This row couldn't be saved. Try it again" });
      }
    }
    errors.sort((a, b) => a.row - b.row);
    res.json({ success: true, imported, failed, errors: errors.slice(0, 100), warnings: warnings.slice(0, 100) });
  }));
}
