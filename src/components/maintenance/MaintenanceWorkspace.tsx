"use client";

import { useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import Page from "@/components/ui/Page";
import PageHeader from "@/components/ui/PageHeader";
import { useUrlString } from "@/hooks/useUrlState";
import { mergeSearch } from "@/lib/urlState";
import MaintenanceList from "./MaintenanceList";
import MaintenanceVehicleDetail from "./MaintenanceVehicleDetail";

/**
 * Manage view as its own history entry: opening a vehicle pushes
 * `?vehicle=<id>` (list filters kept), so the browser Back button and the
 * "All vehicles" button both return to the filtered list.
 */
function useManageNavigation() {
  const [vehicle, setVehicle] = useUrlString("vehicle");
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.push/back need `this` bound
  const router = useRouter();
  const pathname = usePathname();
  const pushed = useRef(false);
  const open = (id: string) => {
    pushed.current = true;
    router.push(`${pathname}?${mergeSearch(window.location.search, { vehicle: id })}`);
  };
  const close = () => {
    if (pushed.current) {
      pushed.current = false;
      router.back();
      return;
    }
    // Arrived on a shared ?vehicle= link: drop it in place.
    setVehicle(null);
  };
  return { selected: vehicle || null, open, close };
}

/**
 * Preventive Maintenance. The Manage view is `?vehicle=<id>` and the list's
 * search, filters and page are in the query string too, so Back, refresh and
 * shared links land on the same view. Render under a Suspense boundary.
 */
export default function MaintenanceWorkspace() {
  const { selected, open, close } = useManageNavigation();
  return (
    <Page>
      <PageHeader
        title="Preventive Maintenance"
        description="Servicing, tyres, brakes and batteries — due by date or mileage, whichever comes first."
      />
      {selected && <MaintenanceVehicleDetail vehicleId={selected} onBack={close} />}
      {/* Stays mounted while a vehicle is open so filters survive "Back". */}
      <div hidden={selected !== null} className="space-y-5">
        <MaintenanceList active={selected === null} onManage={open} />
      </div>
    </Page>
  );
}
