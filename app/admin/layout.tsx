import { redirect } from "next/navigation";
import { ensureProfile } from "@/lib/auth/session";
import { AdminSidebar } from "@/components/admin/sidebar";
import { AdminHeader } from "@/components/admin/header";
import { MissingProfileBanner } from "@/components/admin/missing-profile-banner";
import type { AppRole } from "@/lib/settings/users-constants";
import { CcAlerts } from "@/components/call-center/cc-alerts";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await ensureProfile();
  if (!session) redirect("/login");

  return (
    <div className="flex h-screen overflow-hidden bg-[radial-gradient(ellipse_at_top_right,hsl(var(--brand-soft)),transparent_45%)] bg-background">
      <AdminSidebar role={session.role as AppRole} />
      <div className="flex flex-1 flex-col overflow-hidden">
        <AdminHeader
          displayName={session.displayName}
          email={session.authEmail}
          role={session.role}
        />
        <main className="flex-1 overflow-auto">
          {!session.hasProfile && <MissingProfileBanner email={session.authEmail} />}
          <div className="p-4 md:p-6">{children}</div>
          {["call_center_agent", "super_admin", "admin", "manager"].includes(String(session.role)) && <CcAlerts agent={session.role === "call_center_agent"} />}
        </main>
      </div>
    </div>
  );
}
