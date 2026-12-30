import "server-only";
import { createClient } from "@/lib/supabase/server";

export type FlatListItem = {
  id: string;
  flatNumber: string;
  monthlyAmount: string;
  isActive: boolean;
  residentName: string | null;
  residentMobile: string | null;
};

export type ResidentDetail = {
  residencyId: string;
  profileId: string;
  fullName: string;
  mobile: string;
  email: string;
  role: "admin" | "member";
  isActive: boolean;
  mustChangePassword: boolean;
  relation: "owner" | "tenant";
  fromDate: string;
  toDate: string | null;
};

export type FlatDetailData = {
  id: string;
  flatNumber: string;
  monthlyAmount: string;
  isActive: boolean;
  currentResident: ResidentDetail | null;
  pastResidents: ResidentDetail[];
};

export async function getFlatsList(): Promise<FlatListItem[]> {
  const supabase = await createClient();

  const [{ data: flats }, { data: currentResidencies }] = await Promise.all([
    supabase
      .from("flats")
      .select("id, flat_number, monthly_amount, is_active")
      .order("flat_number", { ascending: true }),
    supabase
      .from("flat_residents")
      .select("flat_id, profile_id")
      .is("to_date", null),
  ]);

  const profileIds = Array.from(
    new Set((currentResidencies ?? []).map((item) => item.profile_id)),
  );

  const profileById = new Map<
    string,
    { full_name: string; mobile: string | null }
  >();

  if (profileIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name, mobile")
      .in("id", profileIds);

    for (const profile of profiles ?? []) {
      profileById.set(profile.id, {
        full_name: profile.full_name,
        mobile: profile.mobile,
      });
    }
  }

  const residencyByFlatId = new Map<string, string>();
  for (const residency of currentResidencies ?? []) {
    residencyByFlatId.set(residency.flat_id, residency.profile_id);
  }

  return (flats ?? []).map((flat) => {
    const profileId = residencyByFlatId.get(flat.id);
    const profile = profileId ? profileById.get(profileId) : undefined;
    return {
      id: flat.id,
      flatNumber: flat.flat_number,
      monthlyAmount: String(flat.monthly_amount),
      isActive: Boolean(flat.is_active),
      residentName: profile?.full_name ?? null,
      residentMobile: profile?.mobile ?? null,
    };
  });
}

export async function getFlatDetail(
  flatId: string,
): Promise<FlatDetailData | null> {
  const supabase = await createClient();

  const { data: flat } = await supabase
    .from("flats")
    .select("id, flat_number, monthly_amount, is_active")
    .eq("id", flatId)
    .maybeSingle();

  if (!flat) return null;

  const { data: residencies } = await supabase
    .from("flat_residents")
    .select("id, profile_id, relation, from_date, to_date")
    .eq("flat_id", flatId)
    .order("from_date", { ascending: false });

  const profileIds = Array.from(
    new Set((residencies ?? []).map((item) => item.profile_id)),
  );

  const profileById = new Map<
    string,
    {
      full_name: string;
      mobile: string | null;
      email: string | null;
      role: string;
      is_active: boolean;
      must_change_password: boolean;
    }
  >();

  if (profileIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name, mobile, email, role, is_active, must_change_password")
      .in("id", profileIds);

    for (const profile of profiles ?? []) {
      profileById.set(profile.id, profile);
    }
  }

  let currentResident: ResidentDetail | null = null;
  const pastResidents: ResidentDetail[] = [];

  for (const row of residencies ?? []) {
    const profile = profileById.get(row.profile_id);
    if (!profile) continue;

    const detail: ResidentDetail = {
      residencyId: row.id,
      profileId: row.profile_id,
      fullName: profile.full_name,
      mobile: profile.mobile ?? "",
      email: profile.email ?? "",
      role: profile.role === "admin" ? "admin" : "member",
      isActive: Boolean(profile.is_active),
      mustChangePassword: Boolean(profile.must_change_password),
      relation: row.relation === "tenant" ? "tenant" : "owner",
      fromDate: String(row.from_date),
      toDate: row.to_date ? String(row.to_date) : null,
    };

    if (!detail.toDate) {
      currentResident = detail;
    } else {
      pastResidents.push(detail);
    }
  }

  return {
    id: flat.id,
    flatNumber: flat.flat_number,
    monthlyAmount: String(flat.monthly_amount),
    isActive: Boolean(flat.is_active),
    currentResident,
    pastResidents,
  };
}
