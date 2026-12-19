import { createAdminClient, createServerClient } from "@/lib/supabase-server";
import { redirect } from "next/navigation";
import RegistrarLayout from "@/components/layout/registrar-layout";
import DocumentList from "@/components/forms/document-list";
import LoadingLinkButton from "@/components/common/loading-link-button";
import { resolveAppUser } from "@/lib/db-user";

export default async function UploadedDocumentsPage() {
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
    <RegistrarLayout
      user={{
        name: authUser.user_metadata?.name || "Registrar",
        email: authUser.email ?? normalizedEmail,
        imageUrl: authUser.user_metadata?.imageUrl || undefined,
      }}
    >
      <div className="flex-1 p-6 sm:p-8">
        <div className="mx-auto max-w-6xl rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
          <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">Uploaded Documents</h1>
              <p className="mt-1 text-sm text-gray-500">
                Search, filter, and manage your uploaded files
              </p>
            </div>
            <LoadingLinkButton
              href="/registrar/dashboard"
              variant="secondary"
              className="h-10 border border-gray-300 px-4 text-sm font-semibold text-gray-700 hover:bg-gray-50"
            >
              Back to Dashboard
            </LoadingLinkButton>
          </div>

          <DocumentList
            mineOnly
            fetchAll
            showSearch
            showFilters
            showDelete
          />
        </div>
      </div>
    </RegistrarLayout>
  );
}
