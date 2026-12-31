#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { createClient } from "@supabase/supabase-js";

const BUCKET_NAME = "expense-bills";

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  let content;
  try {
    content = readFileSync(envPath, "utf8");
  } catch {
    return;
  }

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

function makeTimestamp() {
  return new Date()
    .toISOString()
    .replace(/[:]/g, "-")
    .replace(/\.\d{3}Z$/, "Z");
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

async function listAllObjects(storage, prefix = "") {
  const files = [];
  let offset = 0;
  const limit = 100;

  while (true) {
    const { data, error } = await storage.list(prefix, { limit, offset });
    if (error) {
      throw new Error(`Failed to list storage prefix "${prefix}": ${error.message}`);
    }
    if (!data || data.length === 0) break;

    for (const item of data) {
      const fullPath = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id === null) {
        // Folder placeholder
        const nested = await listAllObjects(storage, fullPath);
        files.push(...nested);
      } else {
        files.push(fullPath);
      }
    }

    if (data.length < limit) break;
    offset += limit;
  }

  return files;
}

async function main() {
  loadEnvLocal();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();

  if (!supabaseUrl) {
    console.error("Missing required environment variable: NEXT_PUBLIC_SUPABASE_URL");
    process.exit(1);
  }
  if (!secretKey) {
    console.error("Missing required environment variable: SUPABASE_SECRET_KEY");
    process.exit(1);
  }

  let dbUrl = process.env.BACKUP_DB_URL?.trim() ?? "";
  if (!dbUrl) {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    try {
      dbUrl = (
        await rl.question(
          "Postgres Session Pooler URI (leave blank to use 'supabase db dump --linked'): ",
        )
      ).trim();
    } finally {
      rl.close();
    }
  }

  const backupRoot = path.join(process.cwd(), "backups", makeTimestamp());
  const billsDir = path.join(backupRoot, "storage", BUCKET_NAME);
  mkdirSync(billsDir, { recursive: true });

  // 1. Export database schema + data
  const schemaPath = path.join(backupRoot, "schema.sql");
  const dataPath = path.join(backupRoot, "data.sql");

  if (dbUrl) {
    console.log("Exporting database schema and data with pg_dump...");
    execFileSync("pg_dump", [dbUrl, "--schema=public", "--schema-only", "--no-owner", "-f", schemaPath], {
      stdio: "inherit",
    });
    execFileSync("pg_dump", [dbUrl, "--schema=public", "--data-only", "--no-owner", "-f", dataPath], {
      stdio: "inherit",
    });
  } else {
    console.log("Exporting linked Supabase database with supabase db dump...");
    execFileSync("supabase", ["db", "dump", "--linked", "--schema", "public", "-f", schemaPath], {
      stdio: "inherit",
    });
    execFileSync(
      "supabase",
      ["db", "dump", "--linked", "--schema", "public", "--data-only", "-f", dataPath],
      { stdio: "inherit" },
    );
  }

  // 2. Download all files from the private expense-bills Storage bucket
  console.log(`Downloading files from private bucket "${BUCKET_NAME}"...`);
  const admin = createClient(supabaseUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const storage = admin.storage.from(BUCKET_NAME);
  const objectPaths = await listAllObjects(storage);

  const fileManifest = [];
  for (const objPath of objectPaths) {
    const { data, error } = await storage.download(objPath);
    if (error || !data) {
      throw new Error(`Failed to download "${objPath}": ${error?.message ?? "Unknown error"}`);
    }
    const buffer = Buffer.from(await data.arrayBuffer());
    const destPath = path.join(billsDir, objPath);
    mkdirSync(path.dirname(destPath), { recursive: true });
    writeFileSync(destPath, buffer);
    fileManifest.push({
      path: objPath,
      size: buffer.length,
      sha256: sha256(buffer),
    });
  }

  const manifest = {
    created_at: new Date().toISOString(),
    bucket: BUCKET_NAME,
    database_files: ["schema.sql", "data.sql"],
    storage_file_count: fileManifest.length,
    storage_files: fileManifest,
  };

  writeFileSync(
    path.join(backupRoot, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8",
  );

  console.log(`Backup saved to: ${backupRoot}`);
  console.log(`Storage files backed up: ${fileManifest.length}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Backup failed.");
  process.exit(1);
});
