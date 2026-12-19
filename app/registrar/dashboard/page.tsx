import { createAdminClient, createServerClient } from "@/lib/supabase-server";
import { redirect } from "next/navigation";
import RegistrarDashboardClient from "./registrar-dashboard-client";
import { resolveAppUser } from "@/lib/db-user";

export default async function RegistrarDashboard() {
  const supabase = await createServerClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();

  if (!authUser) {
    redirect("/registrar/login?error=unauthorized");
  }

  const normalizedEmail = (authUser.email ?? "").trim().toLowerCase();
  const admin = createAdminClient();

  const appUser = await resolveAppUser(admin, authUser);

  const isAuthorizedRegistrar =
    appUser?.role === "registrar" && appUser.is_allowed === true;

  if (!isAuthorizedRegistrar) {
    redirect("/registrar/login?error=unauthorized");
  }

  return (
    <RegistrarDashboardClient
      user={{
        name: authUser.user_metadata?.name || "Registrar",
        email: authUser.email ?? normalizedEmail,
        imageUrl: authUser.user_metadata?.imageUrl || undefined,
      }}
    />
  );
}
