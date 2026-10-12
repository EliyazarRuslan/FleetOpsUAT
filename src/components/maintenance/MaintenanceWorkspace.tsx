"use client";

import Page from "@/components/ui/Page";
import PageHeader from "@/components/ui/PageHeader";
import { useUrlString } from "@/hooks/useUrlState";
import MaintenanceList from "./MaintenanceList";
import MaintenanceVehicleDetail from "./MaintenanceVehicleDetail";

/**
 * Preventive Maintenance. The Manage view is `?vehicle=<id>` and the list's
 * search, filters and page are in the query string too, so Back, refresh and
 * shared links land on the same view. Render under a Suspense boundary.
 */
export default function MaintenanceWorkspace() {
  const [vehicle, setVehicle] = useUrlString("vehicle");
  const selected = vehicle || null;
  return (
    <Page>
      <PageHeader
        title="Preventive Maintenance"
        description="Servicing, tyres, brakes and batteries — due by date or mileage, whichever comes first."
      />
      {selected && (
        <MaintenanceVehicleDetail
          vehicleId={selected}
          onBack={() => setVehicle(null)}
        />
      )}
      {/* Stays mounted while a vehicle is open so filters survive "Back". */}
      <div hidden={selected !== null} className="space-y-5">
        <MaintenanceList active={selected === null} onManage={setVehicle} />
      </div>
    </Page>
  );
}
