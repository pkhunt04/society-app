#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { createClient } from "@supabase/supabase-js";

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

function getTodayKolkata() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function parsePositiveMoney(rawValue) {
  const trimmed = rawValue.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const [rupeesPart, paisePart = ""] = trimmed.split(".");
  const paise = paisePart.padEnd(2, "0");
  const totalPaise = BigInt(rupeesPart) * BigInt(100) + BigInt(paise);
  if (totalPaise <= BigInt(0)) {
    return null;
  }
  return `${BigInt(rupeesPart).toString()}.${paise}`;
}

async function promptHiddenPassword(question) {
  if (!process.stdin.isTTY) {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    const answer = await rl.question(question);
    rl.close();
    return answer;
  }

  process.stdout.write(question);
  return new Promise((resolve, reject) => {
    let value = "";
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    function cleanup() {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener("data", onData);
    }

    function onData(chunk) {
      for (const ch of chunk) {
        if (ch === "\n" || ch === "\r" || ch === "\u0004") {
          cleanup();
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          cleanup();
          process.stdout.write("\n");
          reject(new Error("Cancelled by user."));
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          value = value.slice(0, -1);
          continue;
        }
        value += ch;
      }
    }

    stdin.on("data", onData);
  });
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

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  let flatNumber = "";
  let monthlyAmount = null;
  let fullName = "";

  try {
    flatNumber = (await rl.question("Flat number: ")).trim();
    if (!flatNumber) {
      throw new Error("Flat number is required.");
    }

    const rawAmount = await rl.question("Monthly maintenance amount (INR): ");
    monthlyAmount = parsePositiveMoney(rawAmount);
    if (!monthlyAmount) {
      throw new Error("Enter a valid positive amount with up to 2 decimal places.");
    }

    fullName = (await rl.question("Resident full name: ")).trim();
    if (!fullName) {
      throw new Error("Resident full name is required.");
    }
  } finally {
    rl.close();
  }

  const tempPassword = await promptHiddenPassword(
    "Temporary password (min 8 chars): ",
  );
  if (tempPassword.length < 8) {
    console.error("Temporary password must be at least 8 characters long.");
    process.exit(1);
  }

  const admin = createClient(supabaseUrl, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  // Unique internal email not derived from the flat number.
  const internalEmail = `member-${randomUUID()}@members.society.local`;

  const { data: createdAuth, error: authError } = await admin.auth.admin.createUser({
    email: internalEmail,
    password: tempPassword,
    email_confirm: true,
  });

  if (authError || !createdAuth.user) {
    console.error("Failed to create resident login:", authError?.message ?? "Unknown error");
    process.exit(1);
  }

  const userId = createdAuth.user.id;
  let profileCreated = false;
  let flatId = null;

  try {
    const { error: profileError } = await admin.from("profiles").insert({
      id: userId,
      full_name: fullName,
      email: null,
      role: "member",
      is_active: true,
      must_change_password: true,
    });

    if (profileError) {
      throw new Error(`Failed to create profile: ${profileError.message}`);
    }

    profileCreated = true;

    const { data: flat, error: flatError } = await admin
      .from("flats")
      .insert({
        flat_number: flatNumber,
        monthly_amount: monthlyAmount,
        is_active: true,
      })
      .select("id")
      .single();

    if (flatError || !flat) {
      throw new Error(`Failed to create flat: ${flatError?.message ?? "Unknown error"}`);
    }

    flatId = flat.id;

    const { error: residencyError } = await admin.from("flat_residents").insert({
      flat_id: flatId,
      profile_id: userId,
      relation: "owner",
      from_date: getTodayKolkata(),
      to_date: null,
    });

    if (residencyError) {
      throw new Error(`Failed to link resident to flat: ${residencyError.message}`);
    }

    console.log(
      `Created test resident "${fullName}" for flat "${flatNumber}" (must change password on first login).`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Failed to create test resident.");

    if (profileCreated) {
      // profiles cannot be hard-deleted; deactivate it so the account cannot log in.
      await admin
        .from("profiles")
        .update({ is_active: false })
        .eq("id", userId);
      console.error(
        `Deactivated the partially created profile (${userId}).`,
      );
    } else {
      await admin.auth.admin.deleteUser(userId);
    }

    if (flatId) {
      console.error(
        `Note: flat "${flatNumber}" was already created and cannot be hard-deleted. Deactivate or reuse it manually.`,
      );
    }
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Unexpected error.");
  process.exit(1);
});
