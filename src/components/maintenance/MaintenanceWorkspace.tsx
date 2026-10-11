"use client";

import { useState } from "react";
import Page from "@/components/ui/Page";
import PageHeader from "@/components/ui/PageHeader";
import MaintenanceList from "./MaintenanceList";
import MaintenanceVehicleDetail from "./MaintenanceVehicleDetail";

export default function MaintenanceWorkspace() {
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <Page>
      <PageHeader
        title="Preventive Maintenance"
        description="Servicing, tyres, brakes and batteries — due by date or mileage, whichever comes first."
      />
      {selected && (
        <MaintenanceVehicleDetail
          vehicleId={selected}
          onBack={() => setSelected(null)}
        />
      )}
      {/* Stays mounted while a vehicle is open so filters survive "Back". */}
      <div hidden={selected !== null} className="space-y-5">
        <MaintenanceList active={selected === null} onManage={setSelected} />
      </div>
    </Page>
  );
}
